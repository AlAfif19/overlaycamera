// Entry point: wires the UI to camera, overlay, capture and storage.

import { applyTranslations, t, tList } from './i18n.js';
import { CAMERA_ERROR_CODES, CameraError, FRAME_RATES, RESOLUTIONS, createCamera } from './camera.js';
import { createOverlay } from './overlay.js';
import {
  PHOTO_FORMATS,
  canShareFile,
  captureFrame,
  downloadBlob,
  makeFileName,
  shareFile,
} from './capture.js';
import { aspectFrame } from './geometry.js';
import { createAutoShot } from './autoshot.js';
import { AUTO_SENSITIVITY } from './vision.js';
import * as storage from './storage.js';
import { createWakeLock } from './wakelock.js';
import { createSound } from './sound.js';
import { registerServiceWorker } from './pwa.js';
import { isAndroid, isIOS, isStandalone } from './platform.js';

const $ = (id) => document.getElementById(id);

const els = {
  stage: $('stage'),
  video: $('video'),
  overlay: $('overlay'),
  frame: $('frame'),
  grid: $('grid'),
  countdown: $('countdown'),
  flash: $('flash'),
  topbar: document.querySelector('.topbar'),
  btnAuto: $('btn-auto'),
  autoStatus: $('auto-status'),
  autoText: $('auto-text'),
  btnTimer: $('btn-timer'),
  timerBadge: $('timer-badge'),
  btnTorch: $('btn-torch'),
  btnGrid: $('btn-grid'),
  btnSettings: $('btn-settings'),
  panel: $('panel'),
  btnCollapse: $('btn-collapse'),
  panelTools: $('panel-tools'),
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
  evRow: $('ev-row'),
  ev: $('ev'),
  evValue: $('ev-value'),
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
  settings: $('settings'),
  btnSettingsClose: $('btn-settings-close'),
  settingsActive: $('settings-active'),
  setMirror: $('set-mirror'),
  setSound: $('set-sound'),
  setGrid: $('set-grid'),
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

/** Runs fn once per animation frame with the latest value (for sliders → camera). */
function rafThrottle(fn) {
  let frame = 0;
  let latest;
  return (value) => {
    latest = value;
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        fn(latest);
      });
    }
  };
}

const setPressed = (btn, on) => btn.setAttribute('aria-pressed', String(on));

function setLabel(el, text) {
  el.setAttribute('aria-label', text);
  el.title = text;
}

let toastTimer = 0;
function toast(message) {
  clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), 2600);
}

// --- Preferences (small, non-sensitive → localStorage) ---------------------------

const PREFS_KEY = 'photo-tracer:prefs';
const TIMER_STEPS = [0, 3, 5, 10];
const ASPECTS = ['full', '4:3', '16:9', '1:1'];

const DEFAULT_PREFS = {
  onboarded: false,
  facing: 'environment',
  grid: false,
  timer: 0,
  autoShot: false,
  autoSensitivity: 'normal',
  aspect: 'full',
  resolution: 'max',
  fps: '30',
  format: 'high',
  mirrorFront: true, // front camera photo = what was seen on screen
  sound: true,
  panelCollapsed: false,
};

function loadPrefs() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') ?? {};
  } catch {
    // Corrupt or blocked storage: keep defaults.
  }
  const p = { ...DEFAULT_PREFS };
  const oneOf = (key, allowed) => {
    if (allowed.includes(saved[key])) p[key] = saved[key];
  };
  for (const key of ['onboarded', 'grid', 'mirrorFront', 'sound', 'panelCollapsed', 'autoShot']) {
    if (typeof saved[key] === 'boolean') p[key] = saved[key];
  }
  oneOf('facing', ['environment', 'user']);
  oneOf('timer', TIMER_STEPS);
  oneOf('aspect', ASPECTS);
  oneOf('autoSensitivity', Object.keys(AUTO_SENSITIVITY));
  oneOf('resolution', Object.keys(RESOLUTIONS));
  oneOf('fps', FRAME_RATES);
  oneOf('format', Object.keys(PHOTO_FORMATS));
  return p;
}

const prefs = loadPrefs();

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

  if (els.settings.open) els.settings.close();
  showScreen('error');
  (els.errorRetry.hidden ? els.errorTitle : els.errorRetry).focus?.();
}

// --- Camera --------------------------------------------------------------------

const wakeLock = createWakeLock();
const sound = createSound();
let cameraInfo = null;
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
    const info = await camera.start(prefs.facing, { resolution: prefs.resolution, fps: prefs.fps });
    if (!info) return; // superseded by a newer start/stop
    cameraStartedOnce = true;
    cameraInfo = info;
    els.video.classList.toggle('is-mirrored', info.mirrored);
    showScreen(null);
    updateCameraControls(info);
    updateActiveInfo();
    wakeLock.enable();
  } catch (err) {
    cameraInfo = null;
    showError(err instanceof CameraError ? err.code : 'unknown');
  }
}

function stopCamera() {
  cancelCountdown();
  camera.stop();
  wakeLock.disable();
  els.btnShutter.disabled = true;
}

function setupRange(row, input, output, range, format) {
  row.hidden = !range;
  if (!range) return;
  Object.assign(input, { min: range.min, max: range.max, step: range.step });
  input.value = String(range.value);
  output.textContent = format(Number(range.value));
}

const formatZoom = (v) => `${v.toFixed(1)}×`;
const formatEv = (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`;

function updateCameraControls(info) {
  // Torch, zoom and exposure only appear when the hardware supports them.
  els.btnTorch.hidden = !info.torch;
  setPressed(els.btnTorch, false);
  setupRange(els.zoomRow, els.zoom, els.zoomValue, info.zoom, formatZoom);
  setupRange(els.evRow, els.ev, els.evValue, info.exposure, formatEv);

  camera.hasMultipleCameras().then((multiple) => {
    els.btnSwitch.hidden = !multiple;
  });
}

function updateActiveInfo() {
  const { width, height, frameRate } = camera.describe();
  els.settingsActive.textContent = width
    ? t(frameRate ? 'settings.active' : 'settings.activeNoFps', { w: width, h: height, fps: frameRate })
    : '';
}

// --- Photo frame (aspect ratio) -----------------------------------------------------

/** Frame of the photo in stage px, or null for full screen. */
function currentFrame() {
  const stage = els.stage.getBoundingClientRect();
  if (prefs.aspect === 'full' || !stage.width || !stage.height) return null;
  const panel = els.panel.getBoundingClientRect();
  const top = els.topbar.getBoundingClientRect().bottom - stage.top;
  const sideways = panel.left - stage.left > stage.width / 3; // landscape: panel on the right
  const area = {
    x: 0,
    y: top,
    w: sideways ? panel.left - stage.left : stage.width,
    h: (sideways ? stage.height : panel.top - stage.top) - top,
  };
  return aspectFrame(prefs.aspect, stage.width, stage.height, area);
}

function layoutFrame() {
  const frame = currentFrame();
  els.frame.hidden = !frame;
  // The rule-of-thirds grid follows the photo frame.
  const box = frame
    ? { left: `${frame.x}px`, top: `${frame.y}px`, width: `${frame.w}px`, height: `${frame.h}px` }
    : { left: '', top: '', width: '', height: '' };
  Object.assign(els.grid.style, box);
  if (frame) Object.assign(els.frame.style, box);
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

// --- Auto-capture ------------------------------------------------------------------

const autoShot = createAutoShot({
  video: els.video,
  stage: els.stage,
  overlay,
  getFrame: currentFrame,
  isMirrored: () => Boolean(cameraInfo?.mirrored),
  canRun: () =>
    camera.isActive() &&
    !document.hidden &&
    !capturing &&
    !countdownTimer &&
    !els.preview.open &&
    !els.settings.open &&
    Object.values(screens).every((el) => el.hidden),
  onStatus: renderAutoStatus,
  onFire: () => takePhoto(),
});

function renderAutoStatus(state) {
  els.btnShutter.style.setProperty('--match', state ? state.score.toFixed(3) : '0');
  els.btnShutter.classList.toggle('is-ready', state?.reason === 'ok');
  els.autoStatus.hidden = !state;
  if (!state) return;
  const p = Math.round(state.score * 100);
  const key = state.reason === 'ok' ? 'auto.hold' : `auto.${state.reason}`;
  els.autoText.textContent = t(key, { p });
  els.autoStatus.dataset.state = state.reason;
  els.autoStatus.style.setProperty('--progress', state.progress.toFixed(3));
}

function setAutoShot(on, announce = false) {
  prefs.autoShot = on;
  savePrefs();
  setPressed(els.btnAuto, on);
  els.btnShutter.classList.toggle('is-auto', on);
  autoShot.setEnabled(on);
  if (announce) toast(on ? t('auto.on') : t('auto.off'));
}

// --- UI preferences: grid, timer, panel ------------------------------------------------

function setGrid(on) {
  prefs.grid = on;
  savePrefs();
  els.grid.hidden = !on;
  setPressed(els.btnGrid, on);
  els.setGrid.checked = on;
}

function updateTimerUi() {
  const on = prefs.timer > 0;
  setPressed(els.btnTimer, on);
  els.timerBadge.hidden = !on;
  els.timerBadge.textContent = on ? String(prefs.timer) : '';
  setLabel(els.btnTimer, on ? t('timer.set', { s: prefs.timer }) : t('timer.off'));
}

function setCollapsed(collapsed) {
  prefs.panelCollapsed = collapsed;
  savePrefs();
  els.panelTools.hidden = collapsed;
  els.panel.classList.toggle('is-collapsed', collapsed);
  els.btnCollapse.setAttribute('aria-expanded', String(!collapsed));
  setLabel(els.btnCollapse, t(collapsed ? 'panel.expand' : 'panel.collapse'));
  layoutFrame();
}

// --- Capture & save -----------------------------------------------------------

let shot = null; // { blob, file, url } of the photo in the preview
let capturing = false;
let countdownTimer = 0;

function flash() {
  els.flash.classList.remove('is-active');
  void els.flash.offsetWidth; // restart the CSS animation
  els.flash.classList.add('is-active');
}

function cancelCountdown() {
  if (!countdownTimer) return;
  clearInterval(countdownTimer);
  countdownTimer = 0;
  els.countdown.hidden = true;
  els.btnShutter.classList.remove('is-counting');
  setLabel(els.btnShutter, t('camera.shutter'));
}

function startCountdown(seconds) {
  let remaining = seconds;
  const tick = () => {
    els.countdown.textContent = String(remaining);
    els.countdown.classList.remove('is-tick');
    void els.countdown.offsetWidth;
    els.countdown.classList.add('is-tick');
    if (prefs.sound) sound.beep(remaining === 1);
  };
  els.countdown.hidden = false;
  els.btnShutter.classList.add('is-counting');
  setLabel(els.btnShutter, t('timer.cancel'));
  tick();
  countdownTimer = setInterval(() => {
    remaining -= 1;
    if (remaining > 0) {
      tick();
      return;
    }
    cancelCountdown();
    takePhoto();
  }, 1000);
}

function onShutter() {
  if (countdownTimer) {
    cancelCountdown();
    return;
  }
  if (capturing || !camera.isActive()) return;
  sound.unlock(); // must happen inside the tap for timer beeps to play later
  if (prefs.timer > 0) startCountdown(prefs.timer);
  else takePhoto();
}

async function takePhoto() {
  if (capturing || !camera.isActive()) return;
  capturing = true;
  els.btnShutter.disabled = true;
  // Vibration needs a prior tap on the page; skip it otherwise to avoid console warnings.
  if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(15);
  if (prefs.sound) sound.shutter();
  flash();
  try {
    const { width, height } = els.video.getBoundingClientRect();
    const blob = await captureFrame({
      video: els.video,
      track: camera.track,
      viewW: width,
      viewH: height,
      rect: currentFrame(),
      mirror: Boolean(cameraInfo?.mirrored && prefs.mirrorFront),
      format: prefs.format,
    });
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
  const ext = (PHOTO_FORMATS[prefs.format] ?? PHOTO_FORMATS.high).ext;
  const file = new File([blob], makeFileName(new Date(), ext), { type: blob.type });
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
  if (prefs.autoShot) autoShot.resume();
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

// --- Settings sheet -------------------------------------------------------------

function syncSettingsUi() {
  for (const group of els.settings.querySelectorAll('[data-setting]')) {
    const value = String(prefs[group.dataset.setting]);
    for (const input of group.querySelectorAll('input[type="radio"]')) input.checked = input.value === value;
  }
  els.setMirror.checked = prefs.mirrorFront;
  els.setSound.checked = prefs.sound;
  els.setGrid.checked = prefs.grid;
  updateActiveInfo();
}

function applySetting(key, raw) {
  const value = key === 'timer' ? Number(raw) : raw;
  if (prefs[key] === value) return;
  prefs[key] = value;
  savePrefs();
  if (key === 'timer') updateTimerUi();
  if (key === 'autoSensitivity') autoShot.setSensitivity(value);
  if (key === 'aspect') layoutFrame();
  if ((key === 'resolution' || key === 'fps') && cameraWanted) startCamera();
}

function openSettings() {
  syncSettingsUi();
  els.settings.showModal();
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

  // Top bar
  els.btnAuto.addEventListener('click', () => setAutoShot(!prefs.autoShot, true));
  els.btnGrid.addEventListener('click', () => setGrid(!prefs.grid));
  els.btnTimer.addEventListener('click', () => {
    const next = TIMER_STEPS[(TIMER_STEPS.indexOf(prefs.timer) + 1) % TIMER_STEPS.length];
    applySetting('timer', next);
    toast(next ? t('timer.set', { s: next }) : t('timer.off'));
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
  els.btnSettings.addEventListener('click', openSettings);

  // Panel
  els.btnCollapse.addEventListener('click', () => setCollapsed(!prefs.panelCollapsed));
  const applyZoom = rafThrottle((value) => camera.setZoom(value).catch(() => {}));
  els.zoom.addEventListener('input', () => {
    const value = Number(els.zoom.value);
    els.zoomValue.textContent = formatZoom(value);
    applyZoom(value);
  });
  const applyExposure = rafThrottle((value) => camera.setExposure(value).catch(() => {}));
  els.ev.addEventListener('input', () => {
    const value = Number(els.ev.value);
    els.evValue.textContent = formatEv(value);
    applyExposure(value);
  });
  els.btnSwitch.addEventListener('click', async () => {
    cancelCountdown();
    prefs.facing = prefs.facing === 'environment' ? 'user' : 'environment';
    savePrefs();
    els.btnSwitch.disabled = true;
    await startCamera();
    els.btnSwitch.disabled = false;
  });

  // Settings sheet
  els.settings.addEventListener('change', (e) => {
    const input = e.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (input.type === 'radio') {
      applySetting(input.closest('[data-setting]').dataset.setting, input.value);
    } else if (input === els.setMirror) {
      prefs.mirrorFront = input.checked;
      savePrefs();
    } else if (input === els.setSound) {
      prefs.sound = input.checked;
      savePrefs();
    } else if (input === els.setGrid) {
      setGrid(input.checked);
    }
  });
  els.btnSettingsClose.addEventListener('click', () => els.settings.close());
  els.settings.addEventListener('click', (e) => {
    // A click on the backdrop targets the <dialog> itself, outside its box.
    if (e.target !== els.settings) return;
    const r = els.settings.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!inside) els.settings.close();
  });
  els.video.addEventListener('resize', updateActiveInfo); // fires when the stream size changes

  // Capture
  els.btnShutter.addEventListener('click', onShutter);
  els.btnRetake.addEventListener('click', closePreview);
  els.btnSave.addEventListener('click', save);
  els.btnDownload.addEventListener('click', download);

  // Keyboard (desktop): arrows move, +/- zoom, [ ] rotate the reference.
  document.addEventListener('keydown', (e) => {
    if (els.preview.open || els.settings.open || !overlay.hasImage()) return;
    if (e.altKey || e.metaKey || e.ctrlKey) return;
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

  // Keep the overlay and photo frame fitted on rotation/resize and panel changes.
  const relayout = new ResizeObserver(() => {
    overlay.layout();
    layoutFrame();
  });
  relayout.observe(els.stage);
  relayout.observe(els.panel);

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
  setGrid(prefs.grid);
  updateTimerUi();
  setCollapsed(prefs.panelCollapsed);
  autoShot.setSensitivity(prefs.autoSensitivity);
  setAutoShot(prefs.autoShot);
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
