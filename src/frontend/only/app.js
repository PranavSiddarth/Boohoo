/* ══════════════════════════════════════════════════════════
   KIROWEEN STUDY COMPANION — app.js
   All frontend logic. Backend stubs at the bottom.
   ══════════════════════════════════════════════════════════ */

'use strict';

/* ─── Web Audio context (lazy) ─────────────────────── */
let _audioCtx = null;
function getAudioCtx() {
  if (!_audioCtx) _audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return _audioCtx;
}

/* ─── Utility ───────────────────────────────────────── */
const $ = id => document.getElementById(id);

/* ══════════════════════════════════════════════════════════
   1. FLOATING PARTICLES
   ══════════════════════════════════════════════════════════ */
(function initParticles() {
  const canvas = $('particles-canvas');
  const ctx = canvas.getContext('2d');
  let W, H, particles = [];

  function resize() {
    W = canvas.width  = window.innerWidth;
    H = canvas.height = window.innerHeight;
  }
  window.addEventListener('resize', resize);
  resize();

  const COLORS = ['#c8b8e822', '#7c3aed11', '#b8c4cc18', '#e67e2210'];

  for (let i = 0; i < 55; i++) {
    particles.push({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      r: Math.random() * 2.5 + 0.5,
      dx: (Math.random() - 0.5) * 0.25,
      dy: -Math.random() * 0.3 - 0.08,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      alpha: Math.random() * 0.6 + 0.1,
    });
  }

  function animateParticles() {
    ctx.clearRect(0, 0, W, H);
    for (const p of particles) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = p.alpha;
      ctx.fill();
      p.x += p.dx;
      p.y += p.dy;
      if (p.y < -10)        p.y = H + 5;
      if (p.x < -10)        p.x = W + 5;
      if (p.x > W + 10)     p.x = -5;
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(animateParticles);
  }
  animateParticles();
})();

/* ══════════════════════════════════════════════════════════
   2. DEV PANEL TOGGLE
   ══════════════════════════════════════════════════════════ */
$('dev-panel-toggle').addEventListener('click', () => {
  $('dev-panel-body').classList.toggle('collapsed');
});

/* ══════════════════════════════════════════════════════════
   3. POMODORO TIMER
   ══════════════════════════════════════════════════════════ */
const Pomodoro = (() => {
  let focusMin  = 25;
  let breakMin  = 5;
  let remaining = focusMin * 60;
  let total     = focusMin * 60;
  let running   = false;
  let phase     = 'focus'; // 'focus' | 'break'
  let ticker    = null;

  const CIRCUMFERENCE = 2 * Math.PI * 50; // r=50

  const minEl    = $('pomo-minutes');
  const secEl    = $('pomo-seconds');
  const fillEl   = $('pomo-ring-fill');
  const phaseEl  = $('pomo-phase-label');
  const startBtn = $('pomo-start');
  const resetBtn = $('pomo-reset');
  const saveBtn  = $('pomo-save');
  const focusIn  = $('pomo-focus-input');
  const breakIn  = $('pomo-break-input');

  fillEl.style.strokeDasharray  = CIRCUMFERENCE;
  fillEl.style.strokeDashoffset = 0;

  function render() {
    const m = Math.floor(remaining / 60);
    const s = remaining % 60;
    minEl.textContent = String(m).padStart(2, '0');
    secEl.textContent = String(s).padStart(2, '0');

    const fraction = remaining / total;
    fillEl.style.strokeDashoffset = CIRCUMFERENCE * (1 - fraction);

    phaseEl.textContent = phase === 'focus' ? 'Focus' : 'Break';
  }

  function tick() {
    if (remaining <= 0) {
      clearInterval(ticker);
      running = false;
      startBtn.textContent = '▶ Start';
      // switch phase
      if (phase === 'focus') {
        phase = 'break';
        remaining = breakMin * 60;
        total     = breakMin * 60;
        playChime();
        showPhaseToast('Break time! Rest up. 🌙');
        window.dispatchEvent(new Event('POMODORO_TIMER'));
      } else {
        phase = 'focus';
        remaining = focusMin * 60;
        total     = focusMin * 60;
        playChime();
        showPhaseToast('Focus time! You got this. 🎃');
      }
      render();
      return;
    }
    remaining--;
    render();
  }

  startBtn.addEventListener('click', () => {
    if (running) {
      clearInterval(ticker);
      running = false;
      startBtn.textContent = '▶ Resume';
    } else {
      ticker  = setInterval(tick, 1000);
      running = true;
      startBtn.textContent = '⏸ Pause';
    }
  });

  resetBtn.addEventListener('click', () => {
    clearInterval(ticker);
    running = false;
    phase = 'focus';
    remaining = focusMin * 60;
    total     = focusMin * 60;
    startBtn.textContent = '▶ Start';
    render();
  });

  saveBtn.addEventListener('click', () => {
    const fv = parseInt(focusIn.value, 10);
    const bv = parseInt(breakIn.value, 10);
    if (fv > 0) focusMin = fv;
    if (bv > 0) breakMin = bv;

    // tell backend stub
    window.setPomodoroTime(focusMin);

    if (!running) {
      phase = 'focus';
      remaining = focusMin * 60;
      total     = focusMin * 60;
      render();
    }
    focusIn.blur(); breakIn.blur();
    pulseElement($('pomodoro-panel'));
  });

  render();
})();

/* ══════════════════════════════════════════════════════════
   4. CHATBOT
   ══════════════════════════════════════════════════════════ */
const Chatbot = (() => {
  const messagesEl = $('chatbot-messages');
  const inputEl    = $('chatbot-input');
  const sendBtn    = $('chatbot-send');
  const bodyEl     = $('chatbot-body');
  const minBtn     = $('chatbot-minimize');

  let minimized = false;

  minBtn.addEventListener('click', e => {
    e.stopPropagation();
    minimized = !minimized;
    bodyEl.classList.toggle('minimized', minimized);
    minBtn.textContent = minimized ? '+' : '−';
  });

  $('chatbot-toggle').addEventListener('click', () => {
    if (minimized) {
      minimized = false;
      bodyEl.classList.remove('minimized');
      minBtn.textContent = '−';
    }
  });

  function appendBubble(text, role) {
    const div = document.createElement('div');
    div.className = `chat-bubble ${role}`;
    div.textContent = text;
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return div;
  }

  function showTyping() {
    const div = document.createElement('div');
    div.className = 'chat-bubble typing';
    div.innerHTML = '<div class="typing-dots"><span></span><span></span><span></span></div>';
    div.id = 'typing-indicator';
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function removeTyping() {
    const el = $('typing-indicator');
    if (el) el.remove();
  }

  async function send() {
    const msg = inputEl.value.trim();
    if (!msg) return;
    inputEl.value = '';
    appendBubble(msg, 'user');
    showTyping();

    try {
      const reply = await window.getChatbotReply(msg);
      removeTyping();
      appendBubble(reply, 'bot');
    } catch (err) {
      removeTyping();
      appendBubble('👻 My spectral connection dropped. Try again!', 'bot');
    }
  }

  sendBtn.addEventListener('click', send);
  inputEl.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });
})();

/* ══════════════════════════════════════════════════════════
   5. HYDRATION REMINDER
   ══════════════════════════════════════════════════════════ */
const Hydration = (() => {
  let intervalMin = 30;

  const popup      = $('hydration-popup');
  const dismissBtn = $('hydration-dismiss');
  const saveBtn    = $('hydration-save');
  const intervalIn = $('hydration-interval');

  function show() {
    popup.classList.add('visible');
    playChime(880);
    speakText('Time to hydrate! Drink some water, your ghost buddy insists.');
  }

  function hide() {
    popup.classList.remove('visible');
  }

  dismissBtn.addEventListener('click', () => {
    hide();
    pulseElement(dismissBtn);
  });

  saveBtn.addEventListener('click', () => {
    const v = parseInt(intervalIn.value, 10);
    if (v > 0) {
      intervalMin = v;
      window.setHydrationInterval(intervalMin);
      pulseElement(saveBtn);
    }
  });

  // tap anywhere on popup (not on buttons) also dismisses
  popup.addEventListener('click', e => {
    if (e.target === popup) hide();
  });

  // Listen for the event
  window.addEventListener('HYDRATION_REMINDER', show);

  return { show };
})();

/* ══════════════════════════════════════════════════════════
   6. DROWSY STATE
   ══════════════════════════════════════════════════════════ */
const DrowsyState = (() => {
  const ghostWrap  = $('drowsy-ghost-wrap');
  const notif      = $('drowsy-notification');
  const tapBtn     = $('drowsy-tap-btn');
  const candleWrap = $('candle-wrap');

  let active = false;

  function activate() {
    if (active) return;
    active = true;

    // Dim candle
    candleWrap.classList.add('dimmed');

    // Peek ghost in
    requestAnimationFrame(() => {
      ghostWrap.classList.add('peek');
      setTimeout(() => notif.classList.add('show'), 400);
    });

    // Voice notification
    setTimeout(() => speakText('Still with me?'), 600);
  }

  function deactivate() {
    active = false;
    ghostWrap.classList.remove('peek');
    notif.classList.remove('show');
    candleWrap.classList.remove('dimmed');
  }

  tapBtn.addEventListener('click', () => {
    deactivate();
    pulseElement(tapBtn);
    playChime(660);
    speakText("Great! Keep going, you're doing amazing.");
  });

  return { activate, deactivate };
})();

/* ══════════════════════════════════════════════════════════
   7. ASLEEP / JUMP SCARE STATE
   ══════════════════════════════════════════════════════════ */
const AsleepState = (() => {
  const overlay   = $('jumpscare-overlay');
  const ghostEl   = $('jumpscare-ghost');
  const textEl    = $('jumpscare-text');
  const ghostSvg  = ghostEl.querySelector('.big-ghost-svg');
  const roaming   = $('roaming-ghost');

  let roamingTicker = null;
  let roamX = window.innerWidth  / 2;
  let roamY = window.innerHeight / 2;
  let roamDX = 1.4, roamDY = 1.0;

  function activate() {
    // Also clear drowsy state
    DrowsyState.deactivate();

    // Show overlay
    overlay.classList.add('active', 'flash');
    overlay.classList.remove('flash');
    void overlay.offsetWidth; // reflow
    overlay.classList.add('flash');

    // Animate ghost SVG in
    ghostSvg.style.width  = '0px';
    ghostSvg.style.height = '0px';
    ghostEl.style.animation = 'none';
    void ghostEl.offsetWidth;
    ghostEl.style.animation = '';

    requestAnimationFrame(() => {
      ghostSvg.style.transition = 'width 0.4s cubic-bezier(0.2,-0.1,0.4,1.4), height 0.4s cubic-bezier(0.2,-0.1,0.4,1.4)';
      ghostSvg.style.width  = '320px';
      ghostSvg.style.height = '380px';
    });

    // Animate text
    textEl.style.animation = 'none';
    void textEl.offsetWidth;
    textEl.style.animation = '';

    // Scream sound
    setTimeout(playScream, 200);

    // Voice wake-up
    setTimeout(() => speakText('WAKE UP! Wake up right now! You fell asleep!'), 400);

    // After 2.6 s shrink to roaming ghost
    setTimeout(() => {
      overlay.classList.remove('active');
      startRoaming();
    }, 2600);
  }

  function startRoaming() {
    roamX = window.innerWidth  / 2 - 40;
    roamY = window.innerHeight / 2 - 48;
    roaming.style.left = roamX + 'px';
    roaming.style.top  = roamY + 'px';
    roaming.classList.add('visible');

    clearInterval(roamingTicker);
    roamingTicker = setInterval(roamStep, 16);
  }

  function roamStep() {
    const W = window.innerWidth, H = window.innerHeight;
    roamX += roamDX;
    roamY += roamDY;
    if (roamX < 0 || roamX > W - 100) roamDX *= -1;
    if (roamY < 0 || roamY > H - 120) roamDY *= -1;
    roaming.style.left = roamX + 'px';
    roaming.style.top  = roamY + 'px';
  }

  roaming.addEventListener('click', () => {
    clearInterval(roamingTicker);
    roaming.classList.remove('visible');
    playChime(880);
    speakText("You're awake! Welcome back. Time to focus!");
  });

  return { activate };
})();

/* ══════════════════════════════════════════════════════════
   8. STATE CHANGE HANDLER (called by backend / test panel)
   ══════════════════════════════════════════════════════════ */
window.onStateChange = function(state) {
  if (state === 'DROWSY') {
    DrowsyState.activate();
  } else if (state === 'ASLEEP') {
    AsleepState.activate();
  }
};

/* ══════════════════════════════════════════════════════════
   9. AUDIO HELPERS
   ══════════════════════════════════════════════════════════ */
function playChime(freq = 528) {
  try {
    const ctx  = getAudioCtx();
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = freq;
    osc.type = 'sine';
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.2);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 1.2);
  } catch (_) {}
}

function playScream() {
  try {
    const ctx      = getAudioCtx();
    const bufLen   = ctx.sampleRate * 1.8;
    const buffer   = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data     = buffer.getChannelData(0);

    // Synthesise a harsh rising shriek with noise
    for (let i = 0; i < bufLen; i++) {
      const t       = i / ctx.sampleRate;
      const noise   = (Math.random() * 2 - 1) * 0.4;
      const freq1   = 300 + t * 900;
      const freq2   = 500 + t * 1400;
      const shriek  = Math.sin(2 * Math.PI * freq1 * t) * 0.3
                    + Math.sin(2 * Math.PI * freq2 * t) * 0.25;
      const env     = t < 0.05 ? t / 0.05 : Math.max(0, 1 - (t - 0.05) / 1.75);
      data[i] = (noise + shriek) * env * 0.7;
    }

    const src  = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buffer;
    src.connect(gain);
    gain.connect(ctx.destination);
    gain.gain.value = 0.9;
    src.start();
  } catch (_) {}
}

function speakText(text) {
  try {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.rate   = 0.95;
    utt.pitch  = 0.85;
    utt.volume = 1.0;
    // try to pick a creepy/low voice if available
    const voices = window.speechSynthesis.getVoices();
    const lowVoice = voices.find(v => /english/i.test(v.lang) && /male|david|mark/i.test(v.name));
    if (lowVoice) utt.voice = lowVoice;
    window.speechSynthesis.speak(utt);
  } catch (_) {}
}

/* ══════════════════════════════════════════════════════════
   10. PHASE TOAST (small centre-top notification)
   ══════════════════════════════════════════════════════════ */
function showPhaseToast(msg) {
  const el = document.createElement('div');
  el.textContent = msg;
  Object.assign(el.style, {
    position:     'fixed',
    top:          '24px',
    left:         '50%',
    transform:    'translateX(-50%) translateY(-10px)',
    background:   'linear-gradient(135deg, #2e2e3a, #1a1a26)',
    border:       '1px solid #5a3a7a',
    borderRadius: '14px',
    padding:      '10px 22px',
    color:        '#e8e0f0',
    fontSize:     '0.82rem',
    fontWeight:   '600',
    boxShadow:    '0 4px 20px #0008, 0 0 20px #7c3aed33',
    zIndex:       '300',
    transition:   'opacity 0.4s, transform 0.4s',
    opacity:      '0',
    letterSpacing:'0.04em',
  });
  document.body.appendChild(el);
  requestAnimationFrame(() => {
    el.style.opacity   = '1';
    el.style.transform = 'translateX(-50%) translateY(0)';
  });
  setTimeout(() => {
    el.style.opacity   = '0';
    el.style.transform = 'translateX(-50%) translateY(-10px)';
    setTimeout(() => el.remove(), 400);
  }, 2800);
}

/* ══════════════════════════════════════════════════════════
   11. UTILITY — pulse a DOM element briefly
   ══════════════════════════════════════════════════════════ */
function pulseElement(el) {
  el.style.transition = 'transform 0.15s';
  el.style.transform  = 'scale(1.08)';
  setTimeout(() => { el.style.transform = 'scale(1)'; }, 160);
}

/* ══════════════════════════════════════════════════════════
   12. BACKEND STUBS
       Replace bodies with real imports / calls when
       the backend module is ready.
   ══════════════════════════════════════════════════════════ */

/**
 * getChatbotReply(message) → Promise<string>
 * Replace with: return realBackend.getChatbotReply(message);
 */
window.getChatbotReply = async function(message) {
  // Stub: simulate a brief network delay, then echo a spooky reply.
  await new Promise(r => setTimeout(r, 900 + Math.random() * 600));
  const replies = [
    `👻 You said: "${message}". Spooky stuff indeed!`,
    `🎃 Interesting question! The spirits say… focus harder.`,
    `🕯️ "${message}" — the candle flickers as I ponder this.`,
    `🦇 My ghostly knowledge tells me: ${message.length > 20 ? 'that is a very deep question.' : 'keep studying!'}`,
    `💀 The answer is hidden in the fog of knowledge. Keep reading!`,
    `🌙 By the light of the harvest moon — great question! Let's explore it together.`,
  ];
  return replies[Math.floor(Math.random() * replies.length)];
};

/**
 * setPomodoroTime(minutes)
 * Replace with: realBackend.setPomodoroTime(minutes);
 */
window.setPomodoroTime = function(minutes) {
  console.log('[Backend stub] setPomodoroTime:', minutes);
};

/**
 * setHydrationInterval(minutes)
 * Replace with: realBackend.setHydrationInterval(minutes);
 */
window.setHydrationInterval = function(minutes) {
  console.log('[Backend stub] setHydrationInterval:', minutes);
};

/* ══════════════════════════════════════════════════════════
   13. EVENT LISTENERS FOR BACKEND EVENTS
   ══════════════════════════════════════════════════════════ */

// POMODORO_TIMER fires when focus session ends (backend-triggered)
window.addEventListener('POMODORO_TIMER', () => {
  showPhaseToast('⏱ Pomodoro fired by backend!');
});

// HYDRATION_REMINDER fires when it's time to drink water
window.addEventListener('HYDRATION_REMINDER', () => {
  Hydration.show();
});

/* ══════════════════════════════════════════════════════════
   14. INIT — voices need a user gesture to load
   ══════════════════════════════════════════════════════════ */
window.addEventListener('load', () => {
  // Warm up speech voices
  if (window.speechSynthesis) {
    window.speechSynthesis.getVoices();
    window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
  }
});
