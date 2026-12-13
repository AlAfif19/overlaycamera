// Sketch mode: Sobel edge detection on a 2D canvas ImageData.
// Pure functions (no DOM) so they run in Node tests as well as the browser.

const LOW_CUTOFF = 0.2; // edges weaker than 20% of the reference are dropped (noise)
const MIN_REFERENCE = 40; // keeps almost-flat images from amplifying noise

/** Separable [1 2 1] / 4 blur, clamped at the borders. */
function blur3(src, w, h) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const l = src[row + (x > 0 ? x - 1 : x)];
      const r = src[row + (x < w - 1 ? x + 1 : x)];
      tmp[row + x] = (l + 2 * src[row + x] + r) / 4;
    }
  }
  for (let y = 0; y < h; y++) {
    const up = (y > 0 ? y - 1 : y) * w;
    const down = (y < h - 1 ? y + 1 : y) * w;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      out[row + x] = (tmp[up + x] + 2 * tmp[row + x] + tmp[down + x]) / 4;
    }
  }
  return out;
}

/** Value below which `fraction` of the non-zero magnitudes fall. */
function percentile(values, max, fraction) {
  const BINS = 1024;
  const hist = new Uint32Array(BINS);
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v > 0) {
      hist[Math.min(BINS - 1, Math.floor((v / max) * (BINS - 1)))]++;
      count++;
    }
  }
  const target = count * fraction;
  let seen = 0;
  for (let b = 0; b < BINS; b++) {
    seen += hist[b];
    if (seen >= target) return ((b + 1) / BINS) * max;
  }
  return max;
}

/**
 * Edge strength per pixel (0–255) for an RGBA ImageData-like object
 * ({ data, width, height }). Transparent pixels are treated as white.
 */
export function edgeMagnitude({ data, width: w, height: h }) {
  const n = w * h;
  const out = new Uint8ClampedArray(n);
  if (w < 3 || h < 3) return out;

  const gray = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = data[p + 3] / 255;
    const luma = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    gray[i] = luma * a + 255 * (1 - a);
  }
  const g = blur3(gray, w, h);

  const mag = new Float32Array(n);
  let max = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const tl = g[i - w - 1];
      const t = g[i - w];
      const tr = g[i - w + 1];
      const l = g[i - 1];
      const r = g[i + 1];
      const bl = g[i + w - 1];
      const b = g[i + w];
      const br = g[i + w + 1];
      const gx = tr + 2 * r + br - (tl + 2 * l + bl);
      const gy = bl + 2 * b + br - (tl + 2 * t + tr);
      const m = Math.sqrt(gx * gx + gy * gy);
      mag[i] = m;
      if (m > max) max = m;
    }
  }
  if (max === 0) return out;

  // Normalise against a high percentile so line contrast doesn't depend on exposure.
  const ref = Math.max(MIN_REFERENCE, percentile(mag, max, 0.98));
  for (let i = 0; i < n; i++) {
    const v = (mag[i] / ref - LOW_CUTOFF) / (1 - LOW_CUTOFF);
    out[i] = v <= 0 ? 0 : Math.round(Math.min(1, v) * 255);
  }
  return out;
}

/**
 * RGBA pixels for the edge map: black lines (white when inverted) on a
 * transparent background, so the camera stays visible between the lines.
 */
export function renderEdges(magnitude, invert = false) {
  const rgba = new Uint8ClampedArray(magnitude.length * 4);
  const c = invert ? 255 : 0;
  for (let i = 0, p = 0; i < magnitude.length; i++, p += 4) {
    rgba[p] = c;
    rgba[p + 1] = c;
    rgba[p + 2] = c;
    rgba[p + 3] = magnitude[i];
  }
  return rgba;
}
