// Camera: getUserMedia, front/back switch, zoom and torch.

export const CAMERA_ERROR_CODES = Object.freeze([
  'denied',
  'notfound',
  'inuse',
  'insecure',
  'unsupported',
  'unknown',
]);

export class CameraError extends Error {
  constructor(code, options) {
    super(`Camera error: ${code}`, options);
    this.name = 'CameraError';
    this.code = code;
  }
}

function toCameraError(err) {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return new CameraError('denied', { cause: err });
    case 'SecurityError':
      return new CameraError(globalThis.isSecureContext ? 'denied' : 'insecure', { cause: err });
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return new CameraError('notfound', { cause: err });
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return new CameraError('inuse', { cause: err });
    default:
      return new CameraError('unknown', { cause: err });
  }
}

// Requested stream size (landscape numbers; browsers rotate for portrait).
// 'max' starts at 4K and is then raised to the camera's reported maximum.
export const RESOLUTIONS = Object.freeze({
  hd: [1280, 720],
  fhd: [1920, 1080],
  uhd: [3840, 2160],
  max: [3840, 2160],
});
export const FRAME_RATES = Object.freeze(['30', '60', 'max']);

function sizeConstraints({ resolution, fps }) {
  // Without explicit sizes many phones default to 640×480, which gives blurry photos.
  const [width, height] = RESOLUTIONS[resolution] ?? RESOLUTIONS.fhd;
  return {
    width: { ideal: width },
    height: { ideal: height },
    frameRate: { ideal: fps === 'max' ? 60 : Number(fps) || 30 },
  };
}

/** For 'max' settings, ask for the largest size / frame rate the camera reports. */
async function upgradeToMax(track, quality) {
  if (quality.resolution !== 'max' && quality.fps !== 'max') return;
  const caps = track.getCapabilities?.() ?? {};
  const constraints = sizeConstraints(quality);
  let changed = false;
  if (quality.resolution === 'max' && caps.width?.max && caps.height?.max) {
    constraints.width = { ideal: caps.width.max };
    constraints.height = { ideal: caps.height.max };
    changed = true;
  }
  if (quality.fps === 'max' && caps.frameRate?.max) {
    constraints.frameRate = { ideal: caps.frameRate.max };
    changed = true;
  }
  if (!changed) return;
  try {
    await track.applyConstraints(constraints);
  } catch {
    // Keep the stream we already have.
  }
}

async function requestStream(facingMode, quality) {
  const video = { facingMode: { ideal: facingMode }, ...sizeConstraints(quality) };
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video });
  } catch (err) {
    if (err?.name !== 'OverconstrainedError') throw err;
    return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
  }
}

function stopStream(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

function waitForMetadata(video, timeoutMs = 5000) {
  if (video.readyState >= 1) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      video.removeEventListener('loadedmetadata', done);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    video.addEventListener('loadedmetadata', done);
  });
}

/** {min, max, step, value} for a numeric camera control, or null if unsupported. */
function readRange(caps, settings, name, fallbackValue) {
  const range = caps[name];
  if (!range || !(range.max > range.min)) return null;
  return {
    min: range.min,
    max: range.max,
    step: range.step || 0.1,
    value: settings[name] ?? fallbackValue ?? range.min,
  };
}

/**
 * @param {HTMLVideoElement} video
 * @param {{ onEnded?: () => void }} [options] onEnded fires when the browser
 *   or OS ends the track (e.g. another app takes the camera).
 */
export function createCamera(video, { onEnded } = {}) {
  let stream = null;
  let requestId = 0;

  const getTrack = () => stream?.getVideoTracks()[0] ?? null;

  function stop() {
    requestId++; // cancels any start() still waiting for permission
    stopStream(stream);
    stream = null;
    video.srcObject = null;
  }

  /**
   * Starts the camera. Resolves with camera info, or null when a newer
   * start()/stop() call superseded this one.
   * @param {'environment'|'user'} facingMode
   * @param {{ resolution?: keyof RESOLUTIONS, fps?: '30'|'60'|'max' }} [quality]
   */
  async function start(facingMode = 'environment', quality = {}) {
    quality = { resolution: 'max', fps: '30', ...quality };
    if (!globalThis.isSecureContext) throw new CameraError('insecure');
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('unsupported');

    // iOS can only hold one camera stream at a time: release before asking again.
    stop();
    const id = ++requestId;

    let next;
    try {
      next = await requestStream(facingMode, quality);
    } catch (err) {
      if (id !== requestId) return null;
      throw toCameraError(err);
    }
    if (id !== requestId) {
      stopStream(next);
      return null;
    }

    stream = next;
    const track = getTrack();
    track.addEventListener('ended', () => {
      if (stream === next) onEnded?.();
    });

    await upgradeToMax(track, quality);
    if (id !== requestId) return null;

    video.srcObject = stream;
    await waitForMetadata(video);
    try {
      await video.play();
    } catch (err) {
      if (id !== requestId) return null;
      if (err?.name !== 'AbortError') throw new CameraError('unknown', { cause: err });
    }
    if (id !== requestId) return null;

    const settings = track.getSettings?.() ?? {};
    const caps = track.getCapabilities?.() ?? {};
    // Desktop webcams don't report facingMode; treat them as front-facing (mirrored preview).
    const facing = settings.facingMode || (navigator.maxTouchPoints > 0 ? facingMode : 'user');

    return {
      facingMode: facing,
      mirrored: facing === 'user',
      zoom: readRange(caps, settings, 'zoom'),
      exposure: readRange(caps, settings, 'exposureCompensation', 0),
      torch: caps.torch === true,
    };
  }

  /** What the camera actually delivers right now (may differ from the request). */
  function describe() {
    const settings = getTrack()?.getSettings?.() ?? {};
    return {
      width: video.videoWidth || settings.width || 0,
      height: video.videoHeight || settings.height || 0,
      frameRate: settings.frameRate ? Math.round(settings.frameRate) : null,
    };
  }

  async function hasMultipleCameras() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.filter((d) => d.kind === 'videoinput').length > 1;
    } catch {
      return false;
    }
  }

  function applyAdvanced(constraint) {
    const track = getTrack();
    if (!track) return Promise.reject(new Error('Camera not active'));
    return track.applyConstraints({ advanced: [constraint] });
  }

  return {
    start,
    stop,
    hasMultipleCameras,
    describe,
    setZoom: (value) => applyAdvanced({ zoom: value }),
    setExposure: (value) => applyAdvanced({ exposureCompensation: value }),
    setTorch: (on) => applyAdvanced({ torch: on }),
    get track() {
      return getTrack();
    },
    isActive: () => getTrack()?.readyState === 'live',
  };
}
