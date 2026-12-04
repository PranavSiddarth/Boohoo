// ══════════════════════════════════════════════════════════
//  src/frontend/app.js  (Owner: Anu — Frontend)
//  Main app window UI, real human voiceover audio engine,
//  4 continuous Focus Ambience tracks, and IPC bridge.
// ══════════════════════════════════════════════════════════

'use strict';

import { initStudyBackend } from '../backend/backend.js';

const $ = id => document.getElementById(id);

let _toastT = null;
function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(_toastT);
  _toastT = setTimeout(() => el.classList.remove('show'), 2500);
}

// ── 1. REAL HUMAN VOICEOVER & ALERT AUDIO ENGINE ──
const Sound = (() => {
  let ctx = null, master = null, muted = false, vol = 0.75;
  let drowsyTimer = null, asleepTimer = null;
  let activeVoice = null;

  const CLIPS = {
    drowsy1: new Audio('assets/audio/voice_drowsy_1.mp3'),
    drowsy2: new Audio('assets/audio/voice_drowsy_2.mp3'),
    asleep:  new Audio('assets/audio/voice_asleep.mp3'),
    hydrate: new Audio('assets/audio/voice_hydrate.mp3'),
  };
  Object.values(CLIPS).forEach(a => { a.preload = 'auto'; });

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

  function playTone(freq, offset, dur, type = 'triangle', peak = 0.25) {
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

  function playClip(key) {
    if (muted) return;
    try {
      if (activeVoice) { activeVoice.pause(); activeVoice.currentTime = 0; }
      const clip = CLIPS[key];
      if (!clip) return;
      clip.volume = Math.min(1, vol);
      clip.currentTime = 0;
      activeVoice = clip;
      clip.play().catch(() => {});
    } catch (_) {}
  }

  function stopVoice() {
    if (activeVoice) {
      try { activeVoice.pause(); activeVoice.currentTime = 0; } catch (_) {}
      activeVoice = null;
    }
  }

  function playChime() {
    playTone(659.25, 0, 0.35, 'sine', 0.20);
    playTone(880, 0.16, 0.45, 'sine', 0.22);
  }

  function playHydrationAlert() {
    playChime();
    setTimeout(() => playClip('hydrate'), 280);
  }

  function playDrowsyAlert() {
    stopDrowsyAlert();
    const keys = ['drowsy1', 'drowsy2'];
    let i = 0;
    const pulse = () => {
      playTone(784, 0, 0.16, 'triangle', 0.24);
      playTone(1046.5, 0.16, 0.24, 'triangle', 0.28);
      setTimeout(() => playClip(keys[i++ % keys.length]), 260);
    };
    pulse();
    drowsyTimer = setInterval(pulse, 6200);
  }

  function stopDrowsyAlert() {
    if (drowsyTimer) { clearInterval(drowsyTimer); drowsyTimer = null; }
    stopVoice();
  }

  function playSpookyImpact(isInitial = true) {
    try {
      const ac = ensure(), now = ac.currentTime;

      // 1. Sudden horror slam (loud sub-bass drop + distorted crunch)
      const sub = ac.createOscillator(), subG = ac.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(185, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + 0.85);
      subG.gain.setValueAtTime(0.95, now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
      sub.connect(subG); subG.connect(master);
      sub.start(now); sub.stop(now + 1.2);

      // 2. Sharp explosive noise burst (classic jumpscare 'SHHHK-BOOM!')
      const nLen = Math.floor(ac.sampleRate * (isInitial ? 1.35 : 0.6));
      const nBuf = ac.createBuffer(1, nLen, ac.sampleRate);
      const nData = nBuf.getChannelData(0);
      for (let i = 0; i < nLen; i++) {
        const t = i / ac.sampleRate;
        const env = t < 0.015 ? (t / 0.015) : Math.exp(-t * (isInitial ? 2.6 : 4.5));
        nData[i] = (Math.random() * 2 - 1) * env;
      }
      const nSrc = ac.createBufferSource();
      nSrc.buffer = nBuf;
      const nFilter = ac.createBiquadFilter();
      nFilter.type = 'bandpass';
      nFilter.frequency.setValueAtTime(2400, now);
      nFilter.frequency.exponentialRampToValueAtTime(620, now + 1.1);
      nFilter.Q.value = 1.4;
      const nGain = ac.createGain();
      nGain.gain.setValueAtTime(isInitial ? 0.85 : 0.45, now);
      nSrc.connect(nFilter); nFilter.connect(nGain); nGain.connect(master);
      nSrc.start(now);

      // 3. Cinematic horror violin/brass screech cluster (dissonant tritone + minor 2nd)
      const freqs = isInitial ? [587.3, 622.25, 830.6, 880.0, 1244.5] : [587.3, 622.25, 880.0];
      const screechDur = isInitial ? 1.65 : 0.75;
      freqs.forEach((f, idx) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        const filt = ac.createBiquadFilter();
        osc.type = idx % 2 === 0 ? 'sawtooth' : 'square';
        osc.frequency.setValueAtTime(f * 0.92, now);
        osc.frequency.exponentialRampToValueAtTime(f * 1.18, now + 0.14);
        osc.frequency.exponentialRampToValueAtTime(f * 1.04, now + screechDur);

        filt.type = 'bandpass';
        filt.frequency.value = f * 1.3;
        filt.Q.value = 2.2;

        const peak = isInitial ? 0.22 : 0.13;
        g.gain.setValueAtTime(0.001, now);
        g.gain.exponentialRampToValueAtTime(peak, now + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0008, now + screechDur);

        osc.connect(filt); filt.connect(g); g.connect(master);
        osc.start(now); osc.stop(now + screechDur + 0.05);
      });
    } catch (_) {}
  }

  function playAsleepAlert() {
    stopDrowsyAlert();
    stopAsleepAlert();
    // Initial full jumpscare sting + human eerie voiceover
    playSpookyImpact(true);
    setTimeout(() => playClip('asleep'), 450);
    // Repeat urgent sting + voiceover while roaming ghost is active
    asleepTimer = setInterval(() => {
      playSpookyImpact(false);
      setTimeout(() => playClip('asleep'), 350);
    }, 5600);
  }

  function stopAsleepAlert() {
    if (asleepTimer) { clearInterval(asleepTimer); asleepTimer = null; }
    stopVoice();
  }

  return {
    unlock: ensure,
    setVolume(v) {
      vol = Math.max(0, Math.min(1, v));
      if (master && !muted) master.gain.setTargetAtTime(vol, ctx.currentTime, 0.04);
      if (activeVoice) activeVoice.volume = muted ? 0 : vol;
    },
    setMuted(m) {
      muted = !!m;
      if (master) master.gain.setTargetAtTime(muted ? 0 : vol, ctx.currentTime, 0.04);
      if (muted) stopVoice();
    },
    playChime, playHydrationAlert, playDrowsyAlert, stopDrowsyAlert, playAsleepAlert, stopAsleepAlert,
  };
})();

// ── 2. CONTINUOUS FOCUS AMBIENCE ENGINE (4 TRACKS, NO TIMER) ──
const Ambience = (() => {
  let ctx = null, ambGain = null;
  let currentTrack = null;
  let activeNodes = [];
  let rainDropTimer = null;
  let vol = 0.45;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      ambGain = ctx.createGain();
      ambGain.gain.value = vol;
      ambGain.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function stop() {
    if (rainDropTimer) { clearInterval(rainDropTimer); rainDropTimer = null; }
    activeNodes.forEach(n => { try { n.stop && n.stop(); n.disconnect && n.disconnect(); } catch (_) {} });
    activeNodes = [];
    currentTrack = null;
    updateUI();
  }

  function createNoiseBuffer(ac, type) {
    const seconds = 6;
    const len = ac.sampleRate * seconds;
    const buf = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      if (type === 'white') {
        for (let i = 0; i < len; i++) out[i] = (Math.random() * 2 - 1) * 0.28;
      } else if (type === 'brown') {
        let last = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          last = (last + 0.02 * w) / 1.02;
          out[i] = last * 2.8;
        }
      } else if (type === 'pink') {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520;
          b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.0168980;
          out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.06;
          b6 = w * 0.115926;
        }
      }
      // Smooth 50ms crossfade at loop seam for zero clicks
      const fade = Math.floor(ac.sampleRate * 0.05);
      for (let i = 0; i < fade; i++) {
        const k = i / fade;
        out[i] = out[i] * k + out[len - fade + i] * (1 - k);
      }
    }
    return buf;
  }

  function playRaindropPlink(ac) {
    try {
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const g = ac.createGain();
      const pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
      const baseF = 900 + Math.random() * 1900;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseF, now);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.45, now + 0.055);
      const peak = 0.02 + Math.random() * 0.045;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(peak, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      osc.connect(g);
      if (pan) {
        pan.pan.value = (Math.random() * 2 - 1) * 0.85;
        g.connect(pan); pan.connect(ambGain);
      } else {
        g.connect(ambGain);
      }
      osc.start(now); osc.stop(now + 0.1);
    } catch (_) {}
  }

  function start(track) {
    if (currentTrack === track) { stop(); return; }
    stop();
    const ac = ensure();
    currentTrack = track;

    if (track === 'white') {
      const src = ac.createBufferSource();
      src.buffer = createNoiseBuffer(ac, 'white');
      src.loop = true;
      const lpf = ac.createBiquadFilter();
      lpf.type = 'lowpass'; lpf.frequency.value = 6500;
      src.connect(lpf); lpf.connect(ambGain);
      src.start();
      activeNodes.push(src, lpf);
    } else if (track === 'brown') {
      const src = ac.createBufferSource();
      src.buffer = createNoiseBuffer(ac, 'brown');
      src.loop = true;
      const lpf = ac.createBiquadFilter();
      lpf.type = 'lowpass'; lpf.frequency.value = 480;
      src.connect(lpf); lpf.connect(ambGain);
      src.start();
      activeNodes.push(src, lpf);
    } else if (track === 'rain') {
      const src = ac.createBufferSource();
      src.buffer = createNoiseBuffer(ac, 'pink');
      src.loop = true;
      const bpf = ac.createBiquadFilter();
      bpf.type = 'bandpass'; bpf.frequency.value = 1100; bpf.Q.value = 0.55;
      const bedG = ac.createGain();
      bedG.gain.value = 0.85;
      src.connect(bpf); bpf.connect(bedG); bedG.connect(ambGain);
      src.start();
      activeNodes.push(src, bpf, bedG);
      rainDropTimer = setInterval(() => {
        if (Math.random() < 0.72) playRaindropPlink(ac);
        if (Math.random() < 0.35) setTimeout(() => playRaindropPlink(ac), 85);
      }, 160);
    } else if (track === 'binaural') {
      // Exact 40 Hz gamma binaural beat: 200 Hz Left Ear, 240 Hz Right Ear
      const merger = ac.createChannelMerger(2);
      const oscL = ac.createOscillator(), oscR = ac.createOscillator();
      const gL = ac.createGain(), gR = ac.createGain();
      oscL.type = 'sine'; oscR.type = 'sine';
      oscL.frequency.value = 200;
      oscR.frequency.value = 240;
      gL.gain.value = 0.24; gR.gain.value = 0.24;
      oscL.connect(gL); gL.connect(merger, 0, 0);
      oscR.connect(gR); gR.connect(merger, 0, 1);
      merger.connect(ambGain);
      oscL.start(); oscR.start();
      activeNodes.push(oscL, oscR, gL, gR, merger);
    }

    updateUI();
  }

  function setVolume(v) {
    vol = Math.max(0, Math.min(1, v));
    if (ambGain && ctx) ambGain.gain.setTargetAtTime(vol, ctx.currentTime, 0.05);
  }

  function updateUI() {
    const names = { white: 'White Noise', brown: 'Brown Noise', rain: 'Raindrops', binaural: '40Hz Binaural' };
    $('amb-status').textContent = currentTrack ? `Playing: ${names[currentTrack]}` : 'Off';
    document.querySelectorAll('.amb-btn').forEach(btn => {
      btn.classList.toggle('playing', btn.dataset.sound === currentTrack);
    });
  }

  return { start, stop, setVolume };
})();

// ── 3. FRONTEND STATE RECEIVER (called by Sid's backend) ──
window.onStateChange = function(state) {
  if (state === 'DROWSY') {
    Sound.playDrowsyAlert();
    window.desktopBridge?.sendToOverlay({ type: 'drowsy' });
  } else if (state === 'ASLEEP') {
    Sound.playAsleepAlert();
    window.desktopBridge?.sendToOverlay({ type: 'asleep' });
  }
};

// ── 4. INITIALIZE SID'S BACKEND MODULE ──
const backend = initStudyBackend({
  videoEl: $('webcam-video'),
  onTelemetry: (t) => {
    $('fps-label').textContent = `FPS: ${t.fps}`;
    $('m-ear').textContent = t.hasFace ? `${t.ear.toFixed(3)} ${t.eyesClosed ? '(Closed)' : ''}` : 'Away';
    $('m-tilt').textContent = t.hasFace ? `${t.tiltDeg.toFixed(1)}°` : '—';
    $('m-asleep').textContent = `${t.asleepSec.toFixed(1)}s / ${t.asleepTarget}s`;
    $('status-text').textContent = t.status;
    $('status-dot').className = 'dot ' + (t.status === 'ASLEEP' ? 'asleep' : t.status === 'DROWSY' ? 'drowsy' : t.hasFace ? 'active' : '');
  },
  onPomodoroTick: (state) => {
    window.desktopBridge?.sendToOverlay({ type: 'pomo-state', ...state });
  },
  onPhaseSwitch: (phase, mins) => {
    Sound.playChime();
    showToast(`${phase} started (${mins}m)`);
  },
  onHydration: () => {
    Sound.playHydrationAlert();
    window.desktopBridge?.sendToOverlay({ type: 'hydration' });
  },
});

let _pomoVisible = true;
function setPomoVisible(v) {
  _pomoVisible = !!v;
  $('btn-toggle-pomo-vis').textContent = _pomoVisible ? 'Overlay: Visible' : 'Overlay: Hidden';
  window.desktopBridge?.sendToOverlay({ type: 'pomo-visibility', visible: _pomoVisible });
}

window.desktopBridge?.onFromOverlay((msg) => {
  if (msg.type === 'pomo-toggle') { Sound.unlock(); backend.togglePomodoro(); }
  if (msg.type === 'drowsy-dismissed') { Sound.stopDrowsyAlert(); Sound.playChime(); backend.rearm(); }
  if (msg.type === 'asleep-dismissed') { Sound.stopAsleepAlert(); Sound.playChime(); backend.rearm(); }
  if (msg.type === 'pomo-visibility-sync') {
    _pomoVisible = !!msg.visible;
    $('btn-toggle-pomo-vis').textContent = _pomoVisible ? 'Overlay: Visible' : 'Overlay: Hidden';
  }
});

// ── 5. MAIN WINDOW UI CONTROLS ──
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

$('btn-toggle-pomo-vis').addEventListener('click', () => {
  setPomoVisible(!_pomoVisible);
  showToast(_pomoVisible ? 'Pomodoro overlay shown' : 'Pomodoro overlay completely hidden');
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
  backend.config.eyeSensMultiplier = v === 1 ? 0.56 : v === 2 ? 0.62 : 0.68;
  $('val-eye-sens').textContent = v === 1 ? 'Relaxed' : v === 2 ? 'Normal' : 'Sensitive';
});

// Focus Ambience listeners
document.querySelectorAll('.amb-btn').forEach(btn => {
  btn.addEventListener('click', () => Ambience.start(btn.dataset.sound));
});
$('btn-amb-stop').addEventListener('click', () => Ambience.stop());
$('cfg-amb-vol').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  Ambience.setVolume(v / 100);
  $('val-amb-vol').textContent = `${v}%`;
});
