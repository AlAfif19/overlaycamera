// Capture: copy the camera frame (never the overlay) to a canvas with the same
// crop as the on-screen preview, then save via Web Share or download.

import { coverCrop, mapCropToPhoto, viewRectToSource } from './geometry.js';

const JPEG_QUALITY = 0.92;

/** Output formats offered in Settings → Photo quality. */
export const PHOTO_FORMATS = Object.freeze({
  high: { type: 'image/jpeg', quality: 0.92, ext: 'jpg' },
  max: { type: 'image/jpeg', quality: 1, ext: 'jpg' },
  png: { type: 'image/png', quality: undefined, ext: 'png' },
});
const MAX_PIXELS = 16_000_000; // iOS Safari refuses canvases above ~16.7 MP
const TAKE_PHOTO_TIMEOUT_MS = 3000;

export function canvasToBlob(canvas, type = 'image/jpeg', quality = JPEG_QUALITY) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('canvas.toBlob failed'))),
      type,
      quality,
    );
  });
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);
}

/**
 * Full-resolution still via ImageCapture.takePhoto() (Chrome Android).
 * Returns null (use the video frame instead) if unsupported, slow, or if the
 * photo can't be mapped reliably onto the preview framing.
 */
async function takeStill(track, videoW, videoH) {
  if (typeof ImageCapture === 'undefined' || track?.readyState !== 'live') return null;
  // Front cameras may return rotated/mirrored stills on some devices; the
  // video frame is the only source guaranteed to match the preview there.
  if (track.getSettings?.().facingMode !== 'environment') return null;
  try {
    const blob = await withTimeout(new ImageCapture(track).takePhoto(), TAKE_PHOTO_TIMEOUT_MS);
    const bitmap = await createImageBitmap(blob);
    const sameOrientation = bitmap.width >= bitmap.height === videoW >= videoH;
    const larger = bitmap.width * bitmap.height > videoW * videoH;
    if (sameOrientation && larger) return bitmap;
    bitmap.close();
  } catch {
    // Fall back to the video frame.
  }
  return null;
}

async function renderCrop(source, { sx, sy, sw, sh }, { mirror, format }) {
  const k = Math.min(1, Math.sqrt(MAX_PIXELS / (sw * sh)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * k));
  canvas.height = Math.max(1, Math.round(sh * k));
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingQuality = 'high';
  if (mirror) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  // Nine-argument drawImage: crop exactly what object-fit: cover showed.
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  try {
    return await canvasToBlob(canvas, format.type, format.quality);
  } finally {
    canvas.width = 0; // release the bitmap memory early (matters on iOS)
    canvas.height = 0;
  }
}

/**
 * @param {object} p
 * @param {HTMLVideoElement} p.video
 * @param {MediaStreamTrack|null} p.track
 * @param {number} p.viewW on-screen width of the <video> element (object-fit: cover)
 * @param {number} p.viewH on-screen height of the <video> element
 * @param {{x:number,y:number,w:number,h:number}|null} [p.rect] photo frame in view px; null = full view
 * @param {boolean} [p.mirror] flip horizontally (front camera "as seen on screen")
 * @param {keyof PHOTO_FORMATS} [p.format]
 * @returns {Promise<Blob>} exactly what was visible in the frame, without overlay.
 */
export async function captureFrame({ video, track, viewW, viewH, rect = null, mirror = false, format = 'high' }) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) throw new Error('Video not ready');

  const options = { mirror, format: PHOTO_FORMATS[format] ?? PHOTO_FORMATS.high };
  const crop = rect ? viewRectToSource(vw, vh, viewW, viewH, rect) : coverCrop(vw, vh, viewW, viewH);
  const still = await takeStill(track, vw, vh);
  try {
    if (still) return await renderCrop(still, mapCropToPhoto(crop, vw, vh, still.width, still.height), options);
    return await renderCrop(video, crop, options);
  } finally {
    still?.close();
  }
}

const pad = (n) => String(n).padStart(2, '0');

export function makeFileName(date = new Date(), ext = 'jpg') {
  const d = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const t = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `photo-tracer-${d}-${t}.${ext}`;
}

export function canShareFile(file) {
  try {
    return typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] }) === true;
  } catch {
    return false;
  }
}

/**
 * Opens the native share sheet with only the file (adding title/text hides
 * "Save Image" on iOS). Rejects with AbortError if the user cancels.
 */
export function shareFile(file) {
  return navigator.share({ files: [file] });
}

export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
