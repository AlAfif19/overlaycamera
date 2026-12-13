import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aspectFrame,
  containRect,
  coverCrop,
  mapCropToPhoto,
  pinch,
  viewRectToSource,
  zoomAt,
} from '../js/geometry.js';

const close = (actual, expected, eps = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${expected}, got ${actual}`);

test('coverCrop: landscape video on a portrait phone keeps full height, crops the sides', () => {
  const crop = coverCrop(1920, 1080, 390, 844);
  close(crop.sh, 1080);
  close(crop.sy, 0);
  close(crop.sw / crop.sh, 390 / 844);
  close(crop.sx, (1920 - crop.sw) / 2);
});

test('coverCrop: portrait video on a taller screen crops the sides', () => {
  const crop = coverCrop(1080, 1920, 390, 844);
  close(crop.sh, 1920);
  close(crop.sw / crop.sh, 390 / 844);
});

test('coverCrop: same aspect ratio returns the whole frame', () => {
  assert.deepEqual(coverCrop(1280, 720, 640, 360), { sx: 0, sy: 0, sw: 1280, sh: 720 });
});

test('coverCrop: rejects invalid sizes', () => {
  assert.throws(() => coverCrop(0, 1080, 390, 844), RangeError);
  assert.throws(() => coverCrop(1920, 1080, NaN, 844), RangeError);
});

test('containRect: centres and fits', () => {
  const r = containRect(1600, 900, 400, 800);
  close(r.w, 400);
  close(r.h, 225);
  close(r.y, (800 - 225) / 2);
});

test('mapCropToPhoto: 16:9 video inside a 4:3 still', () => {
  const full = { sx: 0, sy: 0, sw: 1920, sh: 1080 };
  const r = mapCropToPhoto(full, 1920, 1080, 4000, 3000);
  close(r.sx, 0);
  close(r.sw, 4000);
  close(r.sh, 2250);
  close(r.sy, 375);
});

test('mapCropToPhoto: preserves the crop aspect ratio', () => {
  const crop = coverCrop(1080, 1920, 390, 844);
  const r = mapCropToPhoto(crop, 1080, 1920, 3000, 4000);
  close(r.sw / r.sh, crop.sw / crop.sh);
});

const start = { x: 0, y: 0, scale: 1, rotation: 0 };

test('pinch: spreading two fingers symmetrically doubles the scale in place', () => {
  const r = pinch(start, { x: -50, y: 0 }, { x: 50, y: 0 }, { x: -100, y: 0 }, { x: 100, y: 0 });
  close(r.scale, 2);
  close(r.x, 0);
  close(r.y, 0);
  close(r.rotation, 0);
});

test('pinch: twisting rotates by the finger angle', () => {
  const r = pinch(start, { x: -50, y: 0 }, { x: 50, y: 0 }, { x: 0, y: -50 }, { x: 0, y: 50 });
  close(r.rotation, Math.PI / 2);
  close(r.scale, 1);
});

test('pinch: moving both fingers pans', () => {
  const r = pinch(start, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 30, y: 40 }, { x: 40, y: 40 });
  close(r.x, 30);
  close(r.y, 40);
});

test('pinch: keeps the content under the fingers when zooming off-centre', () => {
  const s = { x: 100, y: 0, scale: 1, rotation: 0 };
  // Fingers around the point (200, 0), which is 100px right of the overlay centre.
  const r = pinch(s, { x: 190, y: 0 }, { x: 210, y: 0 }, { x: 180, y: 0 }, { x: 220, y: 0 });
  close(r.scale, 2);
  close(r.x, 0); // centre moves away from the fingers by 2×
});

test('pinch: scale is clamped', () => {
  const r = pinch(start, { x: -1, y: 0 }, { x: 1, y: 0 }, { x: -1000, y: 0 }, { x: 1000, y: 0 }, { maxScale: 5 });
  close(r.scale, 5);
});

test('zoomAt: the point under the cursor stays fixed', () => {
  const s = { x: 20, y: -10, scale: 1.5, rotation: 0.3 };
  const p = { x: 80, y: 40 };
  const r = zoomAt(s, p, 2);
  close(r.scale, 3);
  // Vector from point to centre scales by the same factor.
  close(r.x - p.x, 2 * (s.x - p.x));
  close(r.y - p.y, 2 * (s.y - p.y));
  close(r.rotation, 0.3);
});

test('viewRectToSource: the full view equals coverCrop', () => {
  const full = viewRectToSource(1920, 1080, 390, 844, { x: 0, y: 0, w: 390, h: 844 });
  const cover = coverCrop(1920, 1080, 390, 844);
  for (const k of ['sx', 'sy', 'sw', 'sh']) close(full[k], cover[k]);
});

test('viewRectToSource: a sub-rect keeps its aspect ratio and position', () => {
  // Portrait video 1080×1920 in a 390×844 view; frame 390×520 starting at y=100.
  const r = viewRectToSource(1080, 1920, 390, 844, { x: 0, y: 100, w: 390, h: 520 });
  close(r.sw / r.sh, 390 / 520);
  const scale = 1920 / 844;
  close(r.sy, 100 * scale);
});

test('aspectFrame: full screen returns null', () => {
  assert.equal(aspectFrame('full', 390, 844), null);
});

test('aspectFrame: 4:3 on a portrait view is a 3:4 frame', () => {
  const f = aspectFrame('4:3', 390, 844);
  close(f.w, 390);
  close(f.h, 520);
  close(f.y, (844 - 520) / 2);
});

test('aspectFrame: centred in the free area above the controls when it fits', () => {
  const f = aspectFrame('1:1', 390, 844, { x: 0, y: 0, w: 390, h: 600 });
  close(f.w, 390);
  close(f.y, (600 - 390) / 2);
  // Too tall for the free area → centred in the whole view instead.
  const g = aspectFrame('16:9', 390, 844, { x: 0, y: 0, w: 390, h: 600 });
  close(g.y, (844 - g.h) / 2);
});

test('aspectFrame: landscape view uses a landscape frame', () => {
  const f = aspectFrame('16:9', 844, 390);
  close(f.w / f.h, 16 / 9);
});
