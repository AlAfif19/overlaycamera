// Reference overlay: opacity, drag / pinch-zoom / rotate, lock, flip, sketch.
// Moved with CSS transforms only (GPU-composited, no layout).

import { clamp, containRect, pinch, zoomAt } from './geometry.js';
import { edgeMagnitude, renderEdges } from './sketch.js';
import { canvasToBlob } from './capture.js';

export const MAX_REF_SIDE = 1600; // large photos (12 MP+) make gestures stutter
const SCALE_LIMITS = { minScale: 0.1, maxScale: 10 };
const DEG = Math.PI / 180;

const identity = () => ({ x: 0, y: 0, scale: 1, rotation: 0 });

/** Decodes an image file locally and downsizes it to at most maxSide px. */
async function decodeImage(blob, maxSide) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) throw new Error('Empty image');
    const k = Math.min(1, maxSide / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { canvas, resized: k < 1 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * @param {{ stage: HTMLElement, canvas: HTMLCanvasElement, onChange?: () => void }} p
 *   stage receives the gestures; canvas displays the reference.
 */
export function createOverlay({ stage, canvas, onChange = () => {} }) {
  const ctx = canvas.getContext('2d');
  const state = { opacity: 0.5, flip: false, locked: false, sketch: false, invert: false, ...identity() };
  const pointers = new Map();
  let source = null; // downsized reference
  let edges = null; // cached edge magnitudes for sketch mode
  let gesture = null;
  let frame = 0;

  const stageRect = () => stage.getBoundingClientRect();

  function toStagePoint(e) {
    const r = stageRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  }

  function render() {
    frame = 0;
    const { x, y, rotation, scale, flip, opacity } = state;
    canvas.style.transform =
      `translate(-50%, -50%) translate3d(${x}px, ${y}px, 0) ` +
      `rotate(${rotation}rad) scale(${scale}) scaleX(${flip ? -1 : 1})`;
    canvas.style.opacity = String(opacity);
  }

  function changed() {
    if (!frame) frame = requestAnimationFrame(render);
    onChange();
  }

  /** Base size: the reference fits the screen (contain) at scale 1. */
  function layout() {
    if (!source) return;
    const { width, height } = stageRect();
    if (!width || !height) return;
    const fit = containRect(source.width, source.height, width, height);
    canvas.style.width = `${fit.w}px`;
    canvas.style.height = `${fit.h}px`;
  }

  function paint() {
    if (!source) return;
    const { width, height } = source;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    } else {
      ctx.clearRect(0, 0, width, height);
    }
    if (state.sketch) {
      edges ??= edgeMagnitude(source.getContext('2d').getImageData(0, 0, width, height));
      ctx.putImageData(new ImageData(renderEdges(edges, state.invert), width, height), 0, 0);
    } else {
      ctx.drawImage(source, 0, 0);
    }
  }

  // --- Gestures (Pointer Events: one API for touch, pen and mouse) ---------

  function beginGesture() {
    if (state.locked || pointers.size === 0) {
      gesture = null;
      return;
    }
    const ids = [...pointers.keys()].slice(0, 2);
    gesture = {
      ids,
      points: ids.map((id) => ({ ...pointers.get(id) })),
      start: { x: state.x, y: state.y, scale: state.scale, rotation: state.rotation },
    };
  }

  function onPointerDown(e) {
    if (!source || state.locked) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    stage.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, toStagePoint(e));
    beginGesture(); // re-baseline whenever the number of fingers changes
  }

  function onPointerMove(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, toStagePoint(e));
    if (!gesture) return;
    const [a, b] = gesture.ids.map((id) => pointers.get(id));
    const { start, points } = gesture;
    if (b) {
      Object.assign(state, pinch(start, points[0], points[1], a, b, SCALE_LIMITS));
    } else {
      state.x = start.x + a.x - points[0].x;
      state.y = start.y + a.y - points[0].y;
    }
    changed();
  }

  function onPointerEnd(e) {
    if (pointers.delete(e.pointerId)) beginGesture();
  }

  function onWheel(e) {
    if (!source || state.locked) return;
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    if (e.shiftKey) {
      state.rotation += Math.sign(dy || e.deltaX) * 3 * DEG;
    } else {
      // ctrlKey is set for trackpad pinch, which reports small deltas.
      const factor = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015));
      Object.assign(state, zoomAt(state, toStagePoint(e), factor, SCALE_LIMITS));
    }
    changed();
  }

  stage.addEventListener('pointerdown', onPointerDown);
  stage.addEventListener('pointermove', onPointerMove);
  stage.addEventListener('pointerup', onPointerEnd);
  stage.addEventListener('pointercancel', onPointerEnd);
  stage.addEventListener('wheel', onWheel, { passive: false });

  // --- Persistence (position stored relative to the screen size) ----------

  function getState() {
    const { width, height } = stageRect();
    return {
      opacity: state.opacity,
      flip: state.flip,
      locked: state.locked,
      sketch: state.sketch,
      invert: state.invert,
      scale: state.scale,
      rotation: state.rotation,
      x: width ? state.x / width : 0,
      y: height ? state.y / height : 0,
    };
  }

  function applySaved(saved) {
    if (!saved || typeof saved !== 'object') return;
    const { width, height } = stageRect();
    if (isNum(saved.opacity)) state.opacity = clamp(saved.opacity, 0, 1);
    for (const key of ['flip', 'locked', 'sketch', 'invert']) {
      if (typeof saved[key] === 'boolean') state[key] = saved[key];
    }
    if (isNum(saved.scale)) state.scale = clamp(saved.scale, SCALE_LIMITS.minScale, SCALE_LIMITS.maxScale);
    if (isNum(saved.rotation)) state.rotation = saved.rotation;
    if (isNum(saved.x)) state.x = saved.x * width;
    if (isNum(saved.y)) state.y = saved.y * height;
  }

  // --- Public API -----------------------------------------------------------

  /**
   * Shows a new reference. Returns the blob worth persisting: the original
   * if it was small enough, otherwise the downsized JPEG.
   */
  async function setImage(blob, savedState) {
    const { canvas: next, resized } = await decodeImage(blob, MAX_REF_SIDE);
    source = next;
    edges = null;
    pointers.clear();
    gesture = null;
    Object.assign(state, identity());
    applySaved(savedState);
    canvas.hidden = false;
    layout();
    paint();
    render();
    onChange();
    return resized ? canvasToBlob(next, 'image/jpeg', 0.9) : blob;
  }

  function clear() {
    source = null;
    edges = null;
    pointers.clear();
    gesture = null;
    Object.assign(state, identity(), { locked: false });
    canvas.hidden = true;
    canvas.width = 0;
    canvas.height = 0;
    onChange();
  }

  /**
   * Draws the original reference (never the sketch) into ctx with exactly its
   * on-screen placement, scaled by k (analysis px per screen px). Used by
   * auto-capture to compare it with the camera. Returns false if there is none.
   */
  function drawReference(ctx, k) {
    if (!source) return false;
    const { width, height } = stageRect();
    if (!width || !height) return false;
    const fit = containRect(source.width, source.height, width, height);
    ctx.save();
    ctx.translate((width / 2 + state.x) * k, (height / 2 + state.y) * k);
    ctx.rotate(state.rotation);
    ctx.scale(state.scale * k * (state.flip ? -1 : 1), state.scale * k);
    ctx.drawImage(source, -fit.w / 2, -fit.h / 2, fit.w, fit.h);
    ctx.restore();
    return true;
  }

  return {
    setImage,
    clear,
    layout,
    getState,
    drawReference,
    hasImage: () => source !== null,
    setOpacity(value) {
      state.opacity = clamp(value, 0, 1);
      changed();
    },
    setFlip(on) {
      state.flip = on;
      changed();
    },
    setLocked(on) {
      state.locked = on;
      pointers.clear();
      gesture = null;
      onChange();
    },
    setSketch(on) {
      state.sketch = on;
      paint();
      onChange();
    },
    setInvert(on) {
      state.invert = on;
      if (state.sketch) paint();
      onChange();
    },
    reset() {
      Object.assign(state, identity());
      changed();
    },
    nudge(dx, dy) {
      if (state.locked) return;
      state.x += dx;
      state.y += dy;
      changed();
    },
    zoomBy(factor) {
      if (state.locked) return;
      Object.assign(state, zoomAt(state, { x: state.x, y: state.y }, factor, SCALE_LIMITS));
      changed();
    },
    rotateBy(radians) {
      if (state.locked) return;
      state.rotation += radians;
      changed();
    },
  };
}
