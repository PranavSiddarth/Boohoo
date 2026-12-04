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
$('btn-hydra-ok').addEventListener('click', () => $('hydration-dropdown').classList.remove('visible'));

$('btn-drowsy-ok').addEventListener('click', () => {
  $('drowsy-peek-wrap').classList.remove('peek');
  window.desktopBridge?.sendToMain({ type: 'drowsy-dismissed' });
});

let roamTicker = null, rx = 200, ry = 200, rdx = 2.4, rdy = 1.7;
function startRoam() {
  const el = $('roaming-ghost');
  rx = window.innerWidth / 2 - 80; ry = window.innerHeight / 2 - 60;
  el.style.left = rx + 'px'; el.style.top = ry + 'px'; el.classList.add('visible');
  clearInterval(roamTicker);
  roamTicker = setInterval(() => {
    rx += rdx; ry += rdy;
    if (rx < 10 || rx > window.innerWidth - 210) rdx *= -1;
    if (ry < 10 || ry > window.innerHeight - 110) rdy *= -1;
    el.style.left = rx + 'px'; el.style.top = ry + 'px';
  }, 16);
}

$('roaming-ghost').addEventListener('click', () => {
  clearInterval(roamTicker);
  $('roaming-ghost').classList.remove('visible');
  window.desktopBridge?.sendToMain({ type: 'asleep-dismissed' });
});

window.desktopBridge?.onFromMain((msg) => {
  if (msg.type === 'pomo-visibility') {
    $('pomo-overlay').classList.toggle('hidden-completely', !msg.visible);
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
    setTimeout(() => { ov.classList.remove('active'); startRoam(); }, 2400);
  }
});
