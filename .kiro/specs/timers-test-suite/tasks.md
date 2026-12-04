# Implementation Plan: timers-test-suite

## Overview

This plan implements a comprehensive test suite for `src/backend/timers.js` using Node.js built-in test modules (`node:test`, `node:assert`). The test file `src/backend/timers.test.js` will use fake timers to synchronously control time progression, allowing deterministic testing of all timer behaviors including construction-time initialization, Pomodoro countdown, phase transitions, hydration reminders, and input validation.

## Tasks

- [x] 1. Set up test file structure and fake timer infrastructure
  - Create `src/backend/timers.test.js` with ES module imports
  - Import `describe`, `it`, `beforeEach`, `afterEach` from `node:test`
  - Import `strictEqual`, `deepStrictEqual`, `ok` from `node:assert`
  - Import `createTimers` from `./timers.js`
  - Define fake timer tracking arrays at module scope: `fakeIntervals`, `fakeClearedIds`
  - Store original `setInterval` and `clearInterval` references
  - _Requirements: 1.1, 1.2, 1.3_

- [x] 2. Implement fake timer replacement functions
  - Write `installFakeTimers()` function that patches `globalThis.setInterval` and `globalThis.clearInterval`
  - Fake `setInterval` captures `{id, callback, interval}` in `fakeIntervals` array and returns numeric id
  - Fake `clearInterval` records id in `fakeClearedIds` and removes entry from `fakeIntervals`
  - Write `restoreRealTimers()` function that restores original timer functions
  - Write `lastCaptured()` helper that returns most recent fake interval entry
  - Write `tick(entry, n)` helper that invokes callback n times
  - _Requirements: 1.4, 1.5, 1.6, 1.7_

- [x] 3. Implement test lifecycle hooks
  - Add `beforeEach` hook that calls `installFakeTimers()`
  - Add `afterEach` hook that calls `restoreRealTimers()`
  - _Requirements: 1.8, 1.9_

- [x] 4. Implement spy function factory
  - Write `makeSpy()` function that returns a function with `calls` counter and `lastArgs` property
  - Spy increments `calls` and stores `lastArgs` on each invocation
  - _Requirements: 16.1, 16.2, 16.3_

- [x] 5. Test construction-time hydration timer capture
  - [x] 5.1 Write test case in `describe("createTimers construction")`
    - Test: "captures exactly one setInterval on creation"
    - Create spies for all three callbacks
    - Call `createTimers` with spy callbacks
    - Assert `fakeIntervals.length === 1`
    - Assert captured interval is `60 * 60 * 1000` milliseconds
    - _Requirements: 2.1, 2.2, 2.3_

- [x] 6. Test togglePomodoro start behavior
  - [x] 6.1 Write test case in `describe("togglePomodoro")`
    - Test: "starts the timer, capturing a new setInterval"
    - Create Timer Manager with spies
    - Call `togglePomodoro()`
    - Assert `fakeIntervals.length === 2` (hydration + pomodoro)
    - Assert new interval is 1000ms
    - _Requirements: 3.1, 3.2_

  - [ ]* 6.2 Write test case verifying callback receives running=true after start
    - Test: "callback receives running=true after start"
    - Create Timer Manager with spies
    - Call `togglePomodoro()`
    - Assert `onTick.lastArgs[0].running === true`
    - _Requirements: 3.5_

- [x] 7. Test togglePomodoro stop behavior
  - [x] 7.1 Write test case in `describe("togglePomodoro")`
    - Test: "stops the timer, calling clearInterval"
    - Create Timer Manager, start timer
    - Call `togglePomodoro()` again to stop
    - Assert `fakeClearedIds` contains the pomodoro timer id
    - Assert `fakeIntervals` no longer contains pomodoro entry
    - _Requirements: 3.3, 3.4_

  - [ ]* 7.2 Write test case verifying callback receives running=false after stop
    - Test: "callback receives running=false after stop"
    - Start then stop timer
    - Assert `onTick.lastArgs[0].running === false`
    - _Requirements: 3.6_

- [x] 8. Test Pomodoro countdown progression
  - [x] 8.1 Write test case in `describe("Pomodoro countdown")`
    - Test: "counts down one second per tick"
    - Create Timer Manager with 1-minute focus duration
    - Start timer, capture pomodoro interval
    - Tick once, assert time changed from "01:00" to "00:59"
    - Tick again, assert time changed to "00:58"
    - _Requirements: 4.1, 4.2, 4.3, 4.4_

  - [ ]* 8.2 Write test case verifying percentage decreases
    - Test: "percentage decreases as time progresses"
    - Start timer with known duration
    - Capture initial pct value (should be 100)
    - Tick multiple times
    - Assert pct decreases monotonically
    - _Requirements: 4.6_

- [x] 9. Test automatic phase switching on timer expiry
  - [x] 9.1 Write test case in `describe("Pomodoro countdown")`
    - Test: "automatically switches phase when reaching 00:00"
    - Create Timer Manager with 1-minute focus duration
    - Start timer and tick 60 times
    - Assert `onPhaseSwitch` was called with ('Break', breakMin)
    - Assert new phase is 'Break'
    - _Requirements: 4.5, 5.1, 5.2, 5.5_

- [x] 10. Test manual phase switching
  - [x] 10.1 Write test case in `describe("switchPhase")`
    - Test: "Focus→Break: updates state and invokes onPhaseSwitch('Break', breakMin)"
    - Create Timer Manager in Focus phase
    - Call `switchPhase()`
    - Assert `onPhaseSwitch` called with ('Break', 5)
    - Assert `isBreakActive() === true`
    - Assert `onPomodoroTick` received payload with `phase === 'Break'`
    - _Requirements: 5.1, 5.2, 5.5, 5.6_

  - [x] 10.2 Write test case for Break→Focus transition
    - Test: "Break→Focus: updates state and invokes onPhaseSwitch('Focus', focusMin)"
    - Create Timer Manager, switch to Break
    - Call `switchPhase()` again
    - Assert `onPhaseSwitch` called with ('Focus', 25)
    - Assert `isBreakActive() === false`
    - Assert `onPomodoroTick` received payload with `phase === 'Focus'`
    - _Requirements: 5.3, 5.4, 5.5, 5.6_

  - [ ]* 10.3 Write test case verifying timer resets to new phase duration
    - Test: "timer resets to appropriate duration for new phase"
    - Switch phase and check that remaining time equals new phase duration
    - _Requirements: 5.7_

- [x] 11. Test resetPomodoro behavior
  - [x] 11.1 Write test case in `describe("resetPomodoro")`
    - Test: "stops a running timer and calls clearInterval"
    - Create Timer Manager, start timer
    - Call `resetPomodoro()`
    - Assert `fakeClearedIds` contains pomodoro timer id
    - _Requirements: 6.1, 6.2_

  - [x] 11.2 Write test case verifying reset returns to Focus phase
    - Test: "resets phase to Focus regardless of current phase"
    - Switch to Break phase
    - Call `resetPomodoro()`
    - Assert `isBreakActive() === false`
    - Assert `onPomodoroTick.lastArgs[0].phase === 'Focus'`
    - _Requirements: 6.3_

  - [x] 11.3 Write test case verifying reset restores focus duration
    - Test: "resets remaining time to focus duration"
    - Start timer, tick several times to decrease remaining
    - Call `resetPomodoro()`
    - Assert `onPomodoroTick.lastArgs[0].time === '25:00'`
    - _Requirements: 6.4, 6.5_

  - [ ]* 11.4 Write test case verifying running=false after reset
    - Test: "emits onPomodoroTick with running=false"
    - Reset running timer
    - Assert `onPomodoroTick.lastArgs[0].running === false`
    - _Requirements: 6.6_

- [x] 12. Test setPomodoroTime with valid inputs
  - [x] 12.1 Write test case in `describe("setPomodoroTime — valid inputs")`
    - Test: "accepts any positive integer pair and updates remaining time"
    - Create Timer Manager (stopped)
    - Call `setPomodoroTime(30, 10)`
    - Assert `onPomodoroTick.lastArgs[0].time === '30:00'`
    - Assert `onPomodoroTick.lastArgs[0].phase === 'Focus'`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6_

  - [ ]* 12.2 Write test case verifying pct=100 after setPomodoroTime
    - Test: "emits onPomodoroTick reflecting new duration when stopped"
    - Set new time and verify `pct === 100`
    - _Requirements: 7.4_

- [x] 13. Test setPomodoroTime with invalid inputs
  - [x] 13.1 Write test case in `describe("setPomodoroTime — invalid inputs")`
    - Test: "ignores zero focus value, preserves existing duration"
    - Create Timer Manager, capture initial time
    - Call `setPomodoroTime(0, 10)`
    - Assert time unchanged from initial value
    - _Requirements: 8.1_

  - [x] 13.2 Write test case for negative focus value
    - Test: "ignores negative focus value, preserves existing duration"
    - Call `setPomodoroTime(-5, 10)`
    - Assert duration unchanged
    - _Requirements: 8.2_

  - [x] 13.3 Write test case for NaN focus value
    - Test: "ignores NaN focus value, preserves existing duration"
    - Call `setPomodoroTime('abc', 10)`
    - Assert duration unchanged
    - _Requirements: 8.3_

  - [x] 13.4 Write test case for zero break value
    - Test: "ignores zero break value, preserves existing duration"
    - Call `setPomodoroTime(25, 0)`
    - Switch to break and verify duration unchanged
    - _Requirements: 8.4_

  - [x] 13.5 Write test case for negative break value
    - Test: "ignores negative break value, preserves existing duration"
    - Call `setPomodoroTime(25, -3)`
    - Switch to break and verify duration unchanged
    - _Requirements: 8.5_

  - [x] 13.6 Write test case for NaN break value
    - Test: "ignores NaN break value, preserves existing duration"
    - Call `setPomodoroTime(25, 'invalid')`
    - Switch to break and verify duration unchanged
    - _Requirements: 8.6_

  - [ ]* 13.7 Write test case verifying no errors thrown
    - Test: "throws no errors on any invalid input"
    - Call with various invalid inputs wrapped in try-catch
    - Assert no exceptions thrown
    - _Requirements: 8.7_

- [x] 14. Test hydration timer basic behavior
  - [x] 14.1 Write test case in `describe("hydration timer — basic")`
    - Test: "fires onHydration when callback is invoked manually"
    - Create Timer Manager with hydration spy
    - Capture construction-time hydration interval
    - Manually invoke its callback once
    - Assert `onHydration.calls === 1`
    - _Requirements: 9.1, 9.2_

  - [ ]* 14.2 Write test case verifying onHydration not fired prematurely
    - Test: "does NOT fire onHydration before callback is triggered"
    - Create Timer Manager
    - Assert `onHydration.calls === 0` immediately after creation
    - _Requirements: 9.4_

- [x] 15. Test setHydrationInterval with valid inputs
  - [x] 15.1 Write test case in `describe("setHydrationInterval — valid inputs")`
    - Test: "clears the old timer and creates a new one at the new interval"
    - Create Timer Manager
    - Call `setHydrationInterval(45)`
    - Assert `fakeClearedIds` contains the original 60-minute timer id
    - Assert `fakeIntervals` contains new entry with interval `45 * 60 * 1000`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6_

  - [ ]* 15.2 Write test case verifying new interval fires at correct frequency
    - Test: "new interval fires onHydration at the new frequency"
    - Set new interval, capture new timer
    - Invoke its callback
    - Assert `onHydration` called
    - _Requirements: 10.5_

- [x] 16. Test setHydrationInterval with invalid inputs
  - [x] 16.1 Write test case in `describe("setHydrationInterval — invalid inputs")`
    - Test: "ignores zero, preserves existing interval"
    - Create Timer Manager, count initial fake intervals
    - Call `setHydrationInterval(0)`
    - Assert no new timer created, no clear called
    - _Requirements: 11.1, 11.4_

  - [x] 16.2 Write test case for negative value
    - Test: "ignores negative values, preserves existing interval"
    - Call `setHydrationInterval(-10)`
    - Assert interval unchanged
    - _Requirements: 11.2, 11.4_

  - [x] 16.3 Write test case for non-numeric value
    - Test: "ignores non-numeric values, preserves existing interval"
    - Call `setHydrationInterval('invalid')`
    - Assert interval unchanged
    - _Requirements: 11.3, 11.4_

  - [ ]* 16.4 Write test case verifying no errors on invalid input
    - Test: "throws no errors on any invalid input"
    - Call with various invalid inputs
    - Assert no exceptions thrown
    - _Requirements: 11.5_

- [x] 17. Test calibration suppression
  - [x] 17.1 Write test case in `describe("calibration suppression")`
    - Test: "suppresses onHydration while calibrating=true"
    - Create Timer Manager with hydration spy
    - Call `setCalibrating(true)`
    - Trigger hydration timer callback manually
    - Assert `onHydration.calls === 0`
    - _Requirements: 12.1, 12.2_

  - [x] 17.2 Write test case for resumption after calibration ends
    - Test: "resumes onHydration after calibrating=false"
    - Set calibrating true, trigger (should be suppressed)
    - Set calibrating false, trigger again
    - Assert `onHydration.calls === 1`
    - _Requirements: 12.3, 12.4_

  - [ ]* 17.3 Write test case for manual trigger suppression
    - Test: "triggerHydration is also suppressed during calibration"
    - Set calibrating true
    - Call `triggerHydration()`
    - Assert `onHydration.calls === 0`
    - _Requirements: 13.2_

- [x] 18. Test manual hydration trigger
  - [x] 18.1 Write test case in `describe("manual hydration trigger")`
    - Test: "triggerHydration invokes onHydration immediately"
    - Create Timer Manager with hydration spy
    - Call `triggerHydration()`
    - Assert `onHydration.calls === 1`
    - _Requirements: 13.1_

  - [ ]* 18.2 Write test case verifying manual trigger doesn't interfere with automatic timer
    - Test: "manual triggering does not interfere with automatic hydration timer"
    - Trigger manually, then also fire automatic timer
    - Assert both invocations occurred
    - _Requirements: 13.3_

- [x] 19. Test isBreakActive
  - [x] 19.1 Write test case in `describe("isBreakActive")`
    - Test: "returns false in Focus phase"
    - Create Timer Manager
    - Assert `isBreakActive() === false`
    - _Requirements: 14.1_

  - [x] 19.2 Write test case for Break phase
    - Test: "returns true in Break phase"
    - Create Timer Manager, switch to Break
    - Assert `isBreakActive() === true`
    - _Requirements: 14.2_

  - [ ]* 19.3 Write test case verifying transitions update isBreakActive
    - Test: "isBreakActive reflects the current phase after transitions"
    - Switch Focus→Break, verify true
    - Switch Break→Focus, verify false
    - _Requirements: 14.3, 14.4_

- [x] 20. Test multiple timer coordination
  - [x] 20.1 Write test case in `describe("multiple timer coordination")`
    - Test: "reset does not affect the hydration timer"
    - Create Timer Manager, start Pomodoro
    - Capture both timer ids
    - Call `resetPomodoro()`
    - Assert only Pomodoro timer id in `fakeClearedIds`
    - Assert hydration timer still in `fakeIntervals`
    - _Requirements: 15.1, 15.2_

  - [ ]* 20.2 Write test case verifying hydration change doesn't affect Pomodoro
    - Test: "changing hydration interval does not affect Pomodoro state"
    - Start Pomodoro, tick a few times
    - Capture Pomodoro remaining time
    - Call `setHydrationInterval(30)`
    - Assert Pomodoro time unchanged
    - _Requirements: 15.3_

- [ ] 21. Test callback payload shapes
  - [ ]* 21.1 Write test case in `describe("callback shapes")`
    - Test: "onPomodoroTick receives {time, phase, pct, running}"
    - Create Timer Manager
    - Verify callback argument has all four properties with correct types
    - _Requirements: 16.1_

  - [ ]* 21.2 Write test case for onPhaseSwitch signature
    - Test: "onPhaseSwitch receives (phaseName, durationMinutes)"
    - Switch phase
    - Verify first arg is string, second is number
    - _Requirements: 16.2_

  - [ ]* 21.3 Write test case for onHydration signature
    - Test: "onHydration is called with zero arguments"
    - Trigger hydration
    - Verify `lastArgs.length === 0`
    - _Requirements: 16.3_

  - [ ]* 21.4 Write test case for callback invocation sequence
    - Test: "callback invocations occur in expected sequence during transitions"
    - Switch phase and verify both onPhaseSwitch and onPomodoroTick called
    - Verify onPhaseSwitch called before or after onPomodoroTick (implementation detail)
    - _Requirements: 16.4_

- [x] 22. Checkpoint - Verify all tests pass
  - Run `node --experimental-vm-modules --test src/backend/timers.test.js`
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional property-based or supplementary verification tests that can be skipped for faster MVP
- Each task references specific requirements from requirements.md for traceability
- The fake timer infrastructure is critical: it must be installed before `createTimers` is called to capture construction-time hydration timer
- All tests are synchronous unit tests using `node:test` and `node:assert` only
- The `makeSpy()` helper simplifies callback verification across all test cases
- ES module imports require running with `--experimental-vm-modules` flag
- Test organization follows the design document's hierarchy for maintainability

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2"] },
    { "id": 2, "tasks": ["3"] },
    { "id": 3, "tasks": ["4"] },
    { "id": 4, "tasks": ["5.1"] },
    { "id": 5, "tasks": ["6.1", "6.2"] },
    { "id": 6, "tasks": ["7.1", "7.2"] },
    { "id": 7, "tasks": ["8.1", "8.2"] },
    { "id": 8, "tasks": ["9.1"] },
    { "id": 9, "tasks": ["10.1", "10.2", "10.3"] },
    { "id": 10, "tasks": ["11.1", "11.2", "11.3", "11.4"] },
    { "id": 11, "tasks": ["12.1", "12.2"] },
    { "id": 12, "tasks": ["13.1", "13.2", "13.3", "13.4", "13.5", "13.6", "13.7"] },
    { "id": 13, "tasks": ["14.1", "14.2"] },
    { "id": 14, "tasks": ["15.1", "15.2"] },
    { "id": 15, "tasks": ["16.1", "16.2", "16.3", "16.4"] },
    { "id": 16, "tasks": ["17.1", "17.2", "17.3"] },
    { "id": 17, "tasks": ["18.1", "18.2"] },
    { "id": 18, "tasks": ["19.1", "19.2", "19.3"] },
    { "id": 19, "tasks": ["20.1", "20.2"] },
    { "id": 20, "tasks": ["21.1", "21.2", "21.3", "21.4"] },
    { "id": 21, "tasks": ["22"] }
  ]
}
```
