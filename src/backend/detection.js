// ══════════════════════════════════════════════════════════
//  src/backend/detection.js  (Owner: Sid — Backend)
//  Calibrated dual-signal EAR + MediaPipe Blendshape engine
//  with Web Worker background loop and smart exceptions.
// ══════════════════════════════════════════════════════════

'use strict';

const MP_VERSION = '0.10.14';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL_BASE = 'https://storage.googleapis.com/mediapipe-models';
const LEFT_EYE  = [33, 160, 158, 133, 153, 144];
const RIGHT_EYE = [362, 385, 387, 263, 373, 380];

export const CONFIG = {
  fps: 10,
  calibrationSeconds: 10,
  drowsyWindowSec: 60,
  drowsyWarmupSec: 10,
  drowsyPerclosThreshold: 0.26,
  slowBlinkMinSec: 0.50,
  slowBlinkMaxSec: 3.5,
  slowBlinkCount30s: 3,
  nodDipDeg: 18,
  nodCount60s: 2,
  drowsyRearmSec: 18,
  asleepEyesClosedSec: 9,
  asleepFlickerGraceSec: 0.65,
  asleepSlumpDeg: 36,
  asleepSlumpSec: 12,
  asleepNoFaceBodyStillSec: 25,
  awayIgnoreSec: 8,
  awaySettleSec: 5,
  awakeConfirmSec: 2.5,
  eyeSensMultiplier: 0.68,
};

function dist2D(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function computeEAR(lms, idx) {
  const [p1, p2, p3, p4, p5, p6] = idx.map(i => lms[i]);
  const h = dist2D(p1, p4);
  return h < 1e-5 ? 0.3 : (dist2D(p2, p6) + dist2D(p3, p5)) / (2 * h);
}

function computeAngles(lms, mat) {
  const le = lms[33], re = lms[263];
  const roll = Math.atan2(re.y - le.y, re.x - le.x) * (180 / Math.PI);
  let pitch = 0;
  if (mat && mat.data) {
    pitch = Math.atan2(-mat.data[6], mat.data[10]) * (180 / Math.PI);
  } else {
    const span = Math.max(0.01, lms[152].y - (le.y + re.y) / 2);
    pitch = ((lms[1].y - (le.y + re.y) / 2) / span - 0.45) * 90;
  }
  return { pitch, roll };
}

function withTimeout(p, ms, label) {
  return Promise.race([
    p,
    new Promise((_, rej) => setTimeout(() => rej(new Error(`${label} timed out`)), ms)),
  ]);
}

export function createDetectionEngine({ videoEl, isBreakActive, onTelemetry, onStateChange }) {
  let _mpMod = null, _mpVis = null, _faceLM = null, _handLM = null, _poseLM = null;
  let _helpersLoading = false, _helpersTimer = null;
  let _stream = null, _worker = null, _running = false, _calibrating = false, _busy = false;
  let _frameCount = 0, _lastTs = 0, _fpsCount = 0, _fpsCheck = performance.now(), _fps = 0;
  let _avgFaceMs = 20;

  let _base = null, _emaEar = null, _emaBlink = null, _emaPitch = null, _emaRoll = null;
  let _prevFace = null, _prevHand = null, _prevPose = null;
  let _frames = [], _blinkStart = null, _slowBlinks = [], _nodDipped = false, _nodTimes = [];
  let _drowsyArmed = true, _drowsyNormalSince = null;
  let _eyesClosedSince = null, _lastEyesClosedAt = 0, _slumpSince = null, _noFaceStillSince = null;
  let _asleepLocked = false, _awakeSince = null, _cooldownUntil = 0;
  let _awayStart = null, _isAway = false, _returnedAt = null;
  let _lastHandActiveAt = 0, _lastBodyMoveAt = 0;

  function nextTs() {
    const n = Math.round(performance.now());
    _lastTs = n > _lastTs ? n : _lastTs + 1;
    return _lastTs;
  }

  async function loadFaceModel(onStep) {
    if (_faceLM) return;
    if (!_mpMod) {
      onStep && onStep('Step 1/2: Loading MediaPipe runtime…');
      _mpMod = await withTimeout(import(`${MP_BASE}/vision_bundle.mjs`), 15000, 'Runtime CDN');
    }
    if (!_mpVis) {
      _mpVis = await withTimeout(_mpMod.FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`), 15000, 'WASM');
    }
    onStep && onStep('Step 2/2: Loading Face Landmarker…');
    // Always use CPU delegate in Electron — GPU delegate fails silently on detectForVideo in Electron
    _faceLM = await withTimeout(_mpMod.FaceLandmarker.createFromOptions(_mpVis, {
      baseOptions: {
        modelAssetPath: `${MODEL_BASE}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
        delegate: 'CPU',
      },
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      runningMode: 'VIDEO',
      numFaces: 1,
    }), 20000, 'Face model');
  }

  function scheduleHelperModels() {
    if (_helpersLoading || (_handLM && _poseLM)) return;
    clearTimeout(_helpersTimer);
    // Load Hand & Pose ONLY after calibration finishes so first calibration never freezes on Windows
    _helpersTimer = setTimeout(async () => {
      if (!_running || !_mpMod || !_mpVis || _helpersLoading) return;
      // On slower CPUs where FaceLandmarker already takes >65ms, skip heavy helper models to keep UI buttery smooth
      if (_avgFaceMs > 65) {
        console.log('[Backend/Detection] Lightweight CPU mode active — skipping optional hand/pose helpers');
        return;
      }
      _helpersLoading = true;
      try {
        _handLM = await _mpMod.HandLandmarker.createFromOptions(_mpVis, {
          baseOptions: { modelAssetPath: `${MODEL_BASE}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`, delegate: 'CPU' },
          runningMode: 'VIDEO', numHands: 2,
        });
        await new Promise(r => setTimeout(r, 800));
        if (!_running) return;
        _poseLM = await _mpMod.PoseLandmarker.createFromOptions(_mpVis, {
          baseOptions: { modelAssetPath: `${MODEL_BASE}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`, delegate: 'CPU' },
          runningMode: 'VIDEO', numPoses: 1,
        });
        console.log('[Backend/Detection] Hand & pose helpers ready');
      } catch (_) {}
    }, 6000);
  }

  function startWorker() {
    stopWorker();
    const blob = new Blob([`
      let t = null;
      onmessage = e => {
        if (e.data.c === 's') { clearInterval(t); t = setInterval(() => postMessage(1), e.data.ms); }
        else clearInterval(t);
      };
    `], { type: 'application/javascript' });
    _worker = new Worker(URL.createObjectURL(blob));
    _worker.onmessage = () => processFrame();
    _worker.postMessage({ c: 's', ms: Math.round(1000 / CONFIG.fps) });
  }

  function stopWorker() {
    if (_worker) { _worker.postMessage({ c: 'x' }); _worker.terminate(); _worker = null; }
  }

  async function calibrate({ onStep, onProgress }) {
    if (!_stream) {
      onStep && onStep('Requesting local webcam access…');
      // 320x240 gives identical MediaPipe landmark accuracy with 4x less CPU load on Windows
      _stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 320 },
          height: { ideal: 240 },
          frameRate: { ideal: 15, max: 20 },
          facingMode: 'user',
        },
        audio: false,
      });
      videoEl.srcObject = _stream;
      await videoEl.play();
    }

    await loadFaceModel(onStep);
    stopWorker();
    clearTimeout(_helpersTimer);
    _calibrating = true;
    _running = false;
    _busy = false;

    // Warm up TFLite CPU graph once BEFORE the 10s countdown starts so the timer never freezes
    onStep && onStep('Warming up face model…');
    await new Promise(r => setTimeout(r, 60));
    if (videoEl.readyState >= 2) {
      try { _faceLM.detectForVideo(videoEl, nextTs()); } catch (_) {}
    }

    const samples = { ear: [], blink: [], pitch: [], roll: [] };
    const start = Date.now();
    const totalMs = CONFIG.calibrationSeconds * 1000;

    while (Date.now() - start < totalMs) {
      const elapsed = Date.now() - start;
      onProgress && onProgress(Math.min(1, elapsed / totalMs), Math.max(0, Math.ceil((totalMs - elapsed) / 1000)));
      // Yield to browser paint before running inference so countdown UI stays smooth on Windows
      await new Promise(r => requestAnimationFrame(r));
      if (videoEl.readyState >= 2) {
        const t0 = performance.now();
        try {
          const r = _faceLM.detectForVideo(videoEl, nextTs());
          const dt = performance.now() - t0;
          _avgFaceMs = 0.25 * dt + 0.75 * _avgFaceMs;
          if (r.faceLandmarks?.[0]) {
            const lms = r.faceLandmarks[0];
            samples.ear.push((computeEAR(lms, LEFT_EYE) + computeEAR(lms, RIGHT_EYE)) / 2);
            const bs = r.faceBlendshapes?.[0]?.categories || [];
            const bL = bs.find(c => c.categoryName === 'eyeBlinkLeft')?.score ?? 0;
            const bR = bs.find(c => c.categoryName === 'eyeBlinkRight')?.score ?? 0;
            samples.blink.push((bL + bR) / 2);
            const a = computeAngles(lms, r.facialTransformationMatrixes?.[0]);
            samples.pitch.push(a.pitch);
            samples.roll.push(a.roll);
          }
        } catch (_) {}
      }
      await new Promise(r => setTimeout(r, 130));
    }

    const med = arr => {
      if (!arr.length) return 0;
      const s = [...arr].sort((a, b) => a - b);
      return s[Math.floor(s.length / 2)];
    };

    const rawEar = samples.ear.length ? med(samples.ear) : 0.27;
    const rawBlink = samples.blink.length ? med(samples.blink) : 0.1;

    _base = {
      ear: Math.max(0.16, Math.min(0.42, rawEar)),
      blink: Math.max(0.0, Math.min(0.30, rawBlink)),
      pitch: med(samples.pitch),
      roll: med(samples.roll),
    };
    _emaEar = _base.ear; _emaBlink = _base.blink; _emaPitch = _base.pitch; _emaRoll = _base.roll;
    _frames = []; _slowBlinks = []; _nodTimes = []; _drowsyArmed = true; _asleepLocked = false;
    _eyesClosedSince = null; _lastEyesClosedAt = 0; _slumpSince = null; _noFaceStillSince = null;
    _calibrating = false;
    _running = true;
    console.log('[Backend/Detection] Calibrated:', _base, 'avgFaceMs:', _avgFaceMs.toFixed(1));
    startWorker();
    scheduleHelperModels();
  }

  function stop() {
    stopWorker();
    clearTimeout(_helpersTimer);
    _running = false;
    _calibrating = false;
    _busy = false;
    if (_stream) { _stream.getTracks().forEach(t => t.stop()); _stream = null; }
    videoEl.pause();
    videoEl.srcObject = null;
  }

  function triggerAsleep() {
    _asleepLocked = true;
    _eyesClosedSince = null; _lastEyesClosedAt = 0; _slumpSince = null; _noFaceStillSince = null;
    console.log('[Backend/Detection] State -> ASLEEP');
    onStateChange && onStateChange('ASLEEP');
  }

  function processFrame() {
    if (_busy || !_running || _calibrating || !_faceLM || videoEl.readyState < 2) return;
    _busy = true;

    try {
      _frameCount++; _fpsCount++;
      const pNow = performance.now();
      if (pNow - _fpsCheck >= 1000) { _fps = _fpsCount; _fpsCount = 0; _fpsCheck = pNow; }

      const ts = nextTs(), now = Date.now();
      let fRes = null, hRes = null, pRes = null;
      try {
        const t0 = performance.now();
        fRes = _faceLM.detectForVideo(videoEl, ts);
        const faceDt = performance.now() - t0;
        _avgFaceMs = 0.15 * faceDt + 0.85 * _avgFaceMs;

        // Only run optional hand/pose helpers on alternating frames if CPU has headroom
        if (_avgFaceMs < 65) {
          if (_frameCount % 6 === 0 && _handLM) hRes = _handLM.detectForVideo(videoEl, ts);
          else if (_frameCount % 6 === 3 && _poseLM) pRes = _poseLM.detectForVideo(videoEl, ts);
        }
      } catch (_) { return; }

      const lms = fRes?.faceLandmarks?.[0] || null;
      const hasFace = !!lms;
      let hasBody = false;

      if (hRes) {
        const cur = hRes.landmarks?.[0];
        if (cur && _prevHand && cur.length === _prevHand.length) {
          let m = 0; for (let i = 0; i < cur.length; i++) m += dist2D(cur[i], _prevHand[i]);
          if (m / cur.length > 0.012) _lastHandActiveAt = now;
        }
        _prevHand = cur || null;
      }
      if (pRes) {
        hasBody = (pRes.landmarks?.length || 0) > 0;
        const sh = pRes.landmarks?.[0]?.[11];
        if (sh && _prevPose && dist2D(sh, _prevPose) > 0.01) _lastBodyMoveAt = now;
        _prevPose = sh || null;
      }

      const handsMoving = (now - _lastHandActiveAt) < 2500;
      const bodyMoving = (now - _lastBodyMoveAt) < 3000;

      let eyesClosed = false, faceMotion = 0, lookingDown = false;
      if (hasFace) {
        const ear = (computeEAR(lms, LEFT_EYE) + computeEAR(lms, RIGHT_EYE)) / 2;
        const bs = fRes.faceBlendshapes?.[0]?.categories || [];
        const b = ((bs.find(c => c.categoryName === 'eyeBlinkLeft')?.score ?? 0) + (bs.find(c => c.categoryName === 'eyeBlinkRight')?.score ?? 0)) / 2;
        const lookDown = ((bs.find(c => c.categoryName === 'eyeLookDownLeft')?.score ?? 0) + (bs.find(c => c.categoryName === 'eyeLookDownRight')?.score ?? 0)) / 2;
        const ang = computeAngles(lms, fRes.facialTransformationMatrixes?.[0]);

        _emaEar = 0.42 * ear + 0.58 * _emaEar;
        _emaBlink = 0.42 * b + 0.58 * _emaBlink;
        _emaPitch = 0.30 * ang.pitch + 0.70 * _emaPitch;
        _emaRoll = 0.30 * ang.roll + 0.70 * _emaRoll;

        const pitchDeltaNow = Math.abs(_emaPitch - _base.pitch);
        lookingDown = lookDown > 0.40 || (pitchDeltaNow > 12 && pitchDeltaNow < 34);

        const earRatio = _emaEar / Math.max(0.14, _base.ear);
        const blinkRise = _emaBlink - _base.blink;
        const earClosed = earRatio < CONFIG.eyeSensMultiplier;
        const earVeryClosed = earRatio < (CONFIG.eyeSensMultiplier - 0.10);
        const blinkClosed = _emaBlink > Math.max(0.46, _base.blink + 0.28);
        const blinkVeryStrong = _emaBlink > Math.max(0.62, _base.blink + 0.42);

        if (lookingDown && !blinkVeryStrong) {
          eyesClosed = (earClosed && _emaBlink > Math.max(0.56, _base.blink + 0.36)) || (_emaBlink > 0.72 && earRatio < 0.78);
        } else {
          eyesClosed =
            (blinkClosed && earRatio < Math.min(0.84, CONFIG.eyeSensMultiplier + 0.14)) ||
            (earClosed && blinkRise > 0.16) ||
            earVeryClosed ||
            (blinkVeryStrong && earRatio < 0.88);
        }

        const nose = lms[1], iod = Math.max(0.02, dist2D(lms[33], lms[263]));
        if (_prevFace) faceMotion = dist2D(nose, _prevFace) / iod;
        _prevFace = { x: nose.x, y: nose.y };
      } else { _prevFace = null; }

      let exception = '';
      let status = 'Monitoring';
      let asleepSec = 0;

      if (isBreakActive && isBreakActive()) {
        status = 'On Break';
        exception = 'Break active — guard paused';
        _eyesClosedSince = null; _lastEyesClosedAt = 0;
      } else {
        const absent = _poseLM ? (!hasFace && !hasBody) : !hasFace;
        if (absent) {
          if (!_awayStart) _awayStart = now;
          if ((now - _awayStart) / 1000 >= CONFIG.awayIgnoreSec) {
            _isAway = true; status = 'User Away'; exception = 'User away — paused';
          }
          _eyesClosedSince = null; _lastEyesClosedAt = 0;
        } else if (_isAway) {
          _awayStart = null;
          if (!_returnedAt) _returnedAt = now;
          if ((now - _returnedAt) / 1000 < CONFIG.awaySettleSec) {
            status = 'Settling'; exception = 'Settling after return…';
          } else {
            _isAway = false; _returnedAt = null;
          }
        } else {
          _awayStart = null;
          const pitchDelta = Math.abs(_emaPitch - _base.pitch);

          if (hasFace && !eyesClosed && ((pitchDelta > 10 && handsMoving) || (lookingDown && faceMotion > 0.004))) {
            status = 'Working'; exception = 'Typing / writing in notebook — suppressed';
            if (!_lastEyesClosedAt || (now - _lastEyesClosedAt) / 1000 > CONFIG.asleepFlickerGraceSec) {
              _eyesClosedSince = null;
            }
          } else if (now < _cooldownUntil) {
            status = 'Monitoring';
            _eyesClosedSince = null; _lastEyesClosedAt = 0; _slumpSince = null; _noFaceStillSince = null;
          } else if (_asleepLocked) {
            status = 'ASLEEP';
            const upright = hasFace && Math.abs(_emaPitch - _base.pitch) < 22 && Math.abs(_emaRoll - _base.roll) < 22;
            if (hasFace && !eyesClosed && upright) {
              if (!_awakeSince) _awakeSince = now;
              if ((now - _awakeSince) / 1000 >= CONFIG.awakeConfirmSec) {
                _asleepLocked = false; _drowsyArmed = true; _awakeSince = null;
                _frames = []; _slowBlinks = []; _nodTimes = [];
                _eyesClosedSince = null; _lastEyesClosedAt = 0; _slumpSince = null; _noFaceStillSince = null;
                status = 'Monitoring';
                console.log('[Backend/Detection] User awake confirmed — re-armed');
              }
            } else { _awakeSince = null; }
          } else {
            _frames.push({ ts: now, eyesClosed });
            const cutoff = now - CONFIG.drowsyWindowSec * 1000;
            while (_frames.length && _frames[0].ts < cutoff) _frames.shift();

            if (hasFace) {
              if (eyesClosed) { if (!_blinkStart) _blinkStart = now; }
              else if (_blinkStart) {
                const d = (now - _blinkStart) / 1000;
                if (d >= CONFIG.slowBlinkMinSec && d <= CONFIG.slowBlinkMaxSec) _slowBlinks.push(now);
                _blinkStart = null;
              }
              _slowBlinks = _slowBlinks.filter(t => now - t < 30000);
              if (!_nodDipped && pitchDelta > CONFIG.nodDipDeg && (_emaBlink > 0.44 || eyesClosed)) _nodDipped = true;
              else if (_nodDipped && pitchDelta < CONFIG.nodDipDeg * 0.5) { _nodDipped = false; _nodTimes.push(now); }
              _nodTimes = _nodTimes.filter(t => now - t < CONFIG.drowsyWindowSec * 1000);
            }

            if (hasFace && eyesClosed) {
              if (!_eyesClosedSince) _eyesClosedSince = now;
              _lastEyesClosedAt = now;
              asleepSec = (now - _eyesClosedSince) / 1000;
            } else if (_eyesClosedSince && (now - _lastEyesClosedAt) / 1000 <= CONFIG.asleepFlickerGraceSec) {
              asleepSec = (now - _eyesClosedSince) / 1000;
            } else {
              _eyesClosedSince = null;
              asleepSec = 0;
            }

            const span = _frames.length > 1 ? (_frames[_frames.length - 1].ts - _frames[0].ts) / 1000 : 0;
            const perclos = _frames.length ? _frames.filter(f => f.eyesClosed).length / _frames.length : 0;
            const earlyDrowsySec = Math.max(2.5, Math.min(4.0, CONFIG.asleepEyesClosedSec * 0.45));

            if (_drowsyArmed) {
              const sustainedDrowsy = span >= CONFIG.drowsyWarmupSec && (
                perclos >= CONFIG.drowsyPerclosThreshold ||
                _slowBlinks.length >= CONFIG.slowBlinkCount30s ||
                _nodTimes.length >= CONFIG.nodCount60s
              );
              const earlyCloseWarning = asleepSec >= earlyDrowsySec && asleepSec < CONFIG.asleepEyesClosedSec;

              if (sustainedDrowsy || earlyCloseWarning) {
                _drowsyArmed = false; _drowsyNormalSince = null; status = 'DROWSY';
                console.log('[Backend/Detection] State -> DROWSY');
                onStateChange && onStateChange('DROWSY');
              }
            } else {
              if (hasFace && !eyesClosed && perclos < 0.15) {
                if (!_drowsyNormalSince) _drowsyNormalSince = now;
                if ((now - _drowsyNormalSince) / 1000 >= 15) {
                  _drowsyArmed = true; _drowsyNormalSince = null;
                  console.log('[Backend/Detection] DROWSY re-armed automatically');
                }
              } else { _drowsyNormalSince = null; }
            }

            if (asleepSec >= CONFIG.asleepEyesClosedSec) {
              triggerAsleep();
            }

            const slumped = hasFace && eyesClosed && (Math.abs(_emaPitch - _base.pitch) > CONFIG.asleepSlumpDeg || Math.abs(_emaRoll - _base.roll) > CONFIG.asleepSlumpDeg);
            if (slumped && faceMotion < 0.008 && !handsMoving) {
              if (!_slumpSince) _slumpSince = now;
              if ((now - _slumpSince) / 1000 >= CONFIG.asleepSlumpSec) triggerAsleep();
            } else { _slumpSince = null; }

            if (!hasFace && hasBody && !handsMoving && !bodyMoving) {
              if (!_noFaceStillSince) _noFaceStillSince = now;
              if ((now - _noFaceStillSince) / 1000 >= CONFIG.asleepNoFaceBodyStillSec) triggerAsleep();
            } else { _noFaceStillSince = null; }
          }
        }
      }

      onTelemetry && onTelemetry({
        fps: _fps,
        hasFace,
        lms,
        eyesClosed,
        ear: _emaEar,
        tiltDeg: _base ? (_emaPitch - _base.pitch) : 0,
        asleepSec,
        asleepTarget: CONFIG.asleepEyesClosedSec,
        status,
        exception,
      });
    } finally {
      _busy = false;
    }
  }

  function rearm() {
    _asleepLocked = false;
    _drowsyArmed = true;
    _awakeSince = null;
    _drowsyNormalSince = null;
    _eyesClosedSince = null;
    _lastEyesClosedAt = 0;
    _slumpSince = null;
    _noFaceStillSince = null;
    _frames = [];
    _slowBlinks = [];
    _nodTimes = [];
    _blinkStart = null;
    _nodDipped = false;
    _cooldownUntil = Date.now() + 3000;
    console.log('[Backend/Detection] Detectors manually re-armed (3s settle)');
  }

  return { calibrate, stop, rearm, config: CONFIG };
}
