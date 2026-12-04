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

// ── 1. REAL HUMAN VOICEOVER & ALERT AUDIO ENGINE (ZERO-LATENCY WEB AUDIO) ──
const Sound = (() => {
  let ctx = null, master = null, alertBus = null, muted = false, vol = 0.75;
  let drowsyTimer = null, asleepTimer = null, voiceDelayTimer = null;
  let activeVoiceNode = null, activeFallbackClip = null;
  let alertSessionId = 0;
  let buffersLoaded = false;

  const CLIP_URLS = {
    drowsy1: 'assets/audio/voice_drowsy_1.mp3',
    drowsy2: 'assets/audio/voice_drowsy_2.mp3',
    asleep:  'assets/audio/voice_asleep.mp3',
    hydrate: 'assets/audio/voice_hydrate.mp3',
  };

  const decodedBuffers = {};
  const fallbackClips = {};
  Object.entries(CLIP_URLS).forEach(([k, url]) => {
    const a = new Audio(url);
    a.preload = 'auto';
    fallbackClips[k] = a;
  });

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : vol;
      master.connect(ctx.destination);
      alertBus = ctx.createGain();
      alertBus.gain.value = 1;
      alertBus.connect(master);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (!buffersLoaded) preloadBuffers();
    return ctx;
  }

  function loadArrayBuffer(url) {
    return new Promise((resolve) => {
      try {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.responseType = 'arraybuffer';
        xhr.onload = () => resolve((xhr.status === 200 || xhr.status === 0) ? xhr.response : null);
        xhr.onerror = () => resolve(null);
        xhr.send();
      } catch (_) { resolve(null); }
    });
  }

  async function preloadBuffers() {
    if (buffersLoaded || !ctx) return;
    buffersLoaded = true;
    await Promise.all(Object.entries(CLIP_URLS).map(async ([key, url]) => {
      try {
        const arr = await loadArrayBuffer(url);
        if (!arr) return;
        decodedBuffers[key] = await ctx.decodeAudioData(arr.slice(0));
      } catch (_) {}
    }));
  }

  function resetAlertBus() {
    const ac = ensure();
    if (alertBus) {
      alertBus.gain.cancelScheduledValues(ac.currentTime);
      alertBus.gain.setValueAtTime(1, ac.currentTime);
    }
  }

  function silenceAlertBus() {
    if (alertBus && ctx) {
      alertBus.gain.cancelScheduledValues(ctx.currentTime);
      alertBus.gain.setValueAtTime(0, ctx.currentTime);
    }
  }

  function playTone(freq, offset, dur, type = 'triangle', peak = 0.25, useMaster = false) {
    try {
      const ac = ensure(), t = ac.currentTime + offset;
      const osc = ac.createOscillator(), g = ac.createGain();
      osc.type = type; osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(useMaster ? master : alertBus);
      osc.start(t); osc.stop(t + dur + 0.03);
    } catch (_) {}
  }

  function stopAllVoiceNodes() {
    if (activeVoiceNode) {
      try { activeVoiceNode.stop(); activeVoiceNode.disconnect(); } catch (_) {}
      activeVoiceNode = null;
    }
    Object.values(fallbackClips).forEach(clip => {
      try { clip.pause(); clip.currentTime = 0; } catch (_) {}
    });
    activeFallbackClip = null;
  }

  function playClip(key, session) {
    if (muted || session !== alertSessionId) return;
    try {
      const ac = ensure();
      stopAllVoiceNodes();

      // Primary path: pre-decoded Web Audio AudioBuffer (0ms latency, zero Windows glitches)
      const buf = decodedBuffers[key];
      if (buf && alertBus) {
        const src = ac.createBufferSource();
        src.buffer = buf;
        const g = ac.createGain();
        g.gain.value = 1.0;
        src.connect(g);
        g.connect(alertBus);
        activeVoiceNode = src;
        src.onended = () => { if (activeVoiceNode === src) activeVoiceNode = null; };
        src.start(ac.currentTime);
        return;
      }

      // Fallback path if buffer is still decoding
      const clip = fallbackClips[key];
      if (!clip) return;
      clip.volume = Math.min(1, vol);
      clip.currentTime = 0;
      activeFallbackClip = clip;
      clip.play().catch(() => {});
    } catch (_) {}
  }

  function scheduleClip(key, delayMs, session) {
    if (voiceDelayTimer) { clearTimeout(voiceDelayTimer); voiceDelayTimer = null; }
    voiceDelayTimer = setTimeout(() => {
      voiceDelayTimer = null;
      if (session !== alertSessionId) return;
      playClip(key, session);
    }, delayMs);
  }

  function stopVoice() {
    alertSessionId++;
    if (voiceDelayTimer) { clearTimeout(voiceDelayTimer); voiceDelayTimer = null; }
    stopAllVoiceNodes();
    silenceAlertBus();
  }

  function playBellNote(freq, offset, dur, peak = 0.22) {
    try {
      const ac = ensure(), t = ac.currentTime + offset;
      // Fundamental warm sine + soft 2nd & 3rd bell harmonics for a lush studio chime
      const partials = [
        { mult: 1.0, amp: peak, decay: dur },
        { mult: 2.0, amp: peak * 0.28, decay: dur * 0.65 },
        { mult: 3.0, amp: peak * 0.10, decay: dur * 0.40 },
      ];
      partials.forEach(p => {
        const osc = ac.createOscillator(), g = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * p.mult, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(p.amp, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + p.decay);
        osc.connect(g); g.connect(master);
        osc.start(t); osc.stop(t + p.decay + 0.04);
      });
    } catch (_) {}
  }

  function playChime() {
    playBellNote(659.25, 0, 0.55, 0.18);
    playBellNote(880.00, 0.14, 0.75, 0.20);
  }

  function playPhaseChime(nextPhase) {
    if (nextPhase === 'Break') {
      // Focus ended -> Break starts: warm, rewarding ascending C-major-9th bell arpeggio
      playBellNote(523.25, 0.00, 1.25, 0.30); // C5
      playBellNote(659.25, 0.14, 1.30, 0.30); // E5
      playBellNote(783.99, 0.28, 1.40, 0.32); // G5
      playBellNote(987.77, 0.42, 1.50, 0.28); // B5
      playBellNote(1046.5, 0.56, 1.80, 0.36); // C6 shimmer resolve
    } else {
      // Break ended -> Focus starts: crisp, energizing rising 3-note focus bell
      playBellNote(392.00, 0.00, 0.95, 0.30); // G4
      playBellNote(523.25, 0.18, 1.05, 0.32); // C5
      playBellNote(783.99, 0.36, 1.50, 0.36); // G5
    }
  }

  function playHydrationAlert() {
    const session = ++alertSessionId;
    resetAlertBus();
    playChime();
    scheduleClip('hydrate', 240, session);
  }

  function playDrowsyAlert() {
    stopDrowsyAlert();
    const session = ++alertSessionId;
    resetAlertBus();
    const keys = ['drowsy1', 'drowsy2'];
    let i = 0;
    const pulse = () => {
      if (session !== alertSessionId) return;
      resetAlertBus();
      playTone(784, 0, 0.14, 'triangle', 0.24);
      playTone(1046.5, 0.14, 0.20, 'triangle', 0.28);
      scheduleClip(keys[i++ % keys.length], 200, session);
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
      resetAlertBus();

      // 1. Sudden horror slam (loud sub-bass drop + distorted crunch)
      const sub = ac.createOscillator(), subG = ac.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(185, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + 0.85);
      subG.gain.setValueAtTime(0.95, now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
      sub.connect(subG); subG.connect(alertBus);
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
      nSrc.connect(nFilter); nFilter.connect(nGain); nGain.connect(alertBus);
      nSrc.start(now);

      // 3. Cinematic horror violin/brass screech cluster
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

        osc.connect(filt); filt.connect(g); g.connect(alertBus);
        osc.start(now); osc.stop(now + screechDur + 0.05);
      });
    } catch (_) {}
  }

  function playAsleepAlert() {
    stopDrowsyAlert();
    stopAsleepAlert();
    const session = ++alertSessionId;
    resetAlertBus();
    playSpookyImpact(true);
    scheduleClip('asleep', 350, session);
    asleepTimer = setInterval(() => {
      if (session !== alertSessionId) return;
      playSpookyImpact(false);
      scheduleClip('asleep', 280, session);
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
      if (activeFallbackClip) activeFallbackClip.volume = muted ? 0 : vol;
    },
    setMuted(m) {
      muted = !!m;
      if (master) master.gain.setTargetAtTime(muted ? 0 : vol, ctx.currentTime, 0.04);
      if (muted) stopVoice();
    },
    playChime, playPhaseChime, playHydrationAlert, playDrowsyAlert, stopDrowsyAlert, playAsleepAlert, stopAsleepAlert,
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
      const fade = Math.floor(ac.sampleRate * 0.05);
      for (let i = 0; i < fade; i++) {
        const k = i / fade;
        out[i] = out[i] * k + out[len - fade + i] * (1 - k);
      }
    }
    return buf;
  }

  function playRaindropPlink(ac, bigDrop = false) {
    try {
      const now = ac.currentTime;
      const pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
      const dest = pan || ambGain;
      if (pan) {
        pan.pan.value = (Math.random() * 2 - 1) * 0.88;
        pan.connect(ambGain);
      }

      const tickLen = Math.floor(ac.sampleRate * (bigDrop ? 0.018 : 0.011));
      const tickBuf = ac.createBuffer(1, tickLen, ac.sampleRate);
      const tickData = tickBuf.getChannelData(0);
      for (let i = 0; i < tickLen; i++) {
        const env = Math.exp(-i / (tickLen * 0.28));
        tickData[i] = (Math.random() * 2 - 1) * env;
      }
      const tickSrc = ac.createBufferSource();
      tickSrc.buffer = tickBuf;
      const tickFilt = ac.createBiquadFilter();
      tickFilt.type = 'bandpass';
      tickFilt.frequency.value = bigDrop ? (1900 + Math.random() * 1400) : (2600 + Math.random() * 2200);
      tickFilt.Q.value = 2.6;
      const tickG = ac.createGain();
      tickG.gain.value = bigDrop ? (0.14 + Math.random() * 0.08) : (0.06 + Math.random() * 0.05);
      tickSrc.connect(tickFilt); tickFilt.connect(tickG); tickG.connect(dest);
      tickSrc.start(now);

      const osc = ac.createOscillator();
      const g = ac.createGain();
      const baseF = bigDrop ? (680 + Math.random() * 820) : (1150 + Math.random() * 1650);
      const dur = bigDrop ? 0.075 : 0.048;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseF, now);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.55, now + dur);
      const peak = bigDrop ? (0.055 + Math.random() * 0.045) : (0.022 + Math.random() * 0.028);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(peak, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.015);
      osc.connect(g); g.connect(dest);
      osc.start(now); osc.stop(now + dur + 0.025);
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
      lpf.type = 'lowpass'; lpf.frequency.value = 3000;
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
      bpf.type = 'bandpass'; bpf.frequency.value = 950; bpf.Q.value = 0.48;
      const bedG = ac.createGain();
      bedG.gain.value = 0.56;
      src.connect(bpf); bpf.connect(bedG); bedG.connect(ambGain);
      src.start();
      activeNodes.push(src, bpf, bedG);
      rainDropTimer = setInterval(() => {
        if (Math.random() < 0.85) playRaindropPlink(ac, Math.random() < 0.32);
        if (Math.random() < 0.52) setTimeout(() => playRaindropPlink(ac, Math.random() < 0.25), 35 + Math.random() * 55);
      }, 115);
    } else if (track === 'binaural') {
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
    Sound.playPhaseChime(phase);
    showToast(`${phase} started (${mins}m)`);
  },
  onHydration: () => {
    Sound.playHydrationAlert();
    window.desktopBridge?.sendToOverlay({ type: 'hydration' });
  },
});

// Ensure webcam and audio stop immediately when quitting (Alt+F4 / Cmd+Q)
window.addEventListener('beforeunload', () => {
  Sound.stopDrowsyAlert();
  Sound.stopAsleepAlert();
  Ambience.stop();
  backend.stop();
});

let _pomoVisible = true;
function setPomoVisible(v) {
  _pomoVisible = !!v;
  $('btn-toggle-pomo-vis').textContent = _pomoVisible ? 'Overlay: Visible' : 'Overlay: Hidden';
  window.desktopBridge?.sendToOverlay({ type: 'pomo-visibility', visible: _pomoVisible });
}

window.desktopBridge?.onFromOverlay((msg) => {
  if (msg.type === 'pomo-toggle') { Sound.unlock(); backend.togglePomodoro(); }
  if (msg.type === 'drowsy-dismissed') { Sound.stopDrowsyAlert(); backend.rearm(); }
  if (msg.type === 'asleep-dismissed') { Sound.stopAsleepAlert(); backend.rearm(); }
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
  backend.config.eyeSensMultiplier = v === 1 ? 0.62 : v === 2 ? 0.68 : 0.74;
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
