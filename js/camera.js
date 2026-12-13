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

async function requestStream(facingMode) {
  // Without explicit sizes many phones default to 640×480, which gives blurry photos.
  const video = {
    facingMode: { ideal: facingMode },
    width: { ideal: 1920 },
    height: { ideal: 1080 },
  };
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

function readZoom(caps, settings) {
  const zoom = caps.zoom;
  if (!zoom || !(zoom.max > zoom.min)) return null;
  return {
    min: zoom.min,
    max: zoom.max,
    step: zoom.step || 0.1,
    value: settings.zoom ?? zoom.min,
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
   */
  async function start(facingMode = 'environment') {
    if (!globalThis.isSecureContext) throw new CameraError('insecure');
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('unsupported');

    // iOS can only hold one camera stream at a time: release before asking again.
    stop();
    const id = ++requestId;

    let next;
    try {
      next = await requestStream(facingMode);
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
      zoom: readZoom(caps, settings),
      torch: caps.torch === true,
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
    setZoom: (value) => applyAdvanced({ zoom: value }),
    setTorch: (on) => applyAdvanced({ torch: on }),
    get track() {
      return getTrack();
    },
    isActive: () => getTrack()?.readyState === 'live',
  };
}
