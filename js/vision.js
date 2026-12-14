// Image analysis for auto-capture: how well does the live camera match the
// reference as it is placed on screen? Pure functions on typed arrays, so the
// same code runs in a Web Worker, on the main thread and in Node tests.
//
// Pipeline (both images, at a small working resolution):
//   1. Grayscale (+ the reference's alpha as a mask of where it is shown)
//   2. Noise: estimate sensor noise (Immerkær) → adaptive Gaussian denoising
//   3. Lighting: local contrast normalisation (zero mean / unit variance in a
//      window) so exposure, shadows and light gradients don't matter
//   4. Edges: Sobel gradients → Canny (non-maximum suppression + hysteresis)
//   5. Similarity, each corrected for chance agreement:
//      - edge match: chamfer distance (tolerates a few px), precision/recall F1
//      - gradient orientation coherence (polarity independent)
//      - normalised cross-correlation of the normalised luminance
//   Plus capture conditions: brightness, clipping, noise and camera motion.

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// --- Basic operators ----------------------------------------------------------

function toGray(rgba, n) {
  const gray = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    gray[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }
  return gray;
}

/** Separable 5-tap Gaussian [1 4 6 4 1] / 16, clamped at the borders. */
export function gaussianBlur(src, w, h) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const k0 = 6 / 16;
  const k1 = 4 / 16;
  const k2 = 1 / 16;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const xm2 = x > 1 ? x - 2 : 0;
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x < w - 1 ? x + 1 : w - 1;
      const xp2 = x < w - 2 ? x + 2 : w - 1;
      tmp[row + x] =
        k2 * src[row + xm2] + k1 * src[row + xm1] + k0 * src[row + x] + k1 * src[row + xp1] + k2 * src[row + xp2];
    }
  }
  for (let y = 0; y < h; y++) {
    const ym2 = (y > 1 ? y - 2 : 0) * w;
    const ym1 = (y > 0 ? y - 1 : 0) * w;
    const yp1 = (y < h - 1 ? y + 1 : h - 1) * w;
    const yp2 = (y < h - 2 ? y + 2 : h - 1) * w;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      out[row + x] =
        k2 * tmp[ym2 + x] + k1 * tmp[ym1 + x] + k0 * tmp[row + x] + k1 * tmp[yp1 + x] + k2 * tmp[yp2 + x];
    }
  }
  return out;
}

/**
 * Sensor noise sigma (Immerkær 1996): response to a Laplacian-difference
 * kernel that cancels image structure up to second order.
 */
export function estimateNoise(gray, w, h) {
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v =
        gray[i - w - 1] - 2 * gray[i - w] + gray[i - w + 1] -
        2 * gray[i - 1] + 4 * gray[i] - 2 * gray[i + 1] +
        gray[i + w - 1] - 2 * gray[i + w] + gray[i + w + 1];
      sum += Math.abs(v);
    }
  }
  return (Math.sqrt(Math.PI / 2) * sum) / (6 * (w - 2) * (h - 2));
}

/** Summed-area table, (w+1)×(h+1). */
function integral(src, w, h, square = false) {
  const W = w + 1;
  const table = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      const v = src[y * w + x];
      rowSum += square ? v * v : v;
      table[(y + 1) * W + x + 1] = table[y * W + x + 1] + rowSum;
    }
  }
  return table;
}

function boxSum(table, W, x0, y0, x1, y1) {
  return table[y1 * W + x1] - table[y0 * W + x1] - table[y1 * W + x0] + table[y0 * W + x0];
}

/**
 * Local contrast normalisation: (v − local mean) / (local std + eps), clamped.
 * Removes lighting level, contrast and slow illumination gradients.
 */
export function localNormalize(src, w, h, radius = 6, eps = 8) {
  const W = w + 1;
  const s1 = integral(src, w, h);
  const s2 = integral(src, w, h, true);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h, y + radius + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w, x + radius + 1);
      const count = (x1 - x0) * (y1 - y0);
      const mean = boxSum(s1, W, x0, y0, x1, y1) / count;
      const variance = Math.max(0, boxSum(s2, W, x0, y0, x1, y1) / count - mean * mean);
      const v = (src[y * w + x] - mean) / (Math.sqrt(variance) + eps);
      out[y * w + x] = v < -3 ? -3 : v > 3 ? 3 : v;
    }
  }
  return out;
}

export function sobel(src, w, h) {
  const n = w * h;
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  const mag = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const tl = src[i - w - 1];
      const t = src[i - w];
      const tr = src[i - w + 1];
      const l = src[i - 1];
      const r = src[i + 1];
      const bl = src[i + w - 1];
      const b = src[i + w];
      const br = src[i + w + 1];
      const dx = tr + 2 * r + br - (tl + 2 * l + bl);
      const dy = bl + 2 * b + br - (tl + 2 * t + tr);
      gx[i] = dx;
      gy[i] = dy;
      mag[i] = Math.sqrt(dx * dx + dy * dy);
    }
  }
  return { gx, gy, mag };
}

/** Pixels whose whole (2r+1)² neighbourhood lies inside the mask and the image. */
export function erodeMask(mask, w, h, r) {
  const W = w + 1;
  const table = integral(mask, w, h);
  const out = new Uint8Array(w * h);
  const full = (2 * r + 1) ** 2;
  let count = 0;
  for (let y = r; y < h - r; y++) {
    for (let x = r; x < w - r; x++) {
      if (boxSum(table, W, x - r, y - r, x + r + 1, y + r + 1) === full) {
        out[y * w + x] = 1;
        count++;
      }
    }
  }
  return { mask: out, count };
}

function quantile(values, region, q) {
  let max = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    if (region[i] && values[i] > max) max = values[i];
  }
  if (max === 0) return 0;
  const BINS = 512;
  const hist = new Uint32Array(BINS);
  for (let i = 0; i < values.length; i++) {
    if (!region[i]) continue;
    hist[Math.min(BINS - 1, Math.floor((values[i] / max) * (BINS - 1)))]++;
    count++;
  }
  const target = count * q;
  let seen = 0;
  for (let b = 0; b < BINS; b++) {
    seen += hist[b];
    if (seen >= target) return ((b + 1) / BINS) * max;
  }
  return max;
}

const TAN_22_5 = 0.41421356;

/**
 * Canny edges inside `region`: non-maximum suppression along the gradient,
 * then hysteresis between an adaptive high threshold and half of it.
 */
export function canny({ gx, gy, mag }, w, h, region, { highQuantile = 0.85, minHigh = 1.2 } = {}) {
  const high = Math.max(minHigh, quantile(mag, region, highQuantile));
  const low = high * 0.5;
  const n = w * h;
  const state = new Uint8Array(n); // 0 none, 1 weak, 2 strong
  const stack = [];

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const m = mag[i];
      if (!region[i] || m < low) continue;
      const ax = Math.abs(gx[i]);
      const ay = Math.abs(gy[i]);
      let a;
      let b;
      if (ay <= TAN_22_5 * ax) {
        a = mag[i - 1];
        b = mag[i + 1];
      } else if (ax <= TAN_22_5 * ay) {
        a = mag[i - w];
        b = mag[i + w];
      } else if (gx[i] * gy[i] > 0) {
        a = mag[i - w - 1];
        b = mag[i + w + 1];
      } else {
        a = mag[i - w + 1];
        b = mag[i + w - 1];
      }
      if (m < a || m < b || (m === a && m === b)) continue;
      if (m >= high) {
        state[i] = 2;
        stack.push(i);
      } else {
        state[i] = 1;
      }
    }
  }

  const edges = new Uint8Array(n);
  const neighbours = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1];
  let count = 0;
  while (stack.length) {
    const i = stack.pop();
    if (edges[i]) continue;
    edges[i] = 1;
    count++;
    for (let k = 0; k < 8; k++) {
      const j = i + neighbours[k];
      if (j >= 0 && j < n && state[j] && !edges[j]) stack.push(j);
    }
  }
  return { edges, count };
}

/** Approximate Euclidean distance (px) to the nearest edge pixel (two-pass chamfer). */
export function distanceTransform(edges, w, h) {
  const INF = 1e9;
  const D = Math.SQRT2;
  const dist = new Float32Array(w * h);
  for (let i = 0; i < dist.length; i++) dist[i] = edges[i] ? 0 : INF;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let d = dist[i];
      if (x > 0) d = Math.min(d, dist[i - 1] + 1);
      if (y > 0) {
        d = Math.min(d, dist[i - w] + 1);
        if (x > 0) d = Math.min(d, dist[i - w - 1] + D);
        if (x < w - 1) d = Math.min(d, dist[i - w + 1] + D);
      }
      dist[i] = d;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let d = dist[i];
      if (x < w - 1) d = Math.min(d, dist[i + 1] + 1);
      if (y < h - 1) {
        d = Math.min(d, dist[i + w] + 1);
        if (x < w - 1) d = Math.min(d, dist[i + w + 1] + D);
        if (x > 0) d = Math.min(d, dist[i + w - 1] + D);
      }
      dist[i] = d;
    }
  }
  return dist;
}

// --- Similarity measures --------------------------------------------------------

/** Mean closeness score of `edges` to the other image's edges, and its chance level. */
function chamferScore(edges, otherDist, region, tolerance) {
  let hit = 0;
  let edgeCount = 0;
  let chance = 0;
  let regionCount = 0;
  for (let i = 0; i < edges.length; i++) {
    if (!region[i]) continue;
    const d = otherDist[i] / tolerance;
    const s = d >= 1 ? 0 : 1 - d * d; // flat near 0: small misalignment barely costs
    chance += s;
    regionCount++;
    if (edges[i]) {
      hit += s;
      edgeCount++;
    }
  }
  if (!edgeCount || !regionCount) return 0;
  const raw = hit / edgeCount;
  const base = chance / regionCount; // what randomly placed edges would score
  return base >= 1 ? 0 : clamp01((raw - base) / (1 - base));
}

/**
 * Gradient orientation coherence: magnitude-weighted mean of cos(2Δθ) over
 * pixels where both images have structure. 1 = same directions, ~0 = unrelated.
 * Doubling the angle ignores polarity (dark-on-light vs light-on-dark).
 */
function orientationCoherence(a, b, region, regionCount, minMag) {
  let num = 0;
  let den = 0;
  let used = 0;
  for (let i = 0; i < region.length; i++) {
    if (!region[i] || a.mag[i] < minMag || b.mag[i] < minMag) continue;
    used++;
    const dot = a.gx[i] * b.gx[i] + a.gy[i] * b.gy[i];
    const cross = a.gx[i] * b.gy[i] - a.gy[i] * b.gx[i];
    const norm = a.mag[i] * b.mag[i];
    num += (dot * dot - cross * cross) / norm; // = |a||b| cos 2Δθ
    den += norm;
  }
  if (den <= 0) return 0;
  // A handful of textured pixels is not evidence: scale down until 5% of the area agrees.
  const confidence = Math.min(1, used / (0.05 * regionCount));
  return clamp01(num / den) * confidence;
}

/** Zero-mean normalised cross-correlation inside region (≤ 0 clamped to 0). */
function ncc(a, b, region) {
  let n = 0;
  let sa = 0;
  let sb = 0;
  for (let i = 0; i < region.length; i++) {
    if (!region[i]) continue;
    sa += a[i];
    sb += b[i];
    n++;
  }
  if (n < 2) return 0;
  const ma = sa / n;
  const mb = sb / n;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < region.length; i++) {
    if (!region[i]) continue;
    const da = a[i] - ma;
    const db = b[i] - mb;
    ab += da * db;
    aa += da * da;
    bb += db * db;
  }
  return aa > 0 && bb > 0 ? clamp01(ab / Math.sqrt(aa * bb)) : 0;
}

// --- Frame analysis -----------------------------------------------------------------

/**
 * @param {object} p
 * @param {Uint8ClampedArray} p.cam RGBA of the camera view (as seen on screen)
 * @param {Uint8ClampedArray} p.ref RGBA of the reference drawn with its on-screen
 *   transform; alpha marks where it is shown (and inside the photo frame)
 * @param {number} p.width
 * @param {number} p.height
 * @param {Float32Array|null} [p.prevCamGray] denoised camera of the previous call (motion)
 */
export function analyzeFrame({ cam, ref, width: w, height: h, prevCamGray = null }) {
  const n = w * h;
  const camRaw = toGray(cam, n);

  // Where the reference is visible.
  const mask = new Uint8Array(n);
  let coverage = 0;
  let refSum = 0;
  const refRaw = toGray(ref, n);
  for (let i = 0; i < n; i++) {
    if (ref[i * 4 + 3] >= 128) {
      mask[i] = 1;
      coverage++;
      refSum += refRaw[i];
    }
  }

  // Noise → adaptive denoising (one Gaussian pass, more for noisy/low light
  // frames). The reference gets the same smoothing so edges match in scale.
  const noise = estimateNoise(camRaw, w, h);
  const passes = 1 + (noise > 4 ? 1 : 0) + (noise > 9 ? 1 : 0);
  const smooth = (src) => {
    let out = src;
    for (let k = 0; k < passes; k++) out = gaussianBlur(out, w, h);
    return out;
  };
  const camSmooth = smooth(camRaw);

  // Camera motion between analysed frames, as an estimated shift in px
  // (brightness change ÷ gradient strength), so it means the same on a plain
  // wall and on a busy scene.
  let motion = 0;
  if (prevCamGray && prevCamGray.length === n) {
    let diff = 0;
    let grad = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        diff += Math.abs(camSmooth[i] - prevCamGray[i]);
        const gx = (camSmooth[i + 1] - camSmooth[i - 1]) / 2;
        const gy = (camSmooth[i + w] - camSmooth[i - w]) / 2;
        grad += Math.sqrt(gx * gx + gy * gy);
      }
    }
    const inner = (w - 2) * (h - 2);
    motion = diff / inner / Math.max(2, grad / inner);
  }

  // Exposure inside the reference area.
  let brightness = 0;
  let clipped = 0;
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    brightness += camRaw[i];
    if (camRaw[i] < 8 || camRaw[i] > 247) clipped++;
  }
  const base = {
    coverage: coverage / n,
    brightness: coverage ? brightness / coverage : 0,
    clipped: coverage ? clipped / coverage : 0,
    noise,
    motion,
    camGray: camSmooth,
  };

  // Only compare well inside the reference: its outline is not a real edge.
  const valid = erodeMask(mask, w, h, 4);
  if (coverage / n < 0.02 || valid.count < n * 0.01) {
    return { ...base, score: 0, edge: 0, orientation: 0, correlation: 0, refEdges: 0 };
  }

  const refMean = refSum / coverage;
  const refFilled = new Float32Array(n);
  for (let i = 0; i < n; i++) refFilled[i] = mask[i] ? refRaw[i] : refMean;
  const refSmooth = smooth(refFilled);

  // Lighting invariance. eps grows with noise so grain isn't amplified into texture.
  const eps = Math.max(8, 2 * noise);
  const camNorm = localNormalize(camSmooth, w, h, 6, eps);
  const refNorm = localNormalize(refSmooth, w, h, 6, eps);

  // Edges.
  const camGrad = sobel(camNorm, w, h);
  const refGrad = sobel(refNorm, w, h);
  const camEdges = canny(camGrad, w, h, valid.mask);
  const refEdges = canny(refGrad, w, h, valid.mask);

  const tolerance = Math.max(4, Math.round(Math.min(w, h) * 0.045));
  let edge = 0;
  if (camEdges.count && refEdges.count) {
    const recall = chamferScore(refEdges.edges, distanceTransform(camEdges.edges, w, h), valid.mask, tolerance);
    const precision = chamferScore(camEdges.edges, distanceTransform(refEdges.edges, w, h), valid.mask, tolerance);
    edge = recall + precision > 0 ? (2 * recall * precision) / (recall + precision) : 0;
  }

  const orientation = orientationCoherence(camGrad, refGrad, valid.mask, valid.count, 1);
  // Extra smoothing makes the correlation tolerant to a few px of misalignment.
  const correlation = ncc(
    gaussianBlur(gaussianBlur(camNorm, w, h), w, h),
    gaussianBlur(gaussianBlur(refNorm, w, h), w, h),
    valid.mask,
  );

  // A reference with little texture has few reliable edges: lean on correlation.
  const refEdgeDensity = refEdges.count / valid.count;
  const wEdge = refEdgeDensity < 0.01 ? 0.15 : 0.45;
  const wOrient = 0.25;
  const wCorr = 1 - wEdge - wOrient;
  const score = clamp01(wEdge * edge + wOrient * orientation + wCorr * correlation);

  return { ...base, score, edge, orientation, correlation, refEdges: refEdgeDensity };
}

// --- Capture decision -------------------------------------------------------------

// Calibrated on synthetic scenes (tests/vision.test.mjs): a true match under
// changed light/noise scores 0.84–0.99, 2 px off 0.69–0.85, 6 px off ≤ 0.58,
// a different scene ≤ 0.05.
export const AUTO_SENSITIVITY = Object.freeze({ loose: 0.55, normal: 0.68, strict: 0.8 });

const LIMITS = {
  minCoverage: 0.04,
  minBrightness: 35,
  maxBrightness: 225,
  maxClipped: 0.4,
  maxMotion: 1.2, // px of the analysis image between two analyses
};

/** Why a frame may not be captured yet ('ok' when it may). */
export function captureBlocker(result, score, threshold) {
  if (result.coverage < LIMITS.minCoverage) return 'small';
  if (result.brightness < LIMITS.minBrightness) return 'dark';
  if (result.brightness > LIMITS.maxBrightness || result.clipped > LIMITS.maxClipped) return 'bright';
  if (result.motion > LIMITS.maxMotion) return 'moving';
  if (score < threshold) return 'low';
  return 'ok';
}

/**
 * Turns per-frame results into a capture decision: the (smoothed) match has
 * to stay above the threshold, with a steady and well exposed camera, for
 * `holdMs` before it fires.
 */
export function createAutoTrigger({ threshold = AUTO_SENSITIVITY.normal, holdMs = 700, smoothing = 0.45 } = {}) {
  let smoothed = null;
  let since = null;
  return {
    setThreshold(value) {
      threshold = value;
    },
    reset() {
      smoothed = null;
      since = null;
    },
    /** @returns {{ score: number, reason: string, progress: number, fire: boolean }} */
    update(result, now) {
      smoothed = smoothed === null ? result.score : smoothed + smoothing * (result.score - smoothed);
      const reason = captureBlocker(result, smoothed, threshold);
      if (reason !== 'ok') {
        since = null;
        return { score: smoothed, reason, progress: 0, fire: false };
      }
      since ??= now;
      const progress = Math.min(1, (now - since) / holdMs);
      return { score: smoothed, reason, progress, fire: progress >= 1 };
    },
  };
}
