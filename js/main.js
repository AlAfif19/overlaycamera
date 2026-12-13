// Entry point: wires the UI to camera, overlay, capture and storage.

import { applyTranslations, t, tList } from './i18n.js';
import { CAMERA_ERROR_CODES, CameraError, createCamera } from './camera.js';
import { createOverlay } from './overlay.js';
import { canShareFile, captureFrame, downloadBlob, makeFileName, shareFile } from './capture.js';
import * as storage from './storage.js';
import { createWakeLock } from './wakelock.js';
import { registerServiceWorker } from './pwa.js';
import { isAndroid, isIOS, isStandalone } from './platform.js';

const $ = (id) => document.getElementById(id);

const els = {
  stage: $('stage'),
  video: $('video'),
  overlay: $('overlay'),
  grid: $('grid'),
  flash: $('flash'),
  btnTorch: $('btn-torch'),
  btnGrid: $('btn-grid'),
  refTools: $('ref-tools'),
  opacity: $('opacity'),
  opacityValue: $('opacity-value'),
  btnSketch: $('btn-sketch'),
  btnInvert: $('btn-invert'),
  btnFlip: $('btn-flip'),
  btnLock: $('btn-lock'),
  btnReset: $('btn-reset'),
  btnClear: $('btn-clear'),
  zoomRow: $('zoom-row'),
  zoom: $('zoom'),
  zoomValue: $('zoom-value'),
  btnPick: $('btn-pick'),
  refThumb: $('ref-thumb'),
  pickIcon: $('pick-icon'),
  pickLabel: $('pick-label'),
  btnShutter: $('btn-shutter'),
  btnSwitch: $('btn-switch'),
  fileInput: $('file-input'),
  loading: $('loading'),
  onboarding: $('onboarding'),
  btnOnboardStart: $('btn-onboard-start'),
  error: $('error'),
  errorTitle: $('error-title'),
  errorBody: $('error-body'),
  errorStepsWrap: $('error-steps-wrap'),
  errorSteps: $('error-steps'),
  errorStandalone: $('error-standalone'),
  errorRetry: $('error-retry'),
  errorSafari: $('error-safari'),
  preview: $('preview'),
  previewImg: $('preview-img'),
  previewHint: $('preview-hint'),
  btnRetake: $('btn-retake'),
  btnDownload: $('btn-download'),
  btnSave: $('btn-save'),
  updateBanner: $('update-banner'),
  btnUpdateReload: $('btn-update-reload'),
  btnUpdateDismiss: $('btn-update-dismiss'),
  toast: $('toast'),
};

// --- Small helpers -------------------------------------------------------------

function debounce(fn, ms) {
  let timer = 0;
  const debounced = () => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };
  debounced.flush = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
    fn();
  };
  return debounced;
}

const setPressed = (btn, on) => btn.setAttribute('aria-pressed', String(on));

let toastTimer = 0;
function toast(message) {
  clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), 2600);
}

// --- Preferences (small, non-sensitive → localStorage) ---------------------------

const PREFS_KEY = 'photo-tracer:prefs';
const prefs = { onboarded: false, grid: false, facing: 'environment' };
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}'));
} catch {
  // Corrupt or blocked storage: keep defaults.
}
if (prefs.facing !== 'user') prefs.facing = 'environment';
prefs.grid = prefs.grid === true;
prefs.onboarded = prefs.onboarded === true;
function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage full or disabled; preferences are optional.
  }
}

// --- Screens -------------------------------------------------------------------

const screens = { loading: els.loading, onboarding: els.onboarding, error: els.error };

function showScreen(name) {
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
  els.btnShutter.disabled = name !== null || !camera.isActive();
}

function showError(code) {
  const c = CAMERA_ERROR_CODES.includes(code) ? code : 'unknown';
  els.errorTitle.textContent = t(`error.${c}.title`);
  els.errorBody.textContent = t(`error.${c}.body`);

  const platform = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop';
  const steps = c === 'denied' ? tList(`error.denied.${platform}`) : [];
  els.errorSteps.replaceChildren(
    ...steps.map((text) => Object.assign(document.createElement('li'), { textContent: text })),
  );
  els.errorStepsWrap.hidden = steps.length === 0;

  // Camera permission in an installed iOS web app is flaky; offer Safari as a way out.
  const iosStandalone = isIOS && isStandalone();
  els.errorStandalone.hidden = !iosStandalone;
  els.errorSafari.hidden = !iosStandalone;
  els.errorSafari.href = location.href;
  els.errorRetry.hidden = c === 'insecure' || c === 'unsupported';

  showScreen('error');
  (els.errorRetry.hidden ? els.errorTitle : els.errorRetry).focus?.();
}

// --- Camera --------------------------------------------------------------------

const wakeLock = createWakeLock();
let cameraWanted = false;
let cameraStartedOnce = false;
let restartingAfterEnd = false;

const camera = createCamera(els.video, {
  onEnded() {
    // Another app took the camera, or the OS interrupted it: try once, then explain.
    if (document.hidden || restartingAfterEnd) return;
    restartingAfterEnd = true;
    startCamera().finally(() => {
      restartingAfterEnd = false;
    });
  },
});

async function startCamera() {
  cameraWanted = true;
  if (!cameraStartedOnce) showScreen('loading');
  try {
    const info = await camera.start(prefs.facing);
    if (!info) return; // superseded by a newer start/stop
    cameraStartedOnce = true;
    els.video.classList.toggle('is-mirrored', info.mirrored);
    showScreen(null);
    updateCameraControls(info);
    wakeLock.enable();
  } catch (err) {
    showError(err instanceof CameraError ? err.code : 'unknown');
  }
}

function stopCamera() {
  camera.stop();
  wakeLock.disable();
  els.btnShutter.disabled = true;
}

function updateCameraControls(info) {
  // Torch (P2): only when the hardware supports it.
  els.btnTorch.hidden = !info.torch;
  setPressed(els.btnTorch, false);

  // Optical/digital zoom (P2).
  els.zoomRow.hidden = !info.zoom;
  if (info.zoom) {
    Object.assign(els.zoom, { min: info.zoom.min, max: info.zoom.max, step: info.zoom.step });
    els.zoom.value = String(info.zoom.value);
    els.zoomValue.textContent = `${Number(info.zoom.value).toFixed(1)}×`;
  }

  camera.hasMultipleCameras().then((multiple) => {
    els.btnSwitch.hidden = !multiple;
  });
}

// --- Overlay -------------------------------------------------------------------

const persistState = debounce(() => {
  if (overlay.hasImage()) storage.saveState(overlay.getState()).catch(() => {});
}, 400);

const overlay = createOverlay({ stage: els.stage, canvas: els.overlay, onChange: persistState });

let thumbUrl = null;
function setThumbnail(blob) {
  if (thumbUrl) URL.revokeObjectURL(thumbUrl);
  thumbUrl = blob ? URL.createObjectURL(blob) : null;
  els.refThumb.hidden = !thumbUrl;
  els.pickIcon.hidden = Boolean(thumbUrl);
  if (thumbUrl) els.refThumb.src = thumbUrl;
  else els.refThumb.removeAttribute('src');
}

function syncRefUi() {
  const s = overlay.getState();
  const hasImage = overlay.hasImage();
  els.refTools.disabled = !hasImage;
  const percent = Math.round(s.opacity * 100);
  els.opacity.value = String(percent);
  els.opacityValue.textContent = `${percent}%`;
  els.opacity.setAttribute('aria-valuetext', `${percent}%`);
  setPressed(els.btnSketch, s.sketch);
  setPressed(els.btnInvert, s.invert);
  els.btnInvert.disabled = !s.sketch;
  setPressed(els.btnFlip, s.flip);
  setPressed(els.btnLock, s.locked);
  els.stage.classList.toggle('is-locked', s.locked);
  els.pickLabel.textContent = hasImage ? t('ref.change') : t('ref.pick');
}

async function loadReference(file) {
  if (file.type && !file.type.startsWith('image/')) {
    toast(t('ref.notImage'));
    return;
  }
  try {
    const stored = await overlay.setImage(file);
    setThumbnail(stored);
    syncRefUi();
    storage
      .saveImage(stored)
      .then(() => storage.saveState(overlay.getState()))
      .catch(() => {});
  } catch {
    toast(t('ref.loadFailed'));
  }
}

async function restoreSession() {
  try {
    const session = await storage.loadSession();
    if (!session || overlay.hasImage()) return;
    await overlay.setImage(session.blob, session.state);
    setThumbnail(session.blob);
    syncRefUi();
  } catch {
    // Nothing saved, or storage unavailable (private mode): start fresh.
  }
}

// --- Capture & save -----------------------------------------------------------

let shot = null; // { blob, file, url } of the photo in the preview
let capturing = false;

function flash() {
  els.flash.classList.remove('is-active');
  void els.flash.offsetWidth; // restart the CSS animation
  els.flash.classList.add('is-active');
}

async function takePhoto() {
  if (capturing || !camera.isActive()) return;
  capturing = true;
  els.btnShutter.disabled = true;
  navigator.vibrate?.(15);
  flash();
  try {
    const { width, height } = els.video.getBoundingClientRect();
    const blob = await captureFrame({ video: els.video, track: camera.track, viewW: width, viewH: height });
    openPreview(blob);
  } catch (err) {
    console.error('Capture failed:', err);
    toast(t('capture.failed'));
  } finally {
    capturing = false;
    els.btnShutter.disabled = !camera.isActive();
  }
}

function openPreview(blob) {
  const file = new File([blob], makeFileName(), { type: blob.type });
  shot = { blob, file, url: URL.createObjectURL(blob) };
  els.previewImg.src = shot.url;

  const share = canShareFile(file);
  els.btnSave.textContent = share ? t('preview.share') : t('preview.save');
  // Android: a direct download lands in the gallery/Download folder; iOS's `download` doesn't reach Photos.
  els.btnDownload.hidden = !(share && !isIOS);
  els.previewHint.hidden = !(isIOS && !share);

  els.preview.showModal();
  els.btnSave.focus();
}

function closePreview() {
  if (els.preview.open) els.preview.close();
}

els.preview.addEventListener('close', () => {
  if (shot) URL.revokeObjectURL(shot.url);
  shot = null;
  els.previewImg.removeAttribute('src');
  els.btnShutter.focus();
});

function download() {
  if (!shot) return;
  downloadBlob(shot.blob, shot.file.name);
  toast(t('preview.downloaded'));
}

async function save() {
  if (!shot) return;
  if (!canShareFile(shot.file)) {
    if (isIOS) {
      els.previewHint.hidden = false; // long-press → "Save to Photos"
      return;
    }
    download();
    return;
  }
  try {
    await shareFile(shot.file);
  } catch (err) {
    if (err?.name === 'AbortError') return; // user closed the share sheet
    if (isIOS) els.previewHint.hidden = false;
    else download();
  }
}

// --- Wiring ----------------------------------------------------------------------

function bindUi() {
  // Onboarding & errors
  els.btnOnboardStart.addEventListener('click', () => {
    prefs.onboarded = true;
    savePrefs();
    startCamera();
  });
  els.errorRetry.addEventListener('click', startCamera);

  // Reference
  els.btnPick.addEventListener('click', () => els.fileInput.click());
  els.fileInput.addEventListener('change', () => {
    const file = els.fileInput.files?.[0];
    els.fileInput.value = ''; // allow picking the same file again
    if (file) loadReference(file);
  });
  els.opacity.addEventListener('input', () => {
    const percent = Number(els.opacity.value);
    overlay.setOpacity(percent / 100);
    els.opacityValue.textContent = `${percent}%`;
    els.opacity.setAttribute('aria-valuetext', `${percent}%`);
  });
  els.btnSketch.addEventListener('click', () => {
    overlay.setSketch(!overlay.getState().sketch);
    syncRefUi();
  });
  els.btnInvert.addEventListener('click', () => {
    overlay.setInvert(!overlay.getState().invert);
    syncRefUi();
  });
  els.btnFlip.addEventListener('click', () => {
    overlay.setFlip(!overlay.getState().flip);
    syncRefUi();
  });
  els.btnLock.addEventListener('click', () => {
    const locked = !overlay.getState().locked;
    overlay.setLocked(locked);
    syncRefUi();
    toast(locked ? t('ref.locked') : t('ref.unlocked'));
  });
  els.btnReset.addEventListener('click', () => overlay.reset());
  els.btnClear.addEventListener('click', () => {
    overlay.clear();
    setThumbnail(null);
    syncRefUi();
    storage.clearSession().catch(() => {});
    toast(t('ref.cleared'));
  });

  // Guides & camera
  els.btnGrid.addEventListener('click', () => {
    prefs.grid = !prefs.grid;
    savePrefs();
    els.grid.hidden = !prefs.grid;
    setPressed(els.btnGrid, prefs.grid);
  });
  els.btnTorch.addEventListener('click', async () => {
    const on = els.btnTorch.getAttribute('aria-pressed') !== 'true';
    try {
      await camera.setTorch(on);
      setPressed(els.btnTorch, on);
    } catch {
      toast(t('camera.torchFailed'));
    }
  });
  let zoomFrame = 0;
  els.zoom.addEventListener('input', () => {
    const value = Number(els.zoom.value);
    els.zoomValue.textContent = `${value.toFixed(1)}×`;
    cancelAnimationFrame(zoomFrame);
    zoomFrame = requestAnimationFrame(() => camera.setZoom(value).catch(() => {}));
  });
  els.btnSwitch.addEventListener('click', async () => {
    prefs.facing = prefs.facing === 'environment' ? 'user' : 'environment';
    savePrefs();
    els.btnSwitch.disabled = true;
    await startCamera();
    els.btnSwitch.disabled = false;
  });

  // Capture
  els.btnShutter.addEventListener('click', takePhoto);
  els.btnRetake.addEventListener('click', closePreview);
  els.btnSave.addEventListener('click', save);
  els.btnDownload.addEventListener('click', download);

  // Keyboard (desktop): arrows move, +/- zoom, [ ] rotate the reference.
  document.addEventListener('keydown', (e) => {
    if (els.preview.open || !overlay.hasImage() || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
    const step = e.shiftKey ? 1 : 10;
    const angle = ((e.shiftKey ? 1 : 5) * Math.PI) / 180;
    const actions = {
      ArrowLeft: () => overlay.nudge(-step, 0),
      ArrowRight: () => overlay.nudge(step, 0),
      ArrowUp: () => overlay.nudge(0, -step),
      ArrowDown: () => overlay.nudge(0, step),
      '+': () => overlay.zoomBy(1.1),
      '=': () => overlay.zoomBy(1.1),
      '-': () => overlay.zoomBy(1 / 1.1),
      '[': () => overlay.rotateBy(-angle),
      ']': () => overlay.rotateBy(angle),
    };
    const action = actions[e.key];
    if (!action) return;
    e.preventDefault();
    action();
  });

  // Keep the overlay fitted on rotation/resize.
  new ResizeObserver(() => overlay.layout()).observe(els.stage);

  // Stop iOS Safari from zooming the whole page during a pinch on the stage.
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  // Release the camera in the background (privacy + battery), resume on return.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      persistState.flush();
      if (cameraWanted) stopCamera();
    } else if (cameraWanted && !camera.isActive()) {
      startCamera();
    }
  });
  window.addEventListener('pagehide', () => persistState.flush());

  // Update banner
  els.btnUpdateDismiss.addEventListener('click', () => {
    els.updateBanner.hidden = true;
  });
}

async function shouldOnboard() {
  if (prefs.onboarded) return false;
  try {
    const status = await navigator.permissions?.query({ name: 'camera' });
    if (status?.state === 'granted') return false;
  } catch {
    // 'camera' isn't a queryable permission in every browser.
  }
  return true;
}

async function init() {
  applyTranslations();
  registerServiceWorker({
    onUpdate(apply) {
      els.updateBanner.hidden = false;
      els.btnUpdateReload.onclick = apply;
    },
  });
  bindUi();
  els.grid.hidden = !prefs.grid;
  setPressed(els.btnGrid, prefs.grid);
  syncRefUi();
  restoreSession();

  if (await shouldOnboard()) {
    showScreen('onboarding');
    els.btnOnboardStart.focus();
  } else {
    startCamera();
  }
}

init();
