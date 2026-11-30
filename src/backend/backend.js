// ══════════════════════════════════════════════════════════
//  KIROWEEN STUDY COMPANION — backend.js
//  Main entry point (ES module). Imports detection, chatbot
//  and timers; wires everything to the frontend contract.
// ══════════════════════════════════════════════════════════

'use strict';

import {
  startDetection,
  stopDetection,
  recalibrate      as _recalibrate,
  setDebug,
  showCalibrationOverlay,
  getInternalState,
  loadModels       as _loadModels,
  setRunning       as _setRunning,
  CONFIG as DETECTION_CONFIG,
} from './detection.js';

import {
  getChatbotReply  as _getChatbotReply,
  enableScreenContext as _enableScreenContext,
  injectScreenShareButton,
} from './chatbot.js';

import {
  setHydrationInterval as _setHydrationInterval,
  setPomodoroSettings,
  initHydrationFromDOM,
  setupBreakDetection,
  stopHydrationTimer,
  setCalibrating,
} from './timers.js';

// ══════════════════════════════════════════════════════════
//  window.StudyBackend — public surface
// ══════════════════════════════════════════════════════════

window.StudyBackend = {

  /** Starts background tracking (called automatically on page load). */
  start() {
    _boot();
  },

  /** Stops tracking and all timers. */
  stop() {
    stopDetection();
    stopHydrationTimer();
    console.log('[Backend] Stopped');
  },

  /** Shows calibration overlay and re-runs calibration. */
  recalibrate() {
    _recalibrate();
  },

  /**
   * Forces a state change for quick testing.
   * forceState("DROWSY") or forceState("ASLEEP")
   */
  forceState(state) {
    if (state !== 'DROWSY' && state !== 'ASLEEP') {
      console.warn('[Backend] forceState: only "DROWSY" and "ASLEEP" are valid');
      return;
    }
    if (typeof window.onStateChange === 'function') {
      window.onStateChange(state);
    }
  },

  /**
   * debug(true) toggles the corner debug overlay (Shift+D also works).
   */
  debug(enabled) {
    setDebug(!!enabled);
  },

  /**
   * enableScreenContext(true/false) — turns screen sharing on/off.
   * Returns a Promise.
   */
  enableScreenContext(enabled) {
    return _enableScreenContext(!!enabled);
  },

  /**
   * config — every tunable number. Modify DETECTION_CONFIG at runtime.
   * Example: StudyBackend.config.asleepEyesClosedSeconds = 5
   */
  config: DETECTION_CONFIG,
};

// ══════════════════════════════════════════════════════════
//  window.getChatbotReply — override the stub in app.js
// ══════════════════════════════════════════════════════════

window.getChatbotReply = async function getChatbotReply(message) {
  try {
    return await _getChatbotReply(message);
  } catch (err) {
    // Must never throw per spec
    console.error('[Backend] getChatbotReply error (should not reach here):', err);
    return "👻 Something went bump in the night. Try again!";
  }
};

// ══════════════════════════════════════════════════════════
//  window.setPomodoroTime — override the stub in app.js
// ══════════════════════════════════════════════════════════

window.setPomodoroTime = function setPomodoroTime(focusMinutes, breakMinutes) {
  const f = parseFloat(focusMinutes);
  const b = parseFloat(breakMinutes);
  setPomodoroSettings(
    isFinite(f) && f > 0 ? f : 0,
    isFinite(b) && b > 0 ? b : 0
  );
  console.log(`[Backend] setPomodoroTime focus=${focusMinutes} break=${breakMinutes}`);
};

// ══════════════════════════════════════════════════════════
//  window.setHydrationInterval — override the stub in app.js
// ══════════════════════════════════════════════════════════

window.setHydrationInterval = function setHydrationInterval(minutes) {
  _setHydrationInterval(minutes);
};

// ══════════════════════════════════════════════════════════
//  Keyboard shortcut: Shift+D toggles debug overlay
// ══════════════════════════════════════════════════════════

let _debugOn = false;
document.addEventListener('keydown', e => {
  if (e.shiftKey && e.key === 'D') {
    _debugOn = !_debugOn;
    setDebug(_debugOn);
    console.log(`[Backend] Debug overlay ${_debugOn ? 'ON' : 'OFF'}`);
  }
});

// ══════════════════════════════════════════════════════════
//  Boot sequence
// ══════════════════════════════════════════════════════════

let _booted = false;

async function _boot() {
  if (_booted) return;
  _booted = true;

  console.log('[Backend] 🎃 Kiroween Study Companion backend starting…');

  // 1. Inject screen-share button into chatbot row
  injectScreenShareButton();

  // 2. Wire break detection (timers module) → detection suppression
  setupBreakDetection(isOnBreak => {
    console.log(`[Backend] Break state changed → ${isOnBreak ? 'ON BREAK' : 'FOCUS'}`);
  });

  // 3. Start hydration timer from DOM default
  initHydrationFromDOM();

  // 4. Load MediaPipe models in the background — the frame loop does NOT start yet.
  //    startDetection() will be called after the camera is open (inside onBegin).
  let _modelsReady = false;
  let _modelsPromise = null;

  _modelsPromise = (async () => {
    try {
      // Import and initialise landmarkers without starting the frame loop.
      // We call the internal loader directly; startDetection() starts the loop later.
      await _loadModels();
      _modelsReady = true;
      console.log('[Backend] MediaPipe models ready');
    } catch (err) {
      console.error('[Backend] MediaPipe model load failed:', err);
      _modelsReady = true; // let boot continue; camera-less graceful mode
    }
  })();

  // 5. Show calibration overlay.
  //    onBegin  → camera is now open; wait for models then start loop in CALIBRATING state.
  //    onDismiss → calibration done; switch state to RUNNING so the loop evaluates frames.
  setCalibrating(true);
  showCalibrationOverlay(
    // onBegin: user clicked Begin, camera permission granted
    async () => {
      setCalibrating(true);
      if (!_modelsReady) {
        console.log('[Backend] Waiting for MediaPipe models…');
        await _modelsPromise;
      }
      // Now start the detection loop (sets state to RUNNING internally,
      // but we immediately override to CALIBRATING so the loop collects
      // samples without evaluating drowsy/asleep).
      await startDetection(state => {
        console.log(`[Backend] State change: ${state}`);
      });
    },
    // onDismiss: calibration finished or user clicked Skip
    () => {
      setCalibrating(false);
      // This is the critical step: tell the detection loop it can now evaluate.
      _setRunning();
      console.log('[Backend] Calibration overlay dismissed — backend fully active');
    }
  );
}

// ══════════════════════════════════════════════════════════
//  Auto-init on page load
// ══════════════════════════════════════════════════════════

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', _boot);
} else {
  // DOM already ready (module scripts run deferred anyway)
  _boot();
}
