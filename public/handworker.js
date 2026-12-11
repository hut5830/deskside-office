// Hand detection off the main thread, so the 3D hub keeps drawing smoothly while the camera is on.
// A classic worker: MediaPipe's CommonJS bundle only needs an `exports` object, and loads its wasm with importScripts.
/* global importScripts, OffscreenCanvas */
self.exports = {};
importScripts('/vendor/mediapipe/vision_bundle.cjs');
const { FilesetResolver, HandLandmarker } = self.exports;
let landmarker = null;

async function init() {
  const fileset = await FilesetResolver.forVisionTasks('/vendor/mediapipe/wasm');
  // lower confidences keep following a hand held far from the camera (the main thread smooths and votes over frames instead)
  const opts = (delegate) => ({ baseOptions: { modelAssetPath: '/vendor/hand_landmarker.task', delegate }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.35, minTrackingConfidence: 0.35 });
  try { landmarker = await HandLandmarker.createFromOptions(fileset, opts('GPU')); } catch { landmarker = await HandLandmarker.createFromOptions(fileset, opts('CPU')); }
  self.postMessage({ type: 'ready' });
}

// how bright the picture is (0–255), now and then: a dark room is the usual reason tracking gets shaky
let tiny = null, frames = 0, light = -1;
function brightness(bitmap) {
  try {
    tiny = tiny || new OffscreenCanvas(16, 9);
    const g = tiny.getContext('2d', { willReadFrequently: true });
    g.drawImage(bitmap, 0, 0, 16, 9);
    const d = g.getImageData(0, 0, 16, 9).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    return Math.round(sum / (d.length / 4));
  } catch { return -1; }
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') init().catch((err) => self.postMessage({ type: 'error', message: String((err && err.message) || err) }));
  else if (m.type === 'frame') {
    // each hand: its landmarks on the picture, the same in metres around the hand (3D: angles that do not change as it turns) and left/right
    let hands = [];
    try {
      if (landmarker) {
        const r = landmarker.detectForVideo(m.bitmap, m.ts);
        hands = (r.landmarks || []).map((lm, i) => ({ lm, world: (r.worldLandmarks || [])[i] || null, side: (((r.handedness || r.handednesses || [])[i] || [])[0] || {}).categoryName || '' }));
      }
    } catch { /* a bad frame: skip it */ }
    if (frames++ % 15 === 0) light = brightness(m.bitmap);
    m.bitmap.close();
    self.postMessage({ type: 'hands', hands, light });
  } else if (m.type === 'close') { try { landmarker && landmarker.close(); } catch { /* gone */ } self.close(); }
};
