import { test } from 'node:test';
import assert from 'node:assert/strict';
import { edgeMagnitude, renderEdges } from '../js/sketch.js';

function image(width, height, pixel) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data.set(pixel(x, y), (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

test('edgeMagnitude: strong response on a vertical edge, none in flat areas', () => {
  const img = image(20, 20, (x) => (x < 10 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
  const mag = edgeMagnitude(img);
  const at = (x, y) => mag[y * 20 + x];
  assert.ok(at(9, 10) > 200 || at(10, 10) > 200, 'edge should be strong');
  assert.equal(at(3, 10), 0);
  assert.equal(at(16, 10), 0);
});

test('edgeMagnitude: flat and fully transparent images have no edges', () => {
  assert.ok(edgeMagnitude(image(16, 16, () => [120, 80, 40, 255])).every((v) => v === 0));
  assert.ok(edgeMagnitude(image(16, 16, (x) => [x * 16, 0, 0, 0])).every((v) => v === 0));
});

test('edgeMagnitude: tiny images do not crash', () => {
  assert.equal(edgeMagnitude(image(2, 2, () => [0, 0, 0, 255])).length, 4);
});

test('renderEdges: black lines by default, white when inverted, alpha = strength', () => {
  const mag = new Uint8ClampedArray([0, 128, 255]);
  assert.deepEqual([...renderEdges(mag)], [0, 0, 0, 0, 0, 0, 0, 128, 0, 0, 0, 255]);
  assert.deepEqual([...renderEdges(mag, true).slice(4, 8)], [255, 255, 255, 128]);
});
