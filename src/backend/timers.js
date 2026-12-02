// ══════════════════════════════════════════════════════════
//  src/backend/timers.js  (Owner: Sid — Backend)
//  Pomodoro focus/break timer + hourly hydration reminder.
// ══════════════════════════════════════════════════════════

'use strict';

export function createTimers({ onPomodoroTick, onPhaseSwitch, onHydration }) {
  let focusMin = 25;
  let breakMin = 5;
  let remaining = focusMin * 60;
  let total = focusMin * 60;
  let running = false;
  let phase = 'Focus'; // 'Focus' | 'Break'
  let ticker = null;

  let hydrationMin = 60;
  let hydrationTimer = null;
  let calibrating = false;

  function emitState() {
    const m = String(Math.floor(remaining / 60)).padStart(2, '0');
    const s = String(remaining % 60).padStart(2, '0');
    const pct = total > 0 ? Math.max(0, Math.min(100, (remaining / total) * 100)) : 0;
    onPomodoroTick && onPomodoroTick({ time: `${m}:${s}`, phase, pct, running });
  }

  function switchPhase() {
    if (phase === 'Focus') {
      phase = 'Break';
      remaining = breakMin * 60;
      total = breakMin * 60;
      console.log(`[Backend/Timers] Break started (${breakMin}m)`);
    } else {
      phase = 'Focus';
      remaining = focusMin * 60;
      total = focusMin * 60;
      console.log(`[Backend/Timers] Focus started (${focusMin}m)`);
    }
    onPhaseSwitch && onPhaseSwitch(phase, phase === 'Break' ? breakMin : focusMin);
    emitState();
  }

  function togglePomodoro() {
    if (running) {
      clearInterval(ticker);
      running = false;
    } else {
      ticker = setInterval(() => {
        if (remaining <= 0) { switchPhase(); return; }
        remaining--;
        emitState();
      }, 1000);
      running = true;
    }
    emitState();
  }

  function resetPomodoro() {
    clearInterval(ticker);
    running = false;
    phase = 'Focus';
    remaining = focusMin * 60;
    total = focusMin * 60;
    emitState();
  }

  function setPomodoroTime(fMin, bMin) {
    const f = parseInt(fMin, 10);
    const b = parseInt(bMin, 10);
    if (f > 0) focusMin = f;
    if (b > 0) breakMin = b;
    if (!running) {
      phase = 'Focus';
      remaining = focusMin * 60;
      total = focusMin * 60;
      emitState();
    }
    console.log(`[Backend/Timers] Pomodoro set: focus=${focusMin}m break=${breakMin}m`);
  }

  function triggerHydration() {
    if (calibrating) return;
    console.log('[Backend/Timers] Hydration reminder fired');
    onHydration && onHydration();
  }

  function setHydrationInterval(mins) {
    const v = parseInt(mins, 10);
    if (!v || v <= 0) return;
    hydrationMin = v;
    if (hydrationTimer) clearInterval(hydrationTimer);
    hydrationTimer = setInterval(triggerHydration, hydrationMin * 60 * 1000);
    console.log(`[Backend/Timers] Hydration interval set to ${hydrationMin}m`);
  }

  emitState();
  setHydrationInterval(60);

  return {
    togglePomodoro,
    resetPomodoro,
    setPomodoroTime,
    setHydrationInterval,
    triggerHydration,
    switchPhase,
    isBreakActive: () => phase === 'Break',
    setCalibrating: (f) => { calibrating = !!f; },
  };
}
