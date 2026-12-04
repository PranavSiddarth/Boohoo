// ══════════════════════════════════════════════════════════
//  src/backend/backend.js  (Owner: Sid — Backend)
//  Connects detection + timers to the frontend contract.
// ══════════════════════════════════════════════════════════

'use strict';

import { createDetectionEngine, CONFIG } from './detection.js';
import { createTimers } from './timers.js';

export function initStudyBackend({ videoEl, onTelemetry, onPomodoroTick, onPhaseSwitch, onHydration }) {
  const timers = createTimers({ onPomodoroTick, onPhaseSwitch, onHydration });

  const detection = createDetectionEngine({
    videoEl,
    isBreakActive: timers.isBreakActive,
    onTelemetry,
    onStateChange: (state) => {
      if (typeof window.onStateChange === 'function') {
        window.onStateChange(state);
      }
    },
  });

  // Expose clean global contract for frontend & DevTools testing
  window.StudyBackend = {
    config: CONFIG,
    calibrate: (cbs) => {
      timers.setCalibrating(true);
      return detection.calibrate(cbs).finally(() => timers.setCalibrating(false));
    },
    stop: () => detection.stop(),
    rearm: () => detection.rearm(),
    togglePomodoro: () => timers.togglePomodoro(),
    resetPomodoro: () => timers.resetPomodoro(),
    setPomodoroTime: (f, b) => timers.setPomodoroTime(f, b),
    setHydrationInterval: (m) => timers.setHydrationInterval(m),
    testHydration: () => timers.triggerHydration(),
    toggleBreak: () => timers.switchPhase(),
    forceState(state) {
      if ((state === 'DROWSY' || state === 'ASLEEP') && typeof window.onStateChange === 'function') {
        window.onStateChange(state);
      }
    },
  };

  return window.StudyBackend;
}
