// Auto-capture loop: samples the camera and the placed reference at a small
// resolution, analyses them in a worker (js/vision.js) and fires the shutter
// once the match holds steady.

import { coverCrop } from './geometry.js';
import { AUTO_SENSITIVITY, analyzeFrame, createAutoTrigger } from './vision.js';

const WORK_SHORT_SIDE = 128; // analysis resolution (short side, px)
const MIN_INTERVAL_MS = 90; // ~8–10 analyses per second at most
const IDLE_INTERVAL_MS = 300;
const RESUME_DELAY_MS = 1500; // after a photo, give the user time to move on

/**
 * @param {object} p
 * @param {HTMLVideoElement} p.video
 * @param {HTMLElement} p.stage element the video fills (object-fit: cover)
 * @param {ReturnType<import('./overlay.js').createOverlay>} p.overlay
 * @param {() => ({x:number,y:number,w:number,h:number}|null)} p.getFrame photo frame in stage px
 * @param {() => boolean} p.isMirrored whether the preview is mirrored
 * @param {() => boolean} p.canRun false while capturing, in dialogs, etc.
 * @param {(state: object|null) => void} p.onStatus null = nothing to show
 * @param {() => void} p.onFire
 */
export function createAutoShot({ video, stage, overlay, getFrame, isMirrored, canRun, onStatus, onFire }) {
  const camCanvas = document.createElement('canvas');
  const refCanvas = document.createElement('canvas');
  const camCtx = camCanvas.getContext('2d', { willReadFrequently: true });
  const refCtx = refCanvas.getContext('2d', { willReadFrequently: true });
  const trigger = createAutoTrigger({ threshold: AUTO_SENSITIVITY.normal });

  let enabled = false;
  let timer = 0;
  let pausedUntil = 0;
  let worker; // undefined = not tried yet, null = unavailable (main-thread fallback)
  let pending = null;
  let nextId = 0;
  let previousGray = null; // main-thread fallback motion baseline

  function resetMotion() {
    previousGray = null;
    worker?.postMessage({ type: 'reset' });
  }

  function getWorker() {
    if (worker !== undefined) return worker;
    try {
      worker = new Worker(new URL('./vision-worker.js', import.meta.url), { type: 'module' });
      worker.addEventListener('message', (e) => {
        if (pending?.id === e.data.id) {
          pending.resolve(e.data.result);
          pending = null;
        }
      });
      worker.addEventListener('error', () => {
        // e.g. no module-worker support: analyse on the main thread instead.
        worker.terminate();
        worker = null;
        pending?.resolve(null);
        pending = null;
      });
    } catch {
      worker = null;
    }
    return worker;
  }

  function analyze(data) {
    const w = getWorker();
    if (!w) {
      const { camGray, ...result } = analyzeFrame({ ...data, prevCamGray: previousGray });
      previousGray = camGray;
      return Promise.resolve(result);
    }
    return new Promise((resolve) => {
      pending = { id: ++nextId, resolve };
      w.postMessage({ id: pending.id, ...data }, [data.cam.buffer, data.ref.buffer]);
    });
  }

  /** Camera (as seen on screen) and reference (as placed) at analysis size. */
  function sample() {
    const { width: viewW, height: viewH } = stage.getBoundingClientRect();
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh || !viewW || !viewH) return null;

    const k = WORK_SHORT_SIDE / Math.min(viewW, viewH);
    const w = Math.round(viewW * k);
    const h = Math.round(viewH * k);
    if (camCanvas.width !== w || camCanvas.height !== h) {
      camCanvas.width = refCanvas.width = w;
      camCanvas.height = refCanvas.height = h;
      resetMotion();
    }

    const crop = coverCrop(vw, vh, viewW, viewH);
    camCtx.save();
    if (isMirrored()) {
      camCtx.translate(w, 0);
      camCtx.scale(-1, 1);
    }
    camCtx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, w, h);
    camCtx.restore();

    refCtx.clearRect(0, 0, w, h);
    if (!overlay.drawReference(refCtx, k)) return null;
    const frame = getFrame();
    if (frame) {
      // Only what ends up in the photo counts.
      refCtx.save();
      refCtx.globalCompositeOperation = 'destination-in';
      refCtx.fillRect(frame.x * k, frame.y * k, frame.w * k, frame.h * k);
      refCtx.restore();
    }

    return {
      cam: camCtx.getImageData(0, 0, w, h).data,
      ref: refCtx.getImageData(0, 0, w, h).data,
      width: w,
      height: h,
    };
  }

  function schedule(ms) {
    if (enabled && !timer) timer = setTimeout(tick, ms);
  }

  async function tick() {
    timer = 0;
    if (!enabled) return;
    const started = performance.now();

    if (started < pausedUntil || !canRun()) {
      trigger.reset();
      resetMotion();
      onStatus(null);
      schedule(IDLE_INTERVAL_MS);
      return;
    }
    if (!overlay.hasImage()) {
      trigger.reset();
      onStatus({ reason: 'noref', score: 0, progress: 0 });
      schedule(IDLE_INTERVAL_MS);
      return;
    }

    const data = sample();
    const result = data ? await analyze(data) : null;
    if (!enabled) return;

    if (result && canRun() && performance.now() >= pausedUntil) {
      const state = trigger.update(result, performance.now());
      onStatus(state);
      if (state.fire) {
        trigger.reset();
        pausedUntil = Infinity; // until resume() (preview closed)
        onFire();
      }
    }
    schedule(Math.max(0, MIN_INTERVAL_MS - (performance.now() - started)));
  }

  return {
    setEnabled(on) {
      enabled = on;
      trigger.reset();
      resetMotion();
      clearTimeout(timer);
      timer = 0;
      if (on) {
        pausedUntil = 0;
        schedule(0);
      } else {
        onStatus(null);
      }
    },
    setSensitivity(key) {
      trigger.setThreshold(AUTO_SENSITIVITY[key] ?? AUTO_SENSITIVITY.normal);
    },
    /** Re-arm after a photo was taken (or the preview closed). */
    resume(delayMs = RESUME_DELAY_MS) {
      pausedUntil = performance.now() + delayMs;
      trigger.reset();
    },
  };
}
