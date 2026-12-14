// Auto-capture image analysis, checked on synthetic scenes with the kinds of
// differences a real camera adds: lighting, gamma, noise, shading, offsets.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_SENSITIVITY,
  analyzeFrame,
  canny,
  captureBlocker,
  createAutoTrigger,
  distanceTransform,
  estimateNoise,
  localNormalize,
  sobel,
} from '../js/vision.js';

const W = 128;
const H = 277;
const PAD = 30;

function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

/** Background gradient + random rectangles, discs and lines (with margin for shifting). */
function scene(seed) {
  const r = rng(seed);
  const w = W + 2 * PAD;
  const h = H + 2 * PAD;
  const g = new Float32Array(w * h);
  const a = r() * 80 + 60;
  const bx = r() * 0.4 - 0.2;
  const by = r() * 0.4 - 0.2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = a + bx * x + by * y;
  for (let k = 0; k < 14; k++) {
    const v = r() * 255;
    const cx = r() * w;
    const cy = r() * h;
    const s = 10 + r() * 50;
    const type = r();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const inside =
          type < 0.4
            ? Math.abs(dx) < s && Math.abs(dy) < s * 0.7
            : type < 0.8
              ? dx * dx + dy * dy < s * s
              : Math.abs(dx * 0.6 - dy * 0.8) < 3 && Math.abs(dx) < s * 2;
        if (inside) g[y * w + x] = v;
      }
    }
  }
  return { g, w };
}

/** Camera-like RGBA view of a scene. */
function shoot(sc, { dx = 0, dy = 0, gain = 1, offset = 0, gamma = 1, noise = 0, ramp = 0, seed = 9 } = {}) {
  const r = rng(seed);
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let v = sc.g[(y + PAD + dy) * sc.w + x + PAD + dx] / 255;
      v = Math.pow(Math.max(0, v), gamma) * gain * (1 + ramp * (x / W - 0.5)) + offset / 255;
      const p = (y * W + x) * 4;
      out[p] = out[p + 1] = out[p + 2] = v * 255 + noise * gauss(r);
      out[p + 3] = 255;
    }
  }
  return out;
}

/** Reference as shown on screen: a little smaller than the view (transparent margin). */
function asReference(rgba) {
  const out = new Uint8ClampedArray(rgba);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (x < 10 || x >= W - 10 || y < 20 || y >= H - 20) out[(y * W + x) * 4 + 3] = 0;
    }
  }
  return out;
}

const score = (cam, ref) => analyzeFrame({ cam, ref, width: W, height: H }).score;
const SEEDS = [1, 2, 3];
const { normal } = AUTO_SENSITIVITY;

test('match survives lighting, gamma, noise, darkness and uneven light', () => {
  for (const seed of SEEDS) {
    const sc = scene(seed);
    const ref = asReference(shoot(sc));
    const variants = {
      exposure: shoot(sc, { gain: 0.6, offset: 25, gamma: 1.3, noise: 8, seed }),
      dark: shoot(sc, { gain: 0.25, noise: 6, seed }),
      shading: shoot(sc, { ramp: 0.9, gain: 0.9 }),
      nudged2px: shoot(sc, { dx: 2, dy: 2, noise: 4 }),
    };
    for (const [name, cam] of Object.entries(variants)) {
      const s = score(cam, ref);
      assert.ok(s >= normal, `seed ${seed} ${name}: ${s.toFixed(2)} < ${normal}`);
    }
  }
});

test('misaligned or different scenes stay below the threshold', () => {
  for (const seed of SEEDS) {
    const sc = scene(seed);
    const ref = asReference(shoot(sc));
    const off = score(shoot(sc, { dx: 15, dy: 10, noise: 4 }), ref);
    const other = score(shoot(scene(seed + 100), { noise: 4 }), ref);
    const blank = score(shoot({ g: new Float32Array(sc.g.length).fill(120), w: sc.w }, { noise: 5 }), ref);
    assert.ok(off < normal, `seed ${seed} 15 px off: ${off.toFixed(2)}`);
    assert.ok(other < 0.2, `seed ${seed} other scene: ${other.toFixed(2)}`);
    assert.ok(blank < 0.2, `seed ${seed} blank wall: ${blank.toFixed(2)}`);
  }
});

test('closer alignment scores higher (score is a usable guide)', () => {
  const sc = scene(1);
  const ref = asReference(shoot(sc));
  const s = [0, 3, 8, 15].map((d) => score(shoot(sc, { dx: d, dy: d, noise: 3 }), ref));
  for (let i = 1; i < s.length; i++) assert.ok(s[i] < s[i - 1], `not decreasing: ${s.map((v) => v.toFixed(2))}`);
});

test('no reference visible → score 0 and "small"', () => {
  const cam = shoot(scene(1));
  const ref = new Uint8ClampedArray(W * H * 4); // fully transparent
  const r = analyzeFrame({ cam, ref, width: W, height: H });
  assert.equal(r.score, 0);
  assert.equal(captureBlocker(r, r.score, normal), 'small');
});

test('motion is estimated in px between consecutive frames', () => {
  const sc = scene(2);
  const ref = asReference(shoot(sc));
  const first = analyzeFrame({ cam: shoot(sc, { noise: 3, seed: 1 }), ref, width: W, height: H });
  const next = (dx) =>
    analyzeFrame({ cam: shoot(sc, { dx, noise: 3, seed: 2 }), ref, width: W, height: H, prevCamGray: first.camGray })
      .motion;
  const still = next(0);
  const shaky = next(4);
  const moved = next(12);
  assert.ok(still < 1.2, `still: ${still}`); // steady hand passes
  assert.ok(shaky > 1.2, `4 px: ${shaky}`); // shake blocks capture
  assert.ok(moved > shaky, `12 px: ${moved}`);
});

test('noise estimate tracks added noise', () => {
  const sc = scene(3);
  const gray = (rgba) => Float32Array.from({ length: W * H }, (_, i) => rgba[i * 4]);
  const clean = estimateNoise(gray(shoot(sc)), W, H);
  const noisy = estimateNoise(gray(shoot(sc, { noise: 10 })), W, H);
  assert.ok(clean < 4, `clean ${clean}`);
  assert.ok(noisy > 7 && noisy < 14, `noisy ${noisy}`);
});

test('local normalisation removes brightness and contrast differences', () => {
  const w = 40;
  const h = 40;
  const a = Float32Array.from({ length: w * h }, (_, i) => ((i % w) < 20 ? 60 : 160));
  const b = a.map((v) => v * 0.4 + 30);
  const na = localNormalize(a, w, h);
  const nb = localNormalize(b, w, h);
  const i = 20 * w + 19; // next to the step
  assert.ok(Math.sign(na[i]) === Math.sign(nb[i]) && Math.abs(na[i] - nb[i]) < 0.6);
});

test('canny gives a thin edge and the distance transform measures px', () => {
  const w = 30;
  const h = 30;
  const img = Float32Array.from({ length: w * h }, (_, i) => ((i % w) < 15 ? 0 : 3));
  const region = new Uint8Array(w * h).fill(1);
  const { edges, count } = canny(sobel(img, w, h), w, h, region);
  assert.ok(count >= h - 4 && count <= 2 * h, `edge pixels: ${count}`);
  const dist = distanceTransform(edges, w, h);
  let col = -1;
  for (let x = 0; x < w; x++) if (edges[15 * w + x]) col = x;
  assert.equal(dist[15 * w + col], 0);
  assert.ok(Math.abs(dist[15 * w + col + 5] - 5) < 0.01);
});

test('trigger fires only after the match holds steady', () => {
  const trigger = createAutoTrigger({ threshold: 0.7, holdMs: 600, smoothing: 1 });
  const good = { score: 0.9, coverage: 0.5, brightness: 120, clipped: 0, motion: 0.3 };
  assert.equal(trigger.update(good, 0).fire, false);
  assert.equal(trigger.update(good, 300).fire, false);
  assert.equal(trigger.update({ ...good, motion: 3 }, 400).reason, 'moving'); // shake resets
  assert.equal(trigger.update(good, 500).fire, false);
  assert.equal(trigger.update(good, 1000).fire, false);
  const done = trigger.update(good, 1100);
  assert.equal(done.fire, true);
  assert.equal(done.progress, 1);
});

test('capture is blocked by darkness, glare, shake and a low score', () => {
  const ok = { coverage: 0.5, brightness: 120, clipped: 0, motion: 0 };
  assert.equal(captureBlocker({ ...ok, brightness: 20 }, 0.9, 0.7), 'dark');
  assert.equal(captureBlocker({ ...ok, brightness: 240 }, 0.9, 0.7), 'bright');
  assert.equal(captureBlocker({ ...ok, clipped: 0.6 }, 0.9, 0.7), 'bright');
  assert.equal(captureBlocker({ ...ok, motion: 3 }, 0.9, 0.7), 'moving');
  assert.equal(captureBlocker(ok, 0.5, 0.7), 'low');
  assert.equal(captureBlocker(ok, 0.9, 0.7), 'ok');
});
