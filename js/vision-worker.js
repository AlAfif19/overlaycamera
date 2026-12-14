// Runs the auto-capture analysis off the main thread so gestures stay smooth.

import { analyzeFrame } from './vision.js';

let previous = null; // denoised previous camera frame, for motion

self.addEventListener('message', (event) => {
  const { id, type, cam, ref, width, height } = event.data;
  if (type === 'reset') {
    previous = null;
    return;
  }
  const { camGray, ...result } = analyzeFrame({ cam, ref, width, height, prevCamGray: previous });
  previous = camGray;
  self.postMessage({ id, result });
});
