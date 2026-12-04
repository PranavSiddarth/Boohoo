// ══════════════════════════════════════════════════════════
//  src/backend/timers.test.js
//  Unit tests for Pomodoro and hydration timers
// ══════════════════════════════════════════════════════════

'use strict';

import { describe, it, beforeEach, afterEach } from 'node:test';
import { strictEqual, deepStrictEqual, ok } from 'node:assert';
import { createTimers } from './timers.js';

// Fake timer infrastructure
let fakeIntervals = [];
let fakeClearedIds = [];
let originalSetInterval;
let originalClearInterval;

// Store original timer functions
originalSetInterval = global.setInterval;
originalClearInterval = global.clearInterval;

// ── Task 2: Fake timer replacement functions ─────────────────────────────────

let nextId = 1;

/**
 * Patches globalThis.setInterval and globalThis.clearInterval with fakes.
 * Resets all tracking state so each test starts clean.
 * Requirements: 1.4, 1.5, 1.6, 1.7
 */
function installFakeTimers() {
  fakeIntervals  = [];
  fakeClearedIds = [];
  nextId         = 1;

  globalThis.setInterval = (cb, ms) => {
    const id = nextId++;
    fakeIntervals.push({ id, callback: cb, interval: ms });
    return id;
  };

  globalThis.clearInterval = (id) => {
    fakeClearedIds.push(id);
    fakeIntervals = fakeIntervals.filter(t => t.id !== id);
  };
}

/**
 * Restores the original globalThis.setInterval and globalThis.clearInterval.
 * Requirements: 1.4, 1.5
 */
function restoreRealTimers() {
  globalThis.setInterval   = originalSetInterval;
  globalThis.clearInterval = originalClearInterval;
}

/**
 * Returns the most recently captured fake interval entry.
 * Requirements: 1.6
 */
function lastCaptured() {
  return fakeIntervals.at(-1);
}

/**
 * Invokes entry.callback n times, simulating n ticks of an interval.
 * Requirements: 1.7
 */
function tick(entry, n = 1) {
  for (let i = 0; i < n; i++) {
    entry.callback();
  }
}

// ── Task 3: Test lifecycle hooks ─────────────────────────────────────────────

/**
 * Install fake timers before each test to ensure clean state.
 * Requirements: 1.8
 */
beforeEach(() => {
  installFakeTimers();
});

/**
 * Restore real timers after each test to avoid side effects.
 * Requirements: 1.9
 */
afterEach(() => {
  restoreRealTimers();
});

// ── Task 4: Spy function factory ──────────────────────────────────────────────

/**
 * Creates a spy function that tracks invocation count and captures arguments.
 * Returns a function with:
 * - `calls` property (number): increments on each invocation
 * - `lastArgs` property (array): stores the most recent arguments
 * Requirements: 16.1, 16.2, 16.3
 */
function makeSpy() {
  const spy = (...args) => {
    spy.calls++;
    spy.lastArgs = args;
  };
  spy.calls = 0;
  spy.lastArgs = undefined;
  return spy;
}

// ══════════════════════════════════════════════════════════════════════════════
// TEST SUITES
// ══════════════════════════════════════════════════════════════════════════════

// ── Task 5: Test construction-time hydration timer capture ───────────────────

describe('createTimers construction', () => {
  it('captures exactly one setInterval on creation', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Call createTimers with spy callbacks
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Assert exactly one setInterval was captured (the construction-time hydration timer)
    strictEqual(fakeIntervals.length, 1, 'Should capture exactly one setInterval on creation');

    // Assert captured interval is 60 * 60 * 1000 milliseconds (60 minutes)
    const captured = fakeIntervals[0];
    strictEqual(captured.interval, 60 * 60 * 1000, 'Hydration timer should be set to 60 minutes');
  });
});

// ── Task 6.1: Test togglePomodoro starts timer ────────────────────────────────

describe('togglePomodoro', () => {
  it('starts the timer, capturing a new setInterval', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Call createTimers with spy callbacks
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Assert we have exactly one interval (hydration timer from construction)
    strictEqual(fakeIntervals.length, 1, 'Should have hydration timer only before toggle');

    // Call togglePomodoro to start the timer
    tm.togglePomodoro();

    // Assert we now have exactly two intervals (hydration + pomodoro)
    // Validates: Requirements 3.1
    strictEqual(fakeIntervals.length, 2, 'Should have both hydration and pomodoro timers after toggle');

    // Assert the new interval (pomodoro) is 1000ms (1 second)
    // Validates: Requirements 3.2
    const pomodoroTimer = fakeIntervals[1];
    strictEqual(pomodoroTimer.interval, 1000, 'Pomodoro timer should tick every 1000ms');
  });

  it('stops the timer, calling clearInterval', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Call createTimers with spy callbacks
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Call togglePomodoro to start the timer
    tm.togglePomodoro();

    // Capture the pomodoro interval id (second entry in fakeIntervals)
    const pomodoroTimer = fakeIntervals[1];
    const pomodoroId = pomodoroTimer.id;

    // Call togglePomodoro again to stop
    tm.togglePomodoro();

    // Assert fakeClearedIds contains the pomodoro timer id
    // Validates: Requirements 3.3
    ok(fakeClearedIds.includes(pomodoroId), 'fakeClearedIds should contain the pomodoro timer id');

    // Assert fakeIntervals no longer contains the pomodoro entry
    // Validates: Requirements 3.4
    const stillExists = fakeIntervals.some(t => t.id === pomodoroId);
    strictEqual(stillExists, false, 'fakeIntervals should not contain the pomodoro timer after stopping');
  });
});

// ── Task 8.1: Test Pomodoro countdown ─────────────────────────────────────────

describe('Pomodoro countdown', () => {
  it('counts down one second per tick', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Call createTimers with spy callbacks
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Set focus/break duration to 1 minute each
    tm.setPomodoroTime(1, 1);

    // Start timer
    tm.togglePomodoro();

    // Capture pomodoro interval (second entry in fakeIntervals)
    const pomodoroTimer = fakeIntervals[1];

    // Tick once and check time changed from "01:00" to "00:59"
    // Validates: Requirements 4.1, 4.2
    tick(pomodoroTimer, 1);
    strictEqual(onTick.lastArgs[0].time, '00:59', 'Time should be 00:59 after first tick');

    // Tick again and check time changed to "00:58"
    // Validates: Requirements 4.3, 4.4
    tick(pomodoroTimer, 1);
    strictEqual(onTick.lastArgs[0].time, '00:58', 'Time should be 00:58 after second tick');
  });

  it('automatically switches phase when reaching 00:00', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Call createTimers with spy callbacks
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Set focus/break duration to 1 minute each (1 minute = 60 seconds)
    tm.setPomodoroTime(1, 1);

    // Start timer
    tm.togglePomodoro();

    // Capture pomodoro interval (second entry in fakeIntervals)
    const pomodoroTimer = fakeIntervals[1];

    // Tick 60 times to reach 00:00, then one more to trigger the phase switch
    // Validates: Requirements 4.5
    tick(pomodoroTimer, 61);

    // Assert onPhaseSwitch spy was called with ('Break', 1)
    // Validates: Requirements 5.1, 5.2
    strictEqual(onSwitch.calls, 1, 'onPhaseSwitch should be called once');
    deepStrictEqual(onSwitch.lastArgs, ['Break', 1], 'onPhaseSwitch should be called with ("Break", 1)');

    // Assert timer is now in Break phase
    // Validates: Requirements 5.5
    strictEqual(tm.isBreakActive(), true, 'Timer should be in Break phase after switching');
  });
});

// ── Task 10.1: Test switchPhase Focus→Break ───────────────────────────────────

describe('switchPhase', () => {
  it('Focus→Break: updates state and invokes onPhaseSwitch("Break", breakMin)', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Call createTimers with spy callbacks (starts in Focus phase by default)
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Call switchPhase() to transition from Focus to Break
    tm.switchPhase();

    // Assert onPhaseSwitch spy was called with ('Break', 5) (default 5-minute break)
    // Validates: Requirements 5.1, 5.2
    strictEqual(onSwitch.calls, 1, 'onPhaseSwitch should be called once');
    deepStrictEqual(onSwitch.lastArgs, ['Break', 5], 'onPhaseSwitch should be called with ("Break", 5)');

    // Assert isBreakActive() === true
    // Validates: Requirements 5.5
    strictEqual(tm.isBreakActive(), true, 'isBreakActive should return true after switching to Break');

    // Assert onPomodoroTick received payload with phase === 'Break'
    // Validates: Requirements 5.6
    strictEqual(onTick.lastArgs[0].phase, 'Break', 'onPomodoroTick should receive phase "Break"');
  });

  it('Break→Focus: updates state and invokes onPhaseSwitch("Focus", focusMin)', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Call createTimers with spy callbacks (starts in Focus phase by default)
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Call switchPhase() once to transition Focus → Break
    tm.switchPhase();

    // Call switchPhase() again to transition Break → Focus
    tm.switchPhase();

    // Assert onPhaseSwitch spy was called a second time with ('Focus', 25) (default 25-minute focus)
    // Validates: Requirements 5.3, 5.4
    strictEqual(onSwitch.calls, 2, 'onPhaseSwitch should have been called twice total');
    deepStrictEqual(onSwitch.lastArgs, ['Focus', 25], 'onPhaseSwitch should be called with ("Focus", 25)');

    // Assert isBreakActive() === false
    // Validates: Requirements 5.5
    strictEqual(tm.isBreakActive(), false, 'isBreakActive should return false after switching back to Focus');

    // Assert onPomodoroTick received payload with phase === 'Focus'
    // Validates: Requirements 5.6
    strictEqual(onTick.lastArgs[0].phase, 'Focus', 'onPomodoroTick should receive phase "Focus"');
  });
});

// ── Task 12.1: Test setPomodoroTime with valid inputs ─────────────────────────

describe('setPomodoroTime — valid inputs', () => {
  it('accepts any positive integer pair and updates remaining time', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks (stopped/not running)
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Call setPomodoroTime(30, 10) to set 30-minute focus and 10-minute break
    // Validates: Requirements 7.1, 7.2
    tm.setPomodoroTime(30, 10);

    // Assert onPomodoroTick.lastArgs[0].time === '30:00'
    // Validates: Requirements 7.3, 7.4
    strictEqual(onTick.lastArgs[0].time, '30:00', 'Time should be set to 30:00');

    // Assert onPomodoroTick.lastArgs[0].phase === 'Focus'
    // Validates: Requirements 7.5, 7.6
    strictEqual(onTick.lastArgs[0].phase, 'Focus', 'Phase should remain Focus');
  });
});

// ── Task 13.1: Test setPomodoroTime with invalid inputs ───────────────────────

describe('setPomodoroTime — invalid inputs', () => {
  it('ignores zero focus value, preserves existing duration', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks (this sets focusMin=25 by default)
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Record the initial time from onPomodoroTick.lastArgs[0].time (should be '25:00')
    const initialTime = onTick.lastArgs[0].time;
    strictEqual(initialTime, '25:00', 'Initial time should be 25:00');

    // Call setPomodoroTime(0, 10) — zero focus value should be ignored
    // Validates: Requirements 8.1
    tm.setPomodoroTime(0, 10);

    // Assert time is still '25:00' (focus duration unchanged)
    // Validates: Requirements 8.1
    strictEqual(onTick.lastArgs[0].time, '25:00', 'Time should still be 25:00 after calling setPomodoroTime(0, 10)');
  });

  it('ignores NaN focus value, preserves existing duration', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks (this sets focusMin=25 by default)
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Record the initial time from onPomodoroTick.lastArgs[0].time (should be '25:00')
    const initialTime = onTick.lastArgs[0].time;
    strictEqual(initialTime, '25:00', 'Initial time should be 25:00');

    // Call setPomodoroTime('abc', 10) — NaN focus value should be ignored (parseInt('abc') is NaN)
    // Validates: Requirements 8.3
    tm.setPomodoroTime('abc', 10);

    // Assert time is still '25:00' (focus duration unchanged)
    // Validates: Requirements 8.3
    strictEqual(onTick.lastArgs[0].time, '25:00', 'Time should still be 25:00 after calling setPomodoroTime("abc", 10)');
  });

  it('ignores negative break value, preserves existing break duration', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks (default 5-minute break)
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Call setPomodoroTime(25, -3) — negative break should be ignored
    // Validates: Requirements 8.5
    tm.setPomodoroTime(25, -3);

    // Switch to Break phase to observe what break duration is used
    tm.switchPhase();

    // Assert onPomodoroTick.lastArgs[0].time is still '05:00' (default 5-minute break preserved)
    // Validates: Requirements 8.5
    strictEqual(onTick.lastArgs[0].time, '05:00', 'Break time should remain 05:00 when negative break value is provided');
  });
});

// ── Task 13.2: Test setPomodoroTime with invalid inputs ───────────────────────

describe('setPomodoroTime — invalid inputs', () => {
  it('ignores negative focus value, preserves existing duration', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks (stopped/not running)
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Call setPomodoroTime(-5, 10) with negative focus value
    // Validates: Requirements 8.2
    tm.setPomodoroTime(-5, 10);

    // Assert onPomodoroTick.lastArgs[0].time === '25:00' (default focus duration preserved)
    // Validates: Requirements 8.2
    strictEqual(onTick.lastArgs[0].time, '25:00', 'Time should remain 25:00 when negative focus value is provided');
  });
});

// ── Task 13.4: Test setPomodoroTime with invalid inputs ───────────────────────

describe('setPomodoroTime — invalid inputs', () => {
  it('ignores zero break value, preserves existing break duration', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks (stopped/not running)
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Call setPomodoroTime(25, 0) — zero break should be ignored
    // Validates: Requirements 8.4
    tm.setPomodoroTime(25, 0);

    // Call switchPhase() to enter Break phase
    tm.switchPhase();

    // Assert onPomodoroTick.lastArgs[0].time is still '05:00' (default 5-minute break preserved)
    // Validates: Requirements 8.4
    strictEqual(onTick.lastArgs[0].time, '05:00', 'Break time should remain at default 05:00 when zero is provided');
  });

  it('ignores NaN break value, preserves existing duration', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Call setPomodoroTime(25, 'invalid') — NaN break should be ignored (parseInt('invalid') is NaN)
    // Validates: Requirements 8.6
    tm.setPomodoroTime(25, 'invalid');

    // Call switchPhase() to enter Break phase
    tm.switchPhase();

    // Assert onPomodoroTick.lastArgs[0].time is still '05:00' (default 5-minute break preserved)
    // Validates: Requirements 8.6
    strictEqual(onTick.lastArgs[0].time, '05:00', 'Break time should remain at default 05:00 when NaN break value is provided');
  });
});

// ── Task 11.1: Test resetPomodoro stops running timer ─────────────────────────

describe('resetPomodoro', () => {
  it('stops a running timer and calls clearInterval', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Call createTimers with spy callbacks
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Start timer with togglePomodoro()
    tm.togglePomodoro();

    // Capture pomodoro timer id from fakeIntervals[1]
    const pomodoroTimer = fakeIntervals[1];
    const pomodoroId = pomodoroTimer.id;

    // Call resetPomodoro()
    tm.resetPomodoro();

    // Assert fakeClearedIds contains the pomodoro timer id
    // Validates: Requirements 6.1, 6.2
    ok(fakeClearedIds.includes(pomodoroId), 'fakeClearedIds should contain the pomodoro timer id after reset');
  });

  it('resets phase to Focus regardless of current phase', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Switch to Break phase using switchPhase()
    tm.switchPhase();

    // Call resetPomodoro()
    tm.resetPomodoro();

    // Assert isBreakActive() === false
    // Validates: Requirements 6.3
    strictEqual(tm.isBreakActive(), false, 'isBreakActive should return false after reset');

    // Assert onPomodoroTick.lastArgs[0].phase === 'Focus'
    // Validates: Requirements 6.3
    strictEqual(onTick.lastArgs[0].phase, 'Focus', 'onPomodoroTick should receive phase "Focus" after reset');
  });

  it('resets remaining time to focus duration', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Start timer with togglePomodoro()
    tm.togglePomodoro();

    // Capture pomodoro interval (second entry in fakeIntervals)
    const pomodoroTimer = fakeIntervals[1];

    // Tick the pomodoro interval 5 times to decrease remaining time
    tick(pomodoroTimer, 5);

    // Call resetPomodoro()
    tm.resetPomodoro();

    // Assert onPomodoroTick.lastArgs[0].time === '25:00' (default 25-minute focus)
    // Validates: Requirements 6.4, 6.5
    strictEqual(onTick.lastArgs[0].time, '25:00', 'Time should be reset to 25:00 after reset');
  });
});

// ── Task 14.1: Test hydration timer basic behavior ────────────────────────────

describe('hydration timer — basic', () => {
  it('fires onHydration when callback is invoked manually', () => {
    // Create a spy for the hydration callback
    const onHydro = makeSpy();

    // Create Timer Manager with hydration spy
    createTimers({
      onPomodoroTick: makeSpy(),
      onPhaseSwitch: makeSpy(),
      onHydration: onHydro,
    });

    // Capture construction-time hydration interval using lastCaptured() helper
    const hydrationEntry = lastCaptured();

    // Manually invoke its callback once
    // Validates: Requirements 9.1, 9.2
    hydrationEntry.callback();

    // Assert onHydration was called exactly once
    strictEqual(onHydro.calls, 1, 'onHydration should be called exactly once when hydration callback is invoked');
  });
});

// ── Task 15.1: Test setHydrationInterval with valid inputs ────────────────────

describe('setHydrationInterval — valid inputs', () => {
  it('clears the old timer and creates a new one at the new interval', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Capture the original hydration timer id (60-minute default, first interval registered)
    // Validates: Requirements 10.1, 10.2
    const originalHydrationId = fakeIntervals[0].id;

    // Call setHydrationInterval(45) to replace with a 45-minute interval
    // Validates: Requirements 10.6
    tm.setHydrationInterval(45);

    // Assert fakeClearedIds contains the original 60-minute hydration timer id
    // Validates: Requirements 10.1, 10.2
    ok(fakeClearedIds.includes(originalHydrationId), 'fakeClearedIds should contain the original 60-minute hydration timer id');

    // Assert fakeIntervals contains a new entry with interval 45 * 60 * 1000 (2,700,000 ms)
    // Validates: Requirements 10.3, 10.4
    const newHydrationTimer = fakeIntervals.find(t => t.interval === 45 * 60 * 1000);
    ok(newHydrationTimer !== undefined, 'fakeIntervals should contain a new entry with interval 2,700,000 ms (45 minutes)');
  });
});

// ── Task 16.1: Test setHydrationInterval with invalid inputs ──────────────────

describe('setHydrationInterval — invalid inputs', () => {
  it('ignores zero, preserves existing interval', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Record fakeIntervals.length (should be 1 - the construction-time hydration timer)
    const initialIntervalCount = fakeIntervals.length;
    strictEqual(initialIntervalCount, 1, 'Should have exactly 1 interval after construction');

    // Record fakeClearedIds.length (should be 0 - no timers cleared yet)
    const initialClearedCount = fakeClearedIds.length;
    strictEqual(initialClearedCount, 0, 'Should have 0 cleared intervals initially');

    // Call setHydrationInterval(0) — zero value should be ignored
    // Validates: Requirements 11.1, 11.4
    tm.setHydrationInterval(0);

    // Assert no new timer created: fakeIntervals still has the same count
    // Validates: Requirements 11.1
    strictEqual(fakeIntervals.length, initialIntervalCount, 'fakeIntervals count should remain unchanged after setHydrationInterval(0)');

    // Assert no clear called: fakeClearedIds still empty
    // Validates: Requirements 11.4
    strictEqual(fakeClearedIds.length, initialClearedCount, 'fakeClearedIds should remain empty after setHydrationInterval(0)');
  });
});

// ── Task 16.2: Test setHydrationInterval with invalid inputs ──────────────────

describe('setHydrationInterval — invalid inputs', () => {
  it('ignores negative values, preserves existing interval', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Record baseline state: 1 interval (hydration timer) and 0 clears
    // Validates: Requirements 11.2, 11.4
    const intervalCountBefore = fakeIntervals.length;
    const clearedCountBefore = fakeClearedIds.length;
    strictEqual(intervalCountBefore, 1, 'Should have exactly one interval (hydration timer) before call');
    strictEqual(clearedCountBefore, 0, 'Should have no cleared intervals before call');

    // Call setHydrationInterval with a negative value
    // Validates: Requirements 11.2
    tm.setHydrationInterval(-10);

    // Assert no new timer was created
    // Validates: Requirements 11.2
    strictEqual(fakeIntervals.length, intervalCountBefore, 'No new interval should be created for a negative value');

    // Assert no timer was cleared
    // Validates: Requirements 11.4
    strictEqual(fakeClearedIds.length, clearedCountBefore, 'No interval should be cleared for a negative value');
  });
});

// ── Task 16.3: Test setHydrationInterval with invalid inputs ──────────────────

describe('setHydrationInterval — invalid inputs', () => {
  it('ignores non-numeric values, preserves existing interval', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks (registers one hydration timer at construction)
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Record baseline state: 1 interval registered, 0 clears so far
    // Validates: Requirements 11.3, 11.4
    const intervalCountBefore = fakeIntervals.length;
    const clearedCountBefore = fakeClearedIds.length;
    strictEqual(intervalCountBefore, 1, 'Should have exactly one interval (hydration timer) before call');
    strictEqual(clearedCountBefore, 0, 'Should have no cleared intervals before call');

    // Call setHydrationInterval('invalid') — NaN value should be ignored
    // Validates: Requirements 11.3, 11.4
    tm.setHydrationInterval('invalid');

    // Assert no new timer was created
    // Validates: Requirements 11.3
    strictEqual(fakeIntervals.length, intervalCountBefore, 'No new timer should be created for a non-numeric value');

    // Assert no clear was called
    // Validates: Requirements 11.4
    strictEqual(fakeClearedIds.length, clearedCountBefore, 'No interval should be cleared for a non-numeric value');
  });
});

// ── Task 17.1: Test calibration suppression ───────────────────────────────────

describe('calibration suppression', () => {
  it('suppresses onHydration while calibrating=true', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with hydration spy
    // Validates: Requirements 12.1, 12.2
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Call setCalibrating(true) to enable calibration mode
    // Validates: Requirements 12.1
    tm.setCalibrating(true);

    // Trigger hydration timer callback manually using the hydration entry from fakeIntervals[0]
    const hydrationEntry = fakeIntervals[0];
    hydrationEntry.callback();

    // Assert onHydration.calls === 0 (callback suppressed)
    // Validates: Requirements 12.2
    strictEqual(onHydro.calls, 0, 'onHydration should be suppressed while calibrating=true');
  });
});

// ── Task 17.1 / 17.2: Test calibration suppression ───────────────────────────

describe('calibration suppression', () => {
  it('suppresses onHydration while calibrating=true', () => {
    // Create a spy for the hydration callback
    const onHydro = makeSpy();

    // Create Timer Manager with hydration spy
    const tm = createTimers({
      onPomodoroTick: makeSpy(),
      onPhaseSwitch: makeSpy(),
      onHydration: onHydro,
    });

    // Capture the construction-time hydration interval entry
    const hydrationEntry = lastCaptured();

    // Set calibrating to true — hydration should be suppressed
    // Validates: Requirements 12.1, 12.2
    tm.setCalibrating(true);

    // Trigger hydration callback — should be suppressed
    hydrationEntry.callback();

    // Assert onHydration was NOT called while calibrating
    // Validates: Requirements 12.2
    strictEqual(onHydro.calls, 0, 'onHydration should not be called while calibrating=true');
  });

  it('resumes onHydration after calibrating=false', () => {
    // Create a spy for the hydration callback
    const onHydro = makeSpy();

    // Create Timer Manager with hydration spy
    const tm = createTimers({
      onPomodoroTick: makeSpy(),
      onPhaseSwitch: makeSpy(),
      onHydration: onHydro,
    });

    // Capture the construction-time hydration interval entry
    const hydrationEntry = lastCaptured();

    // Set calibrating true and trigger — should be suppressed
    // Validates: Requirements 12.1, 12.2
    tm.setCalibrating(true);
    hydrationEntry.callback();

    // Verify suppression: no calls yet
    strictEqual(onHydro.calls, 0, 'onHydration should be suppressed while calibrating=true');

    // Clear calibration flag
    // Validates: Requirements 12.3
    tm.setCalibrating(false);

    // Trigger hydration callback again — should fire now
    // Validates: Requirements 12.4
    hydrationEntry.callback();

    // Assert onHydration was called exactly once (the post-calibration trigger)
    strictEqual(onHydro.calls, 1, 'onHydration should be called once after calibrating=false');
  });
});

// ── Task 18.1: Test manual hydration trigger ──────────────────────────────────

describe('manual hydration trigger', () => {
  it('triggerHydration invokes onHydration immediately', () => {
    // Create a spy for the hydration callback
    const onHydro = makeSpy();

    // Create Timer Manager with hydration spy
    // Validates: Requirements 13.1
    const tm = createTimers({
      onPomodoroTick: makeSpy(),
      onPhaseSwitch: makeSpy(),
      onHydration: onHydro,
    });

    // Call triggerHydration() directly
    tm.triggerHydration();

    // Assert onHydration was called exactly once
    // Validates: Requirements 13.1
    strictEqual(onHydro.calls, 1, 'onHydration should be called exactly once after triggerHydration()');
  });
});

// ── Task 19.1: Test isBreakActive ─────────────────────────────────────────────

describe('isBreakActive', () => {
  it('returns false in Focus phase', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spies (starts in Focus phase by default)
    // Validates: Requirements 14.1
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Assert isBreakActive() === false
    // Validates: Requirements 14.1
    strictEqual(tm.isBreakActive(), false, 'isBreakActive should return false in Focus phase');
  });
});

// ── Task 19.2: Test isBreakActive ─────────────────────────────────────────────

describe('isBreakActive', () => {
  it('returns true in Break phase', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks (starts in Focus phase by default)
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Call switchPhase() to transition Focus → Break
    tm.switchPhase();

    // Assert isBreakActive() returns true
    // Validates: Requirements 14.2
    strictEqual(tm.isBreakActive(), true, 'isBreakActive should return true after switching to Break phase');
  });
});

// ── Task 20.1: Test multiple timer coordination ───────────────────────────────

describe('multiple timer coordination', () => {
  it('reset does not affect the hydration timer', () => {
    // Create spies for all three callbacks
    const onTick = makeSpy();
    const onSwitch = makeSpy();
    const onHydro = makeSpy();

    // Create Timer Manager with spy callbacks
    // Validates: Requirements 15.1, 15.2
    const tm = createTimers({
      onPomodoroTick: onTick,
      onPhaseSwitch: onSwitch,
      onHydration: onHydro,
    });

    // Start Pomodoro — adds a 2nd entry to fakeIntervals
    tm.togglePomodoro();

    // Note hydration timer id (construction-time, fakeIntervals[0])
    // and pomodoro timer id (fakeIntervals[1])
    const hydrationId = fakeIntervals[0].id;
    const pomodoroId  = fakeIntervals[1].id;

    // Call resetPomodoro()
    tm.resetPomodoro();

    // Assert only the Pomodoro timer id is in fakeClearedIds
    // Validates: Requirements 15.1
    ok(fakeClearedIds.includes(pomodoroId), 'fakeClearedIds should contain the pomodoro timer id after reset');
    ok(!fakeClearedIds.includes(hydrationId), 'fakeClearedIds should NOT contain the hydration timer id after reset');

    // Assert the hydration timer entry is still present in fakeIntervals
    // Validates: Requirements 15.2
    const hydrationStillExists = fakeIntervals.some(t => t.id === hydrationId);
    ok(hydrationStillExists, 'fakeIntervals should still contain the hydration timer after reset');
  });
});
