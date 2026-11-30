// ══════════════════════════════════════════════════════════
//  KIROWEEN STUDY COMPANION — detection.js
//  Camera, MediaPipe face/pose/hand tracking, calibration,
//  drowsy/asleep state machine.
//  ES module; imported by backend.js.
// ══════════════════════════════════════════════════════════

'use strict';

import { isBreakActive } from './timers.js';

// ── MediaPipe CDN (pinned exact version) ─────────────────
const MP_VERSION = '0.10.14';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL_BASE = 'https://storage.googleapis.com/mediapipe-models';

// ── Tunable config (all thresholds live here) ────────────
export const CONFIG = {
  // FPS target
  detectionFPS: 12,

  // ── Calibration ──────────────────────────────────────
  calibrationSeconds: 10,

  // ── Brightness re-calibration ────────────────────────
  brightnessShiftThreshold: 40,   // pixel value shift to trigger re-cal

  // ── DROWSY thresholds ─────────────────────────────────
  drowsyWindowSeconds:          60,   // rolling window
  drowsyEyeClosedFraction:      0.25, // fraction of window eyes must be closed
  drowsySlowBlinkMin:           0.5,  // seconds (min long blink)
  drowsySlowBlinkMax:           2.0,  // seconds (max long blink)
  drowsySlowBlinkCountIn30s:    3,    // how many slow blinks → drowsy
  drowsyNodCountIn60s:          3,    // how many nods → drowsy
  drowsyNodDipDeg:              12,   // degrees below baseline = "nod"
  drowsyRearmSeconds:           60,   // normal blink pattern before re-arm

  // ── ASLEEP thresholds ─────────────────────────────────
  asleepEyesClosedSeconds:      9,    // continuous closure → asleep
  asleepSlumpDeg:               35,   // head roll/pitch past baseline → slump
  asleepSlumpMotionSeconds:     10,   // seconds of slump + no motion → asleep
  asleepNoFaceHandSeconds:      20,   // seconds head+hand gone + motionless → asleep

  // ── Awake-again criteria ──────────────────────────────
  awakeAgainSeconds:            3,    // eyes open + upright + movement duration

  // ── USER AWAY ─────────────────────────────────────────
  awayDropoutIgnoreSeconds:     8,    // brief absence before "user away" kicks in
  awayReturnSettleSeconds:      5,    // settling period after return

  // ── Eye openness ──────────────────────────────────────
  eyeOpenBlendshapeThreshold:   0.5,  // blendshape > this → "open"
  eyeClosedBlendshapeThreshold: 0.7,  // blendshape > this → "closed"

  // ── WRITING/WORKING exception ─────────────────────────
  workingHandMovementThreshold: 0.015, // normalised landmark movement
};

// ── State machine states (internal) ──────────────────────
const S = {
  CALIBRATING: 'CALIBRATING',
  RUNNING:     'RUNNING',
  AWAY:        'AWAY',
  ASLEEP_SENT: 'ASLEEP_SENT',
  STOPPED:     'STOPPED',
};

// ── Detection module state ────────────────────────────────
let _state = S.STOPPED;
let _debugMode = false;
let _onStateChange = null;   // callback: fn(state)
let _onCalibrationStart = null;
let _onCalibrationDone  = null;

let _faceLandmarker = null;
let _poseLandmarker = null;
let _handLandmarker = null;

let _stream = null;
let _videoEl = null;
let _animFrameId = null;
let _lastFrameTime = 0;
const _frameInterval = 1000 / CONFIG.detectionFPS;

// ── Debug overlay references ──────────────────────────────
let _debugOverlay = null;
let _debugVideoEl = null;

// ── Calibration baseline ──────────────────────────────────
let _baseline = null;
/*
  _baseline = {
    brightness: number,
    eyeOpenness: number,       // average blendshape value when eye "open"
    blinkRatePerMin: number,
    headPitch: number,         // degrees (rotation matrix derived)
    headYaw: number,
    headRoll: number,
    shoulderY: number,         // normalised Y of mid-shoulder
    shoulderSpan: number,      // distance between shoulders
  }
*/

// ── Rolling data buffers ──────────────────────────────────
const ROLLING_SECONDS = 65;
let _frameData = [];   // [{ts, eyesClosed, pitch, yaw, roll, handMov, hasFace, hasBody, hasHand, brightness}]

// ── Blink tracking ────────────────────────────────────────
let _blinkStart = null;       // timestamp when eyes closed
let _longBlinks = [];         // timestamps of slow blinks completed
let _blinkOpenStart = null;   // when eyes last opened (for open duration)

// ── Nod tracking ─────────────────────────────────────────
let _nodDipped = false;
let _nodTimes = [];

// ── DROWSY arm/disarm ─────────────────────────────────────
let _drowsyArmed = true;
let _drowsyNormalSince = null;   // timestamp of continuous normal blink start

// ── ASLEEP tracking ──────────────────────────────────────
let _eyesClosedSince = null;     // continuous eyes-closed start
let _slumpSince = null;
let _noFaceHandSince = null;

// ── AWAKE AGAIN tracking ──────────────────────────────────
let _awakeAgainSince = null;

// ── USER AWAY tracking ────────────────────────────────────
let _firstDropoutAt = null;
let _returnedAt = null;

// ── Break tracking (from timers.js) ──────────────────────
// Checked via isBreakActive() every frame

// ═══════════════════════════════════════════════════════════
//  MEDIAPIPE LOADER
// ═══════════════════════════════════════════════════════════

async function loadMediaPipe() {
  const { FaceLandmarker, PoseLandmarker, HandLandmarker, FilesetResolver } =
    await import(`${MP_BASE}/vision_bundle.mjs`);

  const vision = await FilesetResolver.forVisionTasks(
    `${MP_BASE}/wasm`
  );

  _faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: `${MODEL_BASE}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
      delegate: 'CPU',   // GPU delegate is unreliable across browsers; CPU is universal
    },
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,   // correct spelling: Matrixes not Matrices
    runningMode: 'VIDEO',
    numFaces: 1,
  });

  _poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: `${MODEL_BASE}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
      delegate: 'CPU',
    },
    runningMode: 'VIDEO',
    numPoses: 1,
  });

  _handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: `${MODEL_BASE}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
      delegate: 'CPU',
    },
    runningMode: 'VIDEO',
    numHands: 2,
  });

  console.log('[Detection] MediaPipe models loaded');
}

// ═══════════════════════════════════════════════════════════
//  CAMERA
// ═══════════════════════════════════════════════════════════

async function requestCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
    audio: false,
  });

  const video = document.createElement('video');
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  video.style.display = 'none';
  document.body.appendChild(video);
  await video.play();

  _stream = stream;
  _videoEl = video;
  return video;
}

function stopCamera() {
  if (_stream) {
    _stream.getTracks().forEach(t => t.stop());
    _stream = null;
  }
  if (_videoEl) {
    _videoEl.pause();
    _videoEl.srcObject = null;
    _videoEl.remove();
    _videoEl = null;
  }
}

// ═══════════════════════════════════════════════════════════
//  FRAME BRIGHTNESS
// ═══════════════════════════════════════════════════════════

let _brightnessCanvas = null;
let _brightnessCtx = null;

function measureBrightness(video) {
  if (!_brightnessCanvas) {
    _brightnessCanvas = document.createElement('canvas');
    _brightnessCanvas.width  = 80;
    _brightnessCanvas.height = 60;
    _brightnessCtx = _brightnessCanvas.getContext('2d', { willReadFrequently: true });
  }
  _brightnessCtx.drawImage(video, 0, 0, 80, 60);
  const data = _brightnessCtx.getImageData(0, 0, 80, 60).data;
  let sum = 0;
  const pixels = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    sum += (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
  }
  return sum / pixels;
}

// ═══════════════════════════════════════════════════════════
//  HEAD ROTATION FROM TRANSFORMATION MATRIX
// ═══════════════════════════════════════════════════════════

function matrixToEuler(mat) {
  // MediaPipe returns a row-major 4×4 matrix as a flat 16-element Float32Array.
  // Layout (row-major): [r00 r01 r02 tx | r10 r11 r12 ty | r20 r21 r22 tz | 0 0 0 1]
  // indices:              0   1   2   3    4   5   6   7    8   9  10  11   12 ...
  const m = mat.data || mat;
  const pitch = Math.atan2(-m[6],  m[10]) * (180 / Math.PI);  // atan2(-r12, r22)
  const yaw   = Math.asin( Math.max(-1, Math.min(1, m[2]))) * (180 / Math.PI); // asin(r02)
  const roll  = Math.atan2(-m[1],  m[0])  * (180 / Math.PI);  // atan2(-r01, r00)
  return { pitch, yaw, roll };
}

// ═══════════════════════════════════════════════════════════
//  CALIBRATION
// ═══════════════════════════════════════════════════════════

export async function calibrate(progressCallback) {
  // Collect samples over calibrationSeconds
  const duration = CONFIG.calibrationSeconds * 1000;
  const start = Date.now();
  const samples = {
    brightness: [],
    eyeOpenness: [],
    headPitch: [], headYaw: [], headRoll: [],
    shoulderY: [], shoulderSpan: [],
    blinkTimes: [],
  };

  let eyesWereClosed = false;
  let eyeCloseStart = 0;

  const interval = setInterval(async () => {
    if (!_videoEl || _videoEl.readyState < 2) return;
    const ts = performance.now();
    const faceResult = _faceLandmarker.detectForVideo(_videoEl, ts);
    const poseResult = _poseLandmarker.detectForVideo(_videoEl, ts);

    // Brightness
    samples.brightness.push(measureBrightness(_videoEl));

    // Face
    if (faceResult.faceBlendshapes?.[0] && faceResult.facialTransformationMatrixes?.[0]) {
      const bs = faceResult.faceBlendshapes[0].categories;
      const eyeL = bs.find(b => b.categoryName === 'eyeBlinkLeft')?.score  ?? 0;
      const eyeR = bs.find(b => b.categoryName === 'eyeBlinkRight')?.score ?? 0;
      const eyeBlend = (eyeL + eyeR) / 2;
      samples.eyeOpenness.push(eyeBlend);

      // Count blinks during calibration for blink-rate baseline
      const eyesClosed = eyeBlend > CONFIG.eyeClosedBlendshapeThreshold;
      if (eyesClosed && !eyesWereClosed) {
        eyesWereClosed = true;
        eyeCloseStart = Date.now();
      } else if (!eyesClosed && eyesWereClosed) {
        eyesWereClosed = false;
        const dur = Date.now() - eyeCloseStart;
        if (dur < 400) samples.blinkTimes.push(Date.now()); // normal blink
      }

      const euler = matrixToEuler(faceResult.facialTransformationMatrixes[0]);
      samples.headPitch.push(euler.pitch);
      samples.headYaw.push(euler.yaw);
      samples.headRoll.push(euler.roll);
    }

    // Pose
    if (poseResult.landmarks?.[0]) {
      const lms = poseResult.landmarks[0];
      const leftShoulder  = lms[11];
      const rightShoulder = lms[12];
      if (leftShoulder && rightShoulder) {
        samples.shoulderY.push((leftShoulder.y + rightShoulder.y) / 2);
        samples.shoulderSpan.push(Math.abs(leftShoulder.x - rightShoulder.x));
      }
    }

    const elapsed = Date.now() - start;
    const progress = Math.min(1, elapsed / duration);
    progressCallback && progressCallback(progress);
  }, 1000 / CONFIG.detectionFPS);

  await new Promise(r => setTimeout(r, duration));
  clearInterval(interval);

  const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;

  _baseline = {
    brightness:     avg(samples.brightness),
    eyeOpenness:    avg(samples.eyeOpenness),
    blinkRatePerMin: (samples.blinkTimes.length / CONFIG.calibrationSeconds) * 60,
    headPitch:      avg(samples.headPitch),
    headYaw:        avg(samples.headYaw),
    headRoll:       avg(samples.headRoll),
    shoulderY:      avg(samples.shoulderY),
    shoulderSpan:   avg(samples.shoulderSpan),
  };

  console.log('[Detection] Calibration complete:', {
    brightness:     _baseline.brightness.toFixed(1),
    eyeOpenness:    _baseline.eyeOpenness.toFixed(3),
    blinkRate:      _baseline.blinkRatePerMin.toFixed(1) + '/min',
    headPitch:      _baseline.headPitch.toFixed(1) + '°',
    headYaw:        _baseline.headYaw.toFixed(1) + '°',
    headRoll:       _baseline.headRoll.toFixed(1) + '°',
  });

  progressCallback && progressCallback(1);
}

// Silent background re-calibration (brightness only)
function tryRecalibrateBrightness() {
  if (!_videoEl || _videoEl.readyState < 2 || !_baseline) return;
  const current = measureBrightness(_videoEl);
  if (Math.abs(current - _baseline.brightness) > CONFIG.brightnessShiftThreshold) {
    _baseline.brightness = current;
    console.log(`[Detection] Brightness re-calibrated to ${current.toFixed(1)}`);
  }
}

// ═══════════════════════════════════════════════════════════
//  MAIN DETECTION LOOP
// ═══════════════════════════════════════════════════════════

let _prevHandLandmarks = null;

function runFrame(timestamp) {
  if (_state === S.STOPPED) return;
  _animFrameId = requestAnimationFrame(runFrame);

  // Throttle to target FPS
  if (timestamp - _lastFrameTime < _frameInterval) return;
  _lastFrameTime = timestamp;

  if (!_videoEl || _videoEl.readyState < 2) return;

  const ts = performance.now();

  // ── Run models ──────────────────────────────────────────
  let faceResult = null, poseResult = null, handResult = null;
  try {
    faceResult = _faceLandmarker.detectForVideo(_videoEl, ts);
    poseResult = _poseLandmarker.detectForVideo(_videoEl, ts);
    handResult = _handLandmarker.detectForVideo(_videoEl, ts);
  } catch (err) {
    console.warn('[Detection] Model error:', err.message);
    return;
  }

  // ── Extract features ────────────────────────────────────
  const hasFace = !!(faceResult.faceBlendshapes?.[0]);
  const hasBody = !!(poseResult.landmarks?.[0]);
  const hasHand = !!(handResult.landmarks?.length > 0);

  let eyesClosed = false;
  let eyeBlend = 0;
  let pitch = _baseline?.headPitch ?? 0;
  let yaw   = _baseline?.headYaw   ?? 0;
  let roll  = _baseline?.headRoll  ?? 0;

  if (hasFace) {
    const bs = faceResult.faceBlendshapes[0].categories;
    const eyeL = bs.find(b => b.categoryName === 'eyeBlinkLeft')?.score  ?? 0;
    const eyeR = bs.find(b => b.categoryName === 'eyeBlinkRight')?.score ?? 0;
    eyeBlend = (eyeL + eyeR) / 2;
    eyesClosed = eyeBlend > CONFIG.eyeClosedBlendshapeThreshold;

    if (faceResult.facialTransformationMatrixes?.[0]) {
      const euler = matrixToEuler(faceResult.facialTransformationMatrixes[0]);
      pitch = euler.pitch;
      yaw   = euler.yaw;
      roll  = euler.roll;
    }
  }

  // Hand movement (between consecutive frames)
  let handMovement = 0;
  if (hasHand && _prevHandLandmarks) {
    const cur  = handResult.landmarks[0];
    const prev = _prevHandLandmarks;
    if (cur.length === prev.length) {
      let totalDist = 0;
      for (let i = 0; i < cur.length; i++) {
        const dx = cur[i].x - prev[i].x;
        const dy = cur[i].y - prev[i].y;
        totalDist += Math.sqrt(dx*dx + dy*dy);
      }
      handMovement = totalDist / cur.length;
    }
  }
  if (hasHand) _prevHandLandmarks = handResult.landmarks[0];
  else _prevHandLandmarks = null;

  // Brightness check (periodic)
  const brightness = measureBrightness(_videoEl);
  tryRecalibrateBrightness();

  // Push to rolling buffer
  const now = Date.now();
  _frameData.push({
    ts: now,
    eyesClosed,
    eyeBlend,
    pitch, yaw, roll,
    handMovement,
    hasFace,
    hasBody,
    hasHand,
    brightness,
  });

  // Trim buffer to rolling window
  const cutoff = now - ROLLING_SECONDS * 1000;
  while (_frameData.length > 0 && _frameData[0].ts < cutoff) _frameData.shift();

  // Update debug overlay
  if (_debugMode) updateDebugOverlay({ eyeBlend, pitch, yaw, roll, hasFace, hasBody, hasHand, handMovement });

  // ── State machine ────────────────────────────────────────
  if (_state === S.CALIBRATING || _state === S.STOPPED) return;

  // BREAK EXCEPTION — suppress all evaluation
  if (isBreakActive()) {
    logOnce('break', '[Detection] Break active — evaluation suppressed');
    return;
  } else {
    clearOnce('break');
  }

  // USER AWAY EXCEPTION
  if (!hasFace && !hasBody) {
    if (!_firstDropoutAt) {
      _firstDropoutAt = now;
    }
    const absenceDuration = now - _firstDropoutAt;
    if (absenceDuration > CONFIG.awayDropoutIgnoreSeconds * 1000) {
      if (_state !== S.AWAY) {
        _state = S.AWAY;
        console.log('[Detection] Exception: USER AWAY — no face or body detected');
      }
    }
    return;
  }

  // User is back
  if (_state === S.AWAY) {
    _firstDropoutAt = null;
    _returnedAt = _returnedAt || now;
    const settleElapsed = now - _returnedAt;
    if (settleElapsed < CONFIG.awayReturnSettleSeconds * 1000) {
      logOnce('settling', `[Detection] User returned — settling (${((CONFIG.awayReturnSettleSeconds * 1000 - settleElapsed)/1000).toFixed(1)}s left)`);
      return;
    }
    console.log('[Detection] User returned and settled — resuming evaluation');
    _returnedAt = null;
    _state = S.RUNNING;
  } else {
    _firstDropoutAt = null;
    _returnedAt = null;
    clearOnce('settling');
  }

  // Brief face dropout (< awayDropoutIgnoreSeconds) — just reset the counter
  if (!hasFace) {
    if (_firstDropoutAt && (now - _firstDropoutAt) < CONFIG.awayDropoutIgnoreSeconds * 1000) {
      return; // silent, don't evaluate this frame
    }
  }

  // WRITING/WORKING EXCEPTION
  const pitchDelta = _baseline ? pitch - _baseline.headPitch : 0;
  const headTiltedDown = pitchDelta > 10; // pitched forward/down
  const handActive = hasHand && handMovement > CONFIG.workingHandMovementThreshold;
  if (headTiltedDown && (handActive || hasHand)) {
    logOnce('working', '[Detection] Exception: WORKING — head down with hands visible/moving');
    return;
  } else {
    clearOnce('working');
  }

  // ── After ASLEEP fired, wait for user to be clearly awake again ──────
  if (_state === S.ASLEEP_SENT) {
    const eyesOpen = !eyesClosed;
    const headUpright = _baseline
      ? Math.abs(pitch - _baseline.headPitch) < 15 && Math.abs(roll - _baseline.headRoll) < 15
      : true;
    const moving = handMovement > 0.005 || hasBody;

    if (eyesOpen && headUpright && moving) {
      if (!_awakeAgainSince) _awakeAgainSince = now;
      if (now - _awakeAgainSince >= CONFIG.awakeAgainSeconds * 1000) {
        console.log('[Detection] User is clearly awake again — re-arming detectors');
        _state = S.RUNNING;
        _drowsyArmed = true;
        _awakeAgainSince = null;
        resetDrowsyTrackers();
        resetAsleepTrackers();
      }
    } else {
      _awakeAgainSince = null;
    }
    return;
  }

  // ── Track blink timing ───────────────────────────────────
  if (eyesClosed) {
    if (!_blinkStart) _blinkStart = now;
    _blinkOpenStart = null;
  } else {
    if (_blinkStart) {
      const dur = (now - _blinkStart) / 1000;
      if (dur >= CONFIG.drowsySlowBlinkMin && dur <= CONFIG.drowsySlowBlinkMax) {
        _longBlinks.push(now);
        console.log(`[Detection] Slow blink detected: ${dur.toFixed(2)}s`);
      }
      _blinkStart = null;
    }
    if (!_blinkOpenStart) _blinkOpenStart = now;
  }
  // Trim old long blinks
  _longBlinks = _longBlinks.filter(t => now - t < 30000);

  // ── Track nods ───────────────────────────────────────────
  const basePitch = _baseline?.headPitch ?? 0;
  if (!_nodDipped && pitch - basePitch > CONFIG.drowsyNodDipDeg) {
    _nodDipped = true;
  } else if (_nodDipped && pitch - basePitch < CONFIG.drowsyNodDipDeg / 2) {
    _nodDipped = false;
    _nodTimes.push(now);
    console.log('[Detection] Nod detected');
  }
  _nodTimes = _nodTimes.filter(t => now - t < CONFIG.drowsyWindowSeconds * 1000);

  // ── DROWSY detection ─────────────────────────────────────
  if (_drowsyArmed) {
    const windowMs = CONFIG.drowsyWindowSeconds * 1000;
    const recentFrames = _frameData.filter(f => now - f.ts < windowMs);
    const closedCount  = recentFrames.filter(f => f.eyesClosed).length;
    const closedFrac   = recentFrames.length > 0 ? closedCount / recentFrames.length : 0;

    const longBlinksIn30s = _longBlinks.filter(t => now - t < 30000).length;
    const nodsIn60s = _nodTimes.length;

    const drowsyByEyes   = closedFrac >= CONFIG.drowsyEyeClosedFraction;
    const drowsyByBlinks = longBlinksIn30s >= CONFIG.drowsySlowBlinkCountIn30s;
    const drowsyByNods   = nodsIn60s >= CONFIG.drowsyNodCountIn60s;

    if (drowsyByEyes || drowsyByBlinks || drowsyByNods) {
      const reason = drowsyByEyes   ? `eyes closed ${(closedFrac*100).toFixed(0)}% of window`
                   : drowsyByBlinks ? `${longBlinksIn30s} slow blinks in 30s`
                   :                  `${nodsIn60s} nods in 60s`;
      console.log(`[Detection] DROWSY triggered — reason: ${reason}`);
      _drowsyArmed = false;
      _drowsyNormalSince = null;
      fireState('DROWSY');
    }
  }

  // Re-arm countdown runs independently of whether DROWSY is currently armed.
  // Eyes must stay open continuously for drowsyRearmSeconds before DROWSY re-arms.
  if (!_drowsyArmed) {
    if (!eyesClosed) {
      if (!_drowsyNormalSince) _drowsyNormalSince = now;
      if (now - _drowsyNormalSince >= CONFIG.drowsyRearmSeconds * 1000) {
        _drowsyArmed = true;
        _drowsyNormalSince = null;
        console.log('[Detection] DROWSY re-armed after normal blink pattern');
      }
    } else {
      _drowsyNormalSince = null;
    }
  }

  // ── ASLEEP detection ─────────────────────────────────────
  // Case 1: eyes continuously closed for asleepEyesClosedSeconds
  if (hasFace && eyesClosed) {
    if (!_eyesClosedSince) _eyesClosedSince = now;
    const closedDur = (now - _eyesClosedSince) / 1000;
    if (closedDur >= CONFIG.asleepEyesClosedSeconds) {
      console.log(`[Detection] ASLEEP triggered — eyes closed continuously for ${closedDur.toFixed(1)}s`);
      triggerAsleep();
      return;
    }
  } else {
    _eyesClosedSince = null;
  }

  // Case 2: slumped/lying down (head roll or pitch far past baseline) + no movement
  if (_baseline) {
    const pitchOff = Math.abs(pitch - _baseline.headPitch);
    const rollOff  = Math.abs(roll  - _baseline.headRoll);
    const slumped  = pitchOff > CONFIG.asleepSlumpDeg || rollOff > CONFIG.asleepSlumpDeg;

    // Check for body/hand movement in recent 2 seconds
    const recent2s = _frameData.filter(f => now - f.ts < 2000);
    const totalHandMov = recent2s.reduce((s, f) => s + f.handMovement, 0);
    const noMotion = totalHandMov < CONFIG.workingHandMovementThreshold * 5;

    if (slumped && noMotion) {
      if (!_slumpSince) _slumpSince = now;
      const slumpDur = (now - _slumpSince) / 1000;
      if (slumpDur >= CONFIG.asleepSlumpMotionSeconds) {
        console.log(`[Detection] ASLEEP triggered — slumped with no movement for ${slumpDur.toFixed(1)}s`);
        triggerAsleep();
        return;
      }
    } else {
      _slumpSince = null;
    }
  }

  // Case 3: head down, no face/hand detected, body motionless for 20s
  if (!hasFace && !hasHand && hasBody) {
    const recent2s = _frameData.filter(f => now - f.ts < 2000);
    const totalHandMov = recent2s.reduce((s, f) => s + f.handMovement, 0);
    const noMotion = totalHandMov < CONFIG.workingHandMovementThreshold * 2;

    if (noMotion) {
      if (!_noFaceHandSince) _noFaceHandSince = now;
      const dur = (now - _noFaceHandSince) / 1000;
      if (dur >= CONFIG.asleepNoFaceHandSeconds) {
        console.log(`[Detection] ASLEEP triggered — no face/hand with motionless body for ${dur.toFixed(1)}s`);
        triggerAsleep();
        return;
      }
    } else {
      _noFaceHandSince = null;
    }
  } else {
    _noFaceHandSince = null;
  }
}

function triggerAsleep() {
  _state = S.ASLEEP_SENT;
  _awakeAgainSince = null;
  resetDrowsyTrackers();
  resetAsleepTrackers();
  fireState('ASLEEP');
}

function fireState(stateName) {
  if (typeof window.onStateChange === 'function') {
    window.onStateChange(stateName);
  } else {
    console.warn('[Detection] window.onStateChange is not a function');
  }
  if (_onStateChange) _onStateChange(stateName);
}

function resetDrowsyTrackers() {
  _longBlinks = [];
  _nodTimes = [];
  _nodDipped = false;
  _blinkStart = null;
  _blinkOpenStart = null;
  _drowsyNormalSince = null;
}

function resetAsleepTrackers() {
  _eyesClosedSince = null;
  _slumpSince = null;
  _noFaceHandSince = null;
}

// ── Deduplication for repeated log messages ──────────────
const _loggedOnce = {};
function logOnce(key, msg) {
  if (!_loggedOnce[key]) {
    console.log(msg);
    _loggedOnce[key] = true;
  }
}
function clearOnce(key) {
  _loggedOnce[key] = false;
}

// ═══════════════════════════════════════════════════════════
//  DEBUG OVERLAY
// ═══════════════════════════════════════════════════════════

export function createDebugOverlay() {
  if (_debugOverlay) return;

  _debugOverlay = document.createElement('div');
  Object.assign(_debugOverlay.style, {
    position:    'fixed',
    bottom:      '10px',
    left:        '10px',
    zIndex:      '9999',
    background:  'rgba(0,0,0,0.80)',
    color:       '#00ff88',
    fontFamily:  'monospace',
    fontSize:    '11px',
    padding:     '10px',
    borderRadius:'8px',
    maxWidth:    '260px',
    pointerEvents:'none',
    lineHeight:  '1.6',
    border:      '1px solid #00ff8844',
  });

  // Video preview inside debug
  _debugVideoEl = document.createElement('video');
  _debugVideoEl.muted = true;
  _debugVideoEl.playsInline = true;
  Object.assign(_debugVideoEl.style, {
    width:        '200px',
    borderRadius: '6px',
    marginBottom: '6px',
    display:      'block',
  });
  _debugOverlay.appendChild(_debugVideoEl);

  const _infoEl = document.createElement('div');
  _infoEl.id = '__kiro_debug_info';
  _debugOverlay.appendChild(_infoEl);

  document.body.appendChild(_debugOverlay);

  if (_stream) {
    _debugVideoEl.srcObject = _stream;
    _debugVideoEl.play().catch(() => {});
  }
}

export function removeDebugOverlay() {
  if (_debugOverlay) {
    _debugOverlay.remove();
    _debugOverlay = null;
    _debugVideoEl = null;
  }
}

function updateDebugOverlay(data) {
  const el = document.getElementById('__kiro_debug_info');
  if (!el) return;

  const baseP = _baseline ? _baseline.headPitch.toFixed(1) : '—';
  const baseR = _baseline ? _baseline.headRoll.toFixed(1)  : '—';
  const breakStatus = isBreakActive() ? '🟡 BREAK' : '🟢 FOCUS';
  const now = Date.now();
  const awayDur = _firstDropoutAt ? ((now - _firstDropoutAt)/1000).toFixed(0) + 's' : '—';

  el.textContent = [
    `State: ${_state}`,
    `Break: ${breakStatus}`,
    `Eye blend: ${data.eyeBlend.toFixed(3)} (base: ${_baseline?.eyeOpenness?.toFixed(3) ?? '—'})`,
    `Pitch: ${data.pitch.toFixed(1)}° (base: ${baseP}°)`,
    `Roll:  ${data.roll.toFixed(1)}° (base: ${baseR}°)`,
    `Yaw:   ${data.yaw.toFixed(1)}°`,
    `Hand mov: ${data.handMovement.toFixed(4)}`,
    `Face: ${data.hasFace} Body: ${data.hasBody} Hand: ${data.hasHand}`,
    `Drowsy armed: ${_drowsyArmed}`,
    `Away dur: ${awayDur}`,
  ].join('\n');
}

export function setDebug(enabled) {
  _debugMode = !!enabled;
  if (_debugMode) {
    createDebugOverlay();
    if (_stream && _debugVideoEl) {
      _debugVideoEl.srcObject = _stream;
      _debugVideoEl.play().catch(() => {});
    }
  } else {
    removeDebugOverlay();
  }
}

// ═══════════════════════════════════════════════════════════
//  CALIBRATION OVERLAY (full-screen spooky UI)
// ═══════════════════════════════════════════════════════════

let _calibrationOverlay = null;

export function showCalibrationOverlay(onBegin, onDismiss) {
  if (_calibrationOverlay) return;

  _calibrationOverlay = document.createElement('div');
  Object.assign(_calibrationOverlay.style, {
    position:       'fixed',
    inset:          '0',
    zIndex:         '10000',
    background:     'linear-gradient(160deg, #0d0b18 0%, #1a0a2e 50%, #0a0510 100%)',
    display:        'flex',
    flexDirection:  'column',
    alignItems:     'center',
    justifyContent: 'center',
    gap:            '20px',
    color:          '#e8e0f0',
    fontFamily:     "'Segoe UI', system-ui, sans-serif",
  });

  const ghost = document.createElement('div');
  ghost.textContent = '👻';
  Object.assign(ghost.style, {
    fontSize:  '64px',
    animation: 'none',
  });

  const title = document.createElement('div');
  title.textContent = 'Kiroween Study Companion';
  Object.assign(title.style, {
    fontSize:      '1.5rem',
    fontWeight:    '700',
    color:         '#c8b8e8',
    letterSpacing: '0.08em',
  });

  const msg = document.createElement('div');
  msg.textContent = 'Sit normally and look at the screen for 10 seconds so I can learn your face 👀';
  Object.assign(msg.style, {
    fontSize:   '0.95rem',
    color:      '#b8c4cc',
    maxWidth:   '400px',
    textAlign:  'center',
    lineHeight: '1.6',
    padding:    '0 20px',
  });

  const beginBtn = document.createElement('button');
  beginBtn.textContent = '🕯️ Begin Calibration';
  Object.assign(beginBtn.style, {
    background:   'linear-gradient(135deg, #5a28cc, #7c3aed)',
    border:       'none',
    borderRadius: '14px',
    color:        '#fff',
    fontSize:     '1rem',
    fontWeight:   '600',
    padding:      '12px 32px',
    cursor:       'pointer',
    boxShadow:    '0 0 24px #7c3aed66',
    transition:   'transform 0.15s, box-shadow 0.2s',
  });
  beginBtn.addEventListener('mouseover', () => { beginBtn.style.transform = 'scale(1.04)'; });
  beginBtn.addEventListener('mouseout',  () => { beginBtn.style.transform = 'scale(1)'; });

  const countdownEl = document.createElement('div');
  countdownEl.textContent = '';
  Object.assign(countdownEl.style, {
    fontSize:   '2.5rem',
    fontWeight: '700',
    color:      '#7c3aed',
    minHeight:  '3rem',
    textShadow: '0 0 20px #7c3aed88',
  });

  const statusEl = document.createElement('div');
  statusEl.textContent = '';
  Object.assign(statusEl.style, {
    fontSize: '0.82rem',
    color:    '#9a9ab0',
  });

  _calibrationOverlay.appendChild(ghost);
  _calibrationOverlay.appendChild(title);
  _calibrationOverlay.appendChild(msg);
  _calibrationOverlay.appendChild(beginBtn);
  _calibrationOverlay.appendChild(countdownEl);
  _calibrationOverlay.appendChild(statusEl);
  document.body.appendChild(_calibrationOverlay);

  beginBtn.addEventListener('click', async () => {
    beginBtn.disabled = true;
    beginBtn.textContent = 'Starting camera…';
    statusEl.textContent = '';

    try {
      await requestCamera();
    } catch (err) {
      showCameraError(_calibrationOverlay, beginBtn, statusEl, onBegin, onDismiss);
      return;
    }

    beginBtn.style.display = 'none';
    msg.textContent = 'Stay still and look at the screen…';
    statusEl.textContent = 'Measuring your face baseline';

    // Countdown
    let secsLeft = CONFIG.calibrationSeconds;
    countdownEl.textContent = secsLeft + 's';
    const ticker = setInterval(() => {
      secsLeft--;
      countdownEl.textContent = secsLeft > 0 ? secsLeft + 's' : 'Done!';
      if (secsLeft <= 0) clearInterval(ticker);
    }, 1000);

    _state = S.CALIBRATING;
    onBegin && onBegin();

    try {
      await calibrate(progress => {
        const pct = Math.round(progress * 100);
        statusEl.textContent = `Calibrating… ${pct}%`;
      });
    } catch (err) {
      console.error('[Detection] Calibration error:', err);
      statusEl.textContent = 'Calibration error — continuing with defaults';
    }

    clearInterval(ticker);
    countdownEl.textContent = '✓';
    statusEl.textContent = 'All set! Starting background tracking…';

    await new Promise(r => setTimeout(r, 600));
    removeCalibrationOverlay();
    onDismiss && onDismiss();
  });
}

function showCameraError(overlay, beginBtn, statusEl, onBegin, onDismiss) {
  beginBtn.style.display = 'none';
  statusEl.textContent = '';

  const errMsg = document.createElement('div');
  errMsg.textContent = "👻 Couldn't reach the camera. Camera access is needed for drowsiness detection, but everything else still works!";
  Object.assign(errMsg.style, {
    color:     '#f09898',
    fontSize:  '0.88rem',
    maxWidth:  '380px',
    textAlign: 'center',
    padding:   '0 20px',
    lineHeight:'1.5',
  });

  const retryBtn = document.createElement('button');
  retryBtn.textContent = '🔄 Try again';
  Object.assign(retryBtn.style, {
    background:   'linear-gradient(135deg, #2e2e3a, #3a3a4e)',
    border:       '1px solid #5a3a7a',
    borderRadius: '12px',
    color:        '#e8e0f0',
    fontSize:     '0.9rem',
    padding:      '9px 24px',
    cursor:       'pointer',
    marginTop:    '8px',
  });

  const skipBtn = document.createElement('button');
  skipBtn.textContent = 'Skip camera (chatbot & hydration still work)';
  Object.assign(skipBtn.style, {
    background:   'transparent',
    border:       'none',
    color:        '#7a7a90',
    fontSize:     '0.78rem',
    cursor:       'pointer',
    textDecoration:'underline',
    marginTop:    '4px',
  });

  overlay.appendChild(errMsg);
  overlay.appendChild(retryBtn);
  overlay.appendChild(skipBtn);

  retryBtn.addEventListener('click', () => {
    errMsg.remove();
    retryBtn.remove();
    skipBtn.remove();
    beginBtn.textContent = '🕯️ Begin Calibration';
    beginBtn.disabled = false;
    beginBtn.style.display = '';
  });

  skipBtn.addEventListener('click', () => {
    removeCalibrationOverlay();
    onDismiss && onDismiss();
    console.log('[Detection] Camera skipped by user — running without detection');
  });
}

function removeCalibrationOverlay() {
  if (_calibrationOverlay) {
    _calibrationOverlay.remove();
    _calibrationOverlay = null;
  }
}

// ═══════════════════════════════════════════════════════════
//  PUBLIC API
// ═══════════════════════════════════════════════════════════

/** Load all three MediaPipe models without starting the frame loop. */
export async function loadModels() {
  await loadMediaPipe();
}

/** Switch internal state to RUNNING so the frame loop starts evaluating. */
export function setRunning() {
  if (_state === S.CALIBRATING || _state === S.STOPPED) {
    _state = S.RUNNING;
    console.log('[Detection] State set to RUNNING — evaluation active');
  }
}

export async function startDetection(onStateChangeCb) {
  if (_state !== S.STOPPED) return;
  _onStateChange = onStateChangeCb;

  // Load models if not already done by loadModels()
  if (!_faceLandmarker) {
    try {
      await loadMediaPipe();
    } catch (err) {
      console.error('[Detection] Failed to load MediaPipe:', err);
      return;
    }
  }

  // Start in CALIBRATING state — the loop runs but does not evaluate until
  // setRunning() is called after calibration completes.
  _state = S.CALIBRATING;

  // Start the frame loop
  _animFrameId = requestAnimationFrame(runFrame);
  console.log('[Detection] Detection loop started (CALIBRATING)');
}

export function stopDetection() {
  _state = S.STOPPED;
  if (_animFrameId) {
    cancelAnimationFrame(_animFrameId);
    _animFrameId = null;
  }
  stopCamera();
}

export function recalibrate() {
  // Re-run calibration from scratch (called by StudyBackend.recalibrate)
  _baseline = null;
  resetDrowsyTrackers();
  resetAsleepTrackers();
  _frameData = [];
  _drowsyArmed = true;
  console.log('[Detection] Manual recalibration triggered');
  // Show the overlay again
  showCalibrationOverlay(
    () => console.log('[Detection] Recalibration started'),
    () => { _state = S.RUNNING; console.log('[Detection] Recalibration complete'); }
  );
}

export function getInternalState() {
  return _state;
}

export function getBaseline() {
  return _baseline;
}
