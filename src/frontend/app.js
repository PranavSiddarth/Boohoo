// ══════════════════════════════════════════════════════════
//  src/frontend/app.js  (Owner: Anu — Frontend)
//  Main app window UI, alert audio engine, and IPC bridge.
// ══════════════════════════════════════════════════════════

'use strict';

import { initStudyBackend } from '../backend/backend.js';

const $ = id => document.getElementById(id);
const LEFT_EYE  = [33, 160, 158, 133, 153, 144];
const RIGHT_EYE = [362, 385, 387, 263, 373, 380];

let _toastT = null;
function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(_toastT);
  _toastT = setTimeout(() => el.classList.remove('show'), 2500);
}

// ── Alert Audio Engine (crisp chimes + clear voiceover) ──
const Sound = (() => {
  let ctx = null, master = null, muted = false, vol = 0.75;
  let drowsyTimer = null, asleepTimer = null;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : vol;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function playTone(freq, offset, dur, type = 'triangle', peak = 0.28) {
    try {
      const ac = ensure(), t = ac.currentTime + offset;
      const osc = ac.createOscillator(), g = ac.createGain();
      osc.type = type; osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(master);
      osc.start(t); osc.stop(t + dur + 0.03);
    } catch (_) {}
  }

  function speak(text, rate = 1.0, pitch = 1.0) {
    if (muted || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = rate; u.pitch = pitch; u.volume = Math.min(1, vol);
      window.speechSynthesis.speak(u);
    } catch (_) {}
  }

  function playChime() {
    playTone(659.25, 0, 0.35, 'sine', 0.22);
    playTone(880, 0.16, 0.45, 'sine', 0.24);
  }

  function playDrowsyAlert() {
    stopDrowsyAlert();
    const lines = ['Are you with me? Stay alert!', 'Hey, stay alert! Keep your eyes open.'];
    let i = 0;
    const pulse = () => {
      playTone(784, 0, 0.18, 'triangle', 0.3);
      playTone(1046.5, 0.18, 0.28, 'triangle', 0.34);
      setTimeout(() => speak(lines[i++ % lines.length], 1.0, 1.05), 320);
    };
    pulse();
    drowsyTimer = setInterval(pulse, 5500);
  }

  function stopDrowsyAlert() { if (drowsyTimer) { clearInterval(drowsyTimer); drowsyTimer = null; } }

  function playAsleepAlert() {
    stopDrowsyAlert();
    stopAsleepAlert();
    const burst = () => {
      playTone(587.3, 0.00, 0.16, 'sawtooth', 0.32);
      playTone(880.0, 0.14, 0.18, 'sawtooth', 0.36);
      playTone(1174.6, 0.28, 0.32, 'triangle', 0.40);
    };
    burst();
    setTimeout(() => speak('Wake up! Wake up right now!', 1.08, 1.1), 420);
    asleepTimer = setInterval(() => {
      burst();
      setTimeout(() => speak('Wake up! Wake up!', 1.06, 1.08), 420);
    }, 4500);
  }

  function stopAsleepAlert() { if (asleepTimer) { clearInterval(asleepTimer); asleepTimer = null; } }

  return {
    unlock: ensure,
    setVolume(v) { vol = Math.max(0, Math.min(1, v)); if (master && !muted) master.gain.setTargetAtTime(vol, ctx.currentTime, 0.04); },
    setMuted(m) { muted = !!m; if (master) master.gain.setTargetAtTime(muted ? 0 : vol, ctx.currentTime, 0.04); },
    playChime, playDrowsyAlert, stopDrowsyAlert, playAsleepAlert, stopAsleepAlert, speak,
  };
})();

function drawEyes(lms, closed) {
  const c = $('landmark-canvas'), v = $('webcam-video');
  if (!v.videoWidth) return;
  if (c.width !== v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; }
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  if (!lms) return;
  ctx.strokeStyle = closed ? '#fda4af' : '#d4dde3';
  ctx.lineWidth = 2;
  for (const eye of [LEFT_EYE, RIGHT_EYE]) {
    ctx.beginPath();
    eye.forEach((idx, i) => {
      const x = lms[idx].x * c.width, y = lms[idx].y * c.height;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath(); ctx.stroke();
  }
}

// ── Frontend State Receiver (called by Sid's backend) ──
window.onStateChange = function(state) {
  if (state === 'DROWSY') {
    Sound.playDrowsyAlert();
    window.desktopBridge?.sendToOverlay({ type: 'drowsy' });
  } else if (state === 'ASLEEP') {
    Sound.playAsleepAlert();
    window.desktopBridge?.sendToOverlay({ type: 'asleep' });
  }
};

// ── Initialize Sid's Backend Module ──
const backend = initStudyBackend({
  videoEl: $('webcam-video'),
  onTelemetry: (t) => {
    $('fps-label').textContent = `FPS: ${t.fps}`;
    $('m-ear').textContent = t.hasFace ? `${t.ear.toFixed(3)} ${t.eyesClosed ? '(Closed)' : ''}` : 'Away';
    $('m-tilt').textContent = t.hasFace ? `${t.tiltDeg.toFixed(1)}°` : '—';
    $('m-asleep').textContent = `${t.asleepSec.toFixed(1)}s / ${t.asleepTarget}s`;
    $('status-text').textContent = t.status;
    $('status-dot').className = 'dot ' + (t.status === 'ASLEEP' ? 'asleep' : t.status === 'DROWSY' ? 'drowsy' : t.hasFace ? 'active' : '');
    const chip = $('exception-chip');
    if (t.exception) { chip.textContent = t.exception; chip.classList.add('show'); }
    else chip.classList.remove('show');
    drawEyes(t.lms, t.eyesClosed);
  },
  onPomodoroTick: (state) => {
    window.desktopBridge?.sendToOverlay({ type: 'pomo-state', ...state });
  },
  onPhaseSwitch: (phase, mins) => {
    Sound.playChime();
    showToast(`${phase} started (${mins}m)`);
  },
  onHydration: () => {
    Sound.playChime();
    Sound.speak('Time to drink some water!');
    window.desktopBridge?.sendToOverlay({ type: 'hydration' });
  },
});

// Listen for button clicks coming back from the transparent overlay window
window.desktopBridge?.onFromOverlay((msg) => {
  if (msg.type === 'pomo-toggle') { Sound.unlock(); backend.togglePomodoro(); }
  if (msg.type === 'drowsy-dismissed') { Sound.stopDrowsyAlert(); Sound.playChime(); }
  if (msg.type === 'asleep-dismissed') { Sound.stopAsleepAlert(); Sound.playChime(); }
});

// ── Main Window UI Controls ──
async function startCalibrationFlow() {
  Sound.unlock();
  const modal = $('cal-modal');
  modal.classList.remove('hidden');
  $('cal-btns').style.display = 'none';
  $('cal-num').style.display = 'block';
  $('cal-bar-track').style.display = 'block';
  $('cal-title').textContent = 'Starting Vision Guard…';

  try {
    await backend.calibrate({
      onStep: (msg) => { $('cal-desc').textContent = msg; },
      onProgress: (pct, secLeft) => {
        $('cal-title').textContent = 'Sit Normally — Calibrating';
        $('cal-desc').textContent = 'Look at your screen naturally for 10 seconds.';
        $('cal-num').textContent = String(secLeft);
        $('cal-bar-fill').style.width = `${Math.round(pct * 100)}%`;
      },
    });
    $('cam-placeholder').classList.add('hidden');
    modal.classList.add('hidden');
    $('cal-btns').style.display = 'flex';
  } catch (err) {
    $('cal-title').textContent = 'Camera / Model Issue';
    $('cal-desc').textContent = err.message;
    $('cal-num').style.display = 'none';
    $('cal-bar-track').style.display = 'none';
    $('cal-btns').style.display = 'flex';
  }
}

$('btn-start-cam').addEventListener('click', startCalibrationFlow);
$('btn-recalibrate').addEventListener('click', startCalibrationFlow);
$('cal-go').addEventListener('click', startCalibrationFlow);
$('cal-close').addEventListener('click', () => $('cal-modal').classList.add('hidden'));
$('btn-stop-cam').addEventListener('click', () => {
  backend.stop();
  $('cam-placeholder').classList.remove('hidden');
  $('status-text').textContent = 'Stopped';
  $('status-dot').className = 'dot';
});

$('btn-minimize-bg').addEventListener('click', () => window.desktopBridge?.hideMain());

let _muted = false;
$('btn-mute').addEventListener('click', () => {
  _muted = !_muted;
  Sound.setMuted(_muted);
  $('btn-mute').textContent = _muted ? 'Sound: Muted' : 'Sound: On';
});

$('cfg-opacity').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  $('val-opacity').textContent = `${v}%`;
  window.desktopBridge?.sendToOverlay({ type: 'opacity', value: v });
});

$('cfg-vol').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  Sound.setVolume(v / 100);
  $('val-vol').textContent = `${v}%`;
});

$('pomo-save').addEventListener('click', () => {
  backend.setPomodoroTime($('pomo-focus-input').value, $('pomo-break-input').value);
  showToast('Pomodoro times updated');
});

$('hydration-save').addEventListener('click', () => {
  backend.setHydrationInterval($('hydration-interval').value);
  showToast('Hydration interval updated');
});

$('cfg-asleep-sec').addEventListener('input', (e) => {
  backend.config.asleepEyesClosedSec = Number(e.target.value);
  $('val-asleep-sec').textContent = `${backend.config.asleepEyesClosedSec}s`;
});

$('cfg-eye-sens').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  backend.config.eyeSensMultiplier = v === 1 ? 0.66 : v === 2 ? 0.72 : 0.78;
  $('val-eye-sens').textContent = v === 1 ? 'Relaxed' : v === 2 ? 'Normal' : 'Sensitive';
});
