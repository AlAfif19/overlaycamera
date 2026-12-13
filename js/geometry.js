// Pure geometry helpers (no DOM access) so they can be unit-tested in Node.

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function assertPositive(...values) {
  if (!values.every((v) => Number.isFinite(v) && v > 0)) {
    throw new RangeError(`Invalid dimensions: ${values.join(', ')}`);
  }
}

/**
 * Visible part of a source (srcW×srcH) shown with `object-fit: cover`
 * inside a viewW×viewH box, in source pixels. Used so the captured photo
 * has exactly the framing the user saw on screen.
 */
export function coverCrop(srcW, srcH, viewW, viewH) {
  assertPositive(srcW, srcH, viewW, viewH);
  const scale = Math.max(viewW / srcW, viewH / srcH);
  const sw = Math.min(srcW, viewW / scale);
  const sh = Math.min(srcH, viewH / scale);
  return { sx: (srcW - sw) / 2, sy: (srcH - sh) / 2, sw, sh };
}

/**
 * Source-pixel rect behind a rect of the on-screen view ({x, y, w, h} in view
 * px) when the source is shown with `object-fit: cover`. Used for photo
 * aspect-ratio frames (4:3, 1:1, …) drawn over the preview.
 */
export function viewRectToSource(srcW, srcH, viewW, viewH, rect) {
  assertPositive(srcW, srcH, viewW, viewH, rect.w, rect.h);
  const scale = Math.max(viewW / srcW, viewH / srcH);
  const offsetX = (viewW - srcW * scale) / 2; // ≤ 0: part of the source is off-screen
  const offsetY = (viewH - srcH * scale) / 2;
  const sx = clamp((rect.x - offsetX) / scale, 0, srcW);
  const sy = clamp((rect.y - offsetY) / scale, 0, srcH);
  const sw = Math.min(rect.w / scale, srcW - sx);
  const sh = Math.min(rect.h / scale, srcH - sy);
  return { sx, sy, sw, sh };
}

/**
 * Photo frame for an aspect option such as "4:3" inside a view. The ratio is
 * long:short and follows the view orientation (portrait view → 3:4 frame).
 * The frame is centred in `area` (the part not covered by controls) when it
 * fits there, otherwise in the whole view. Returns null for full screen.
 */
export function aspectFrame(aspect, viewW, viewH, area = { x: 0, y: 0, w: viewW, h: viewH }) {
  const match = /^(\d+):(\d+)$/.exec(aspect ?? '');
  if (!match) return null;
  const long = Math.max(Number(match[1]), Number(match[2]));
  const short = Math.min(Number(match[1]), Number(match[2]));
  const portrait = viewH >= viewW;
  const r = containRect(portrait ? short : long, portrait ? long : short, viewW, viewH);
  const fitsArea = r.w <= area.w + 0.5 && r.h <= area.h + 0.5;
  const box = fitsArea ? area : { x: 0, y: 0, w: viewW, h: viewH };
  return {
    x: box.x + (box.w - r.w) / 2,
    y: box.y + (box.h - r.h) / 2,
    w: r.w,
    h: r.h,
  };
}

/** Largest centred rect with the aspect ratio of w×h that fits inside boxW×boxH. */
export function containRect(w, h, boxW, boxH) {
  assertPositive(w, h, boxW, boxH);
  const scale = Math.min(boxW / w, boxH / h);
  const rw = w * scale;
  const rh = h * scale;
  return { x: (boxW - rw) / 2, y: (boxH - rh) / 2, w: rw, h: rh, scale };
}

/**
 * Maps a crop expressed in video-frame pixels onto a higher resolution still
 * photo. Assumes both are centred crops of the same sensor and the still uses
 * the full sensor, i.e. the video frame sits inside the photo as a contain-fit
 * (how Android Camera2 produces streams with different aspect ratios).
 */
export function mapCropToPhoto(crop, videoW, videoH, photoW, photoH) {
  const r = containRect(videoW, videoH, photoW, photoH);
  return {
    sx: r.x + crop.sx * r.scale,
    sy: r.y + crop.sy * r.scale,
    sw: crop.sw * r.scale,
    sh: crop.sh * r.scale,
  };
}

const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Similarity transform for a two-finger gesture. Points are relative to the
 * stage centre; `start` is the overlay transform when the gesture began
 * ({x, y, scale, rotation} with rotation in radians). The content under the
 * fingers stays under the fingers (pan + pinch-zoom + rotate together).
 */
export function pinch(start, a0, b0, a1, b1, { minScale = 0.1, maxScale = 10 } = {}) {
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
  const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
  const scale = clamp((start.scale * d1) / d0, minScale, maxScale);
  const k = scale / start.scale;
  const theta = Math.atan2(b1.y - a1.y, b1.x - a1.x) - Math.atan2(b0.y - a0.y, b0.x - a0.x);
  const m0 = midpoint(a0, b0);
  const m1 = midpoint(a1, b1);
  const vx = start.x - m0.x;
  const vy = start.y - m0.y;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  return {
    x: m1.x + k * (vx * cos - vy * sin),
    y: m1.y + k * (vx * sin + vy * cos),
    scale,
    rotation: start.rotation + theta,
  };
}

/** Zoom by `factor` around `point` (stage-centre coordinates), keeping that point fixed. */
export function zoomAt(state, point, factor, { minScale = 0.1, maxScale = 10 } = {}) {
  const scale = clamp(state.scale * factor, minScale, maxScale);
  const k = scale / state.scale;
  return {
    x: point.x + k * (state.x - point.x),
    y: point.y + k * (state.y - point.y),
    scale,
    rotation: state.rotation,
  };
}
