// ══════════════════════════════════════════════════════════
//  KIROWEEN STUDY COMPANION — timers.js
//  Hydration timer + Pomodoro break-detection bridge.
//  This is an ES module; imported by backend.js.
// ══════════════════════════════════════════════════════════

'use strict';

/* ─── Internal state ──────────────────────────────────── */
let _hydrationTimer   = null;   // setInterval handle
let _hydrationMinutes = 60;     // last set value
let _calibrating      = false;  // set by backend.js during overlay
let _onBreakCallback  = null;   // called when break state changes
let _breakActive      = false;

// Stored pomodoro settings (read by detection.js / break logic)
let _pomodoroFocusMin = 25;
let _pomodoroBreakMin = 5;

/* ─── Public: suppress hydration during calibration ───── */
export function setCalibrating(flag) {
  _calibrating = flag;
}

/* ─── Public: Pomodoro settings storage ────────────────── */
export function setPomodoroSettings(focusMin, breakMin) {
  if (focusMin > 0) _pomodoroFocusMin = focusMin;
  if (breakMin > 0) _pomodoroBreakMin = breakMin;
  console.log(`[Timers] Pomodoro settings stored: focus=${_pomodoroFocusMin}m break=${_pomodoroBreakMin}m`);
}

export function getPomodoroBreakMin() {
  return _pomodoroBreakMin;
}

/* ─── Public: Hydration timer ──────────────────────────── */
export function setHydrationInterval(minutes) {
  const mins = parseFloat(minutes);
  if (!mins || mins <= 0 || isNaN(mins)) {
    console.warn('[Timers] setHydrationInterval: invalid value', minutes);
    return;
  }
  _hydrationMinutes = mins;

  // Cancel existing timer
  if (_hydrationTimer !== null) {
    clearInterval(_hydrationTimer);
    _hydrationTimer = null;
  }

  // Start new repeating timer
  _hydrationTimer = setInterval(() => {
    if (_calibrating) {
      console.log('[Timers] Hydration reminder suppressed (calibration in progress)');
      return;
    }
    console.log('[Timers] Dispatching HYDRATION_REMINDER');
    window.dispatchEvent(new Event('HYDRATION_REMINDER'));
  }, mins * 60 * 1000);

  console.log(`[Timers] Hydration timer set to ${mins} minute(s)`);
}

export function stopHydrationTimer() {
  if (_hydrationTimer !== null) {
    clearInterval(_hydrationTimer);
    _hydrationTimer = null;
  }
}

/* ─── Public: Break detection ──────────────────────────── */
// breakCallback(isOnBreak: boolean)  — called whenever break state changes
export function setupBreakDetection(breakCallback) {
  _onBreakCallback = breakCallback;

  // PRIMARY: MutationObserver on #pomo-phase-label
  const phaseLabel = document.getElementById('pomo-phase-label');

  if (!phaseLabel) {
    console.warn('[Timers] #pomo-phase-label not found — using POMODORO_TIMER event fallback only');
  } else {
    const observer = new MutationObserver(() => {
      const text = phaseLabel.textContent.trim();
      const onBreak = text === 'Break';
      if (onBreak !== _breakActive) {
        _breakActive = onBreak;
        console.log(`[Timers] Phase label changed → "${text}" → break=${onBreak}`);
        _onBreakCallback && _onBreakCallback(_breakActive);
      }
    });
    observer.observe(phaseLabel, { childList: true, characterData: true, subtree: true });

    // Check initial state
    const initText = phaseLabel.textContent.trim();
    _breakActive = initText === 'Break';
  }

  // SECONDARY: Listen to POMODORO_TIMER event (fires at focus→break transition)
  // The label observer handles the precise timing; this is an immediate signal.
  let _breakFallbackTimer = null;

  window.addEventListener('POMODORO_TIMER', () => {
    console.log('[Timers] POMODORO_TIMER event received — break started');

    // Immediately mark break
    if (!_breakActive) {
      _breakActive = true;
      _onBreakCallback && _onBreakCallback(true);
    }

    // FALLBACK: if the label is missing, use a timer to end suppression
    if (!phaseLabel) {
      if (_breakFallbackTimer) clearTimeout(_breakFallbackTimer);
      const breakMin = _pomodoroBreakMin;
      if (breakMin > 0) {
        console.log(`[Timers] Fallback: suppressing for ${breakMin} minute(s)`);
        _breakFallbackTimer = setTimeout(() => {
          _breakActive = false;
          _onBreakCallback && _onBreakCallback(false);
          console.log('[Timers] Fallback break timer expired — resuming evaluation');
        }, breakMin * 60 * 1000);
      } else {
        console.warn('[Timers] No break duration available — cannot auto-resume evaluation');
      }
    }
  });
}

export function isBreakActive() {
  return _breakActive;
}

/* ─── Init: read hydration interval from DOM ───────────── */
export function initHydrationFromDOM() {
  const el = document.getElementById('hydration-interval');
  if (el) {
    const v = parseFloat(el.value);
    if (v > 0) {
      setHydrationInterval(v);
      return;
    }
  } else {
    console.warn('[Timers] #hydration-interval not found — defaulting to 60 minutes');
  }
  setHydrationInterval(60);
}
