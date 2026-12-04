// ══════════════════════════════════════════════════════════
//  src/frontend/overlay.js  (Owner: Anu — Frontend)
//  Transparent desktop overlay interactions & roaming ghost.
// ══════════════════════════════════════════════════════════

'use strict';

const $ = id => document.getElementById(id);

document.querySelectorAll('.interactive').forEach(el => {
  el.addEventListener('mouseenter', () => window.desktopBridge?.setOverlayIgnoreMouse(false));
  el.addEventListener('mouseleave', () => window.desktopBridge?.setOverlayIgnoreMouse(true));
});

$('btn-play').addEventListener('click', () => window.desktopBridge?.sendToMain({ type: 'pomo-toggle' }));
$('btn-open-app').addEventListener('click', () => window.desktopBridge?.showMain());
$('btn-collapse').addEventListener('click', () => $('pomo-overlay').classList.add('collapsed'));
$('btn-expand').addEventListener('click', () => $('pomo-overlay').classList.remove('collapsed'));

function closePomoOverlay() {
  $('pomo-overlay').classList.add('hidden-completely');
  window.desktopBridge?.setOverlayIgnoreMouse(true);
  window.desktopBridge?.sendToMain({ type: 'pomo-visibility-sync', visible: false });
}
$('btn-close-pomo').addEventListener('click', closePomoOverlay);
$('btn-close-pomo-pill').addEventListener('click', closePomoOverlay);

$('btn-hydra-ok').addEventListener('click', () => {
  $('hydration-dropdown').classList.remove('visible');
  window.desktopBridge?.setOverlayIgnoreMouse(true);
});

function dismissDrowsy() {
  $('drowsy-peek-wrap').classList.remove('peek');
  window.desktopBridge?.setOverlayIgnoreMouse(true);
  window.desktopBridge?.sendToMain({ type: 'drowsy-dismissed' });
}
$('btn-drowsy-ok').addEventListener('click', (e) => { e.stopPropagation(); dismissDrowsy(); });
$('drowsy-peek-wrap').addEventListener('click', dismissDrowsy);

let roamTicker = null;
let jumpscareTimer = null;
let rx = 200, ry = 200, rvx = 0, rvy = 0;
let targetX = 400, targetY = 300, nextRetargetAt = 0;

function pickRandomTarget() {
  const padX = 220, padY = 130;
  const maxX = Math.max(80, window.innerWidth - padX);
  const maxY = Math.max(80, window.innerHeight - padY);
  targetX = 30 + Math.random() * maxX;
  targetY = 30 + Math.random() * maxY;
  nextRetargetAt = Date.now() + 900 + Math.random() * 1600;
}

function startRoam() {
  const el = $('roaming-ghost');
  rx = window.innerWidth / 2 - 80;
  ry = window.innerHeight / 2 - 60;
  rvx = (Math.random() - 0.5) * 6;
  rvy = (Math.random() - 0.5) * 6;
  pickRandomTarget();
  el.style.left = rx + 'px';
  el.style.top = ry + 'px';
  el.classList.add('visible');

  clearInterval(roamTicker);
  roamTicker = setInterval(() => {
    const now = Date.now();
    const dx = targetX - rx;
    const dy = targetY - ry;
    const dist = Math.hypot(dx, dy);

    // Pick a fresh random waypoint if close or timer elapsed
    if (dist < 45 || now >= nextRetargetAt) {
      pickRandomTarget();
    }

    // Smooth steering toward random waypoint + gentle playful wobble
    const speed = 3.2;
    const desiredVx = (dx / Math.max(1, dist)) * speed;
    const desiredVy = (dy / Math.max(1, dist)) * speed;
    rvx += (desiredVx - rvx) * 0.055 + (Math.random() - 0.5) * 0.25;
    rvy += (desiredVy - rvy) * 0.055 + (Math.random() - 0.5) * 0.25;

    // Clamp max speed
    const curSpd = Math.hypot(rvx, rvy);
    if (curSpd > 4.4) { rvx = (rvx / curSpd) * 4.4; rvy = (rvy / curSpd) * 4.4; }

    rx += rvx;
    ry += rvy;

    // Softly keep inside viewport
    const maxX = Math.max(20, window.innerWidth - 210);
    const maxY = Math.max(20, window.innerHeight - 115);
    if (rx < 10) { rx = 10; rvx = Math.abs(rvx); pickRandomTarget(); }
    if (rx > maxX) { rx = maxX; rvx = -Math.abs(rvx); pickRandomTarget(); }
    if (ry < 10) { ry = 10; rvy = Math.abs(rvy); pickRandomTarget(); }
    if (ry > maxY) { ry = maxY; rvy = -Math.abs(rvy); pickRandomTarget(); }

    el.style.left = rx + 'px';
    el.style.top = ry + 'px';
  }, 16);
}

function dismissAsleep() {
  clearTimeout(jumpscareTimer);
  jumpscareTimer = null;
  clearInterval(roamTicker);
  roamTicker = null;
  $('jumpscare-overlay').classList.remove('active');
  $('roaming-ghost').classList.remove('visible');
  window.desktopBridge?.setOverlayIgnoreMouse(true);
  window.desktopBridge?.sendToMain({ type: 'asleep-dismissed' });
}

$('roaming-ghost').addEventListener('click', dismissAsleep);
$('jumpscare-overlay').addEventListener('click', dismissAsleep);

window.desktopBridge?.onFromMain((msg) => {
  if (msg.type === 'pomo-visibility') {
    $('pomo-overlay').classList.toggle('hidden-completely', !msg.visible);
    if (!msg.visible) window.desktopBridge?.setOverlayIgnoreMouse(true);
  } else if (msg.type === 'opacity') {
    document.documentElement.style.setProperty('--overlay-opacity', (msg.value / 100).toFixed(2));
  } else if (msg.type === 'pomo-state') {
    $('pomo-time').textContent = msg.time;
    $('pomo-pill-time').textContent = msg.time;
    $('pomo-phase').textContent = msg.phase;
    $('pomo-phase').classList.toggle('break', msg.phase === 'Break');
    $('pomo-fill').style.height = msg.pct + '%';
    $('btn-play').textContent = msg.running ? '⏸' : '▶';
  } else if (msg.type === 'hydration') {
    $('hydration-dropdown').classList.add('visible');
  } else if (msg.type === 'drowsy') {
    $('drowsy-peek-wrap').classList.add('peek');
  } else if (msg.type === 'asleep') {
    $('drowsy-peek-wrap').classList.remove('peek');
    const ov = $('jumpscare-overlay');
    ov.classList.add('active');
    clearTimeout(jumpscareTimer);
    jumpscareTimer = setTimeout(() => { ov.classList.remove('active'); startRoam(); }, 4500);
  }
});
