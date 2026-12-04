# Requirements Document

## Introduction

This document specifies the requirements for a comprehensive test suite for the Pomodoro and hydration timer system in `src/backend/timers.js`. The Test Suite SHALL validate timer functionality, callback behavior, phase transitions, state management, and input validation using Node.js built-in test modules (`node:test` and `node:assert`) with fake timer support.

## Glossary

- **Test Suite**: The collection of automated test cases in `src/backend/timers.test.js`
- **Timers Module**: The `src/backend/timers.js` module that exports the `createTimers` function
- **Timer Manager**: The object returned by `createTimers` containing timer control methods
- **Fake Timer**: A test double that replaces `setInterval` and `clearInterval` to control time progression
- **Pomodoro Timer**: The focus/break cycle timer with configurable durations
- **Hydration Timer**: The periodic reminder timer that fires at configurable intervals
- **Phase**: Either 'Focus' or 'Break' in the Pomodoro cycle
- **Callback**: A function passed to `createTimers` that receives timer events
- **Construction Time**: The moment when `createTimers` is invoked and timers are initialized

## Requirements

### Requirement 1: Test Environment Setup

**User Story:** As a developer, I want the test suite to properly initialize the test environment with fake timers, so that timer behavior can be tested reliably without real time delays

#### Acceptance Criteria

1. THE Test Suite SHALL import the `describe`, `it`, `beforeEach`, and `afterEach` functions from `node:test`
2. THE Test Suite SHALL import the `strictEqual`, `deepStrictEqual`, and `ok` functions from `node:assert`
3. THE Test Suite SHALL import the `createTimers` function from the Timers Module using ES module syntax
4. WHEN the Test Suite initializes, THE Test Suite SHALL patch `setInterval` globally before importing the Timers Module
5. WHEN the Test Suite initializes, THE Test Suite SHALL patch `clearInterval` globally before importing the Timers Module
6. THE Test Suite SHALL capture all `setInterval` calls in a tracking array for inspection
7. THE Test Suite SHALL capture all `clearInterval` calls in a tracking array for verification
8. WHEN a test begins, THE Test Suite SHALL reset all fake timer state in a `beforeEach` hook
9. WHEN a test completes, THE Test Suite SHALL restore original timer functions in an `afterEach` hook

### Requirement 2: Construction-Time Timer Capture

**User Story:** As a developer, I want construction-time timers to be captured by the fake timer system, so that the initial hydration timer can be tested

#### Acceptance Criteria

1. WHEN `createTimers` is invoked, THE Fake Timer SHALL capture the hydration timer created by `setHydrationInterval(60)`
2. WHEN `createTimers` is invoked, THE Test Suite SHALL verify that exactly one `setInterval` call was made
3. THE Test Suite SHALL provide access to the captured hydration timer handle for test verification
4. THE Test Suite SHALL provide access to the hydration timer callback function for manual invocation

### Requirement 3: Pomodoro Timer Toggle Validation

**User Story:** As a developer, I want to verify that toggling the Pomodoro timer starts and stops the countdown, so that the timer control logic is validated

#### Acceptance Criteria

1. WHEN `togglePomodoro` is invoked on a stopped Timer Manager, THE Timer Manager SHALL start the Pomodoro timer
2. WHEN the Pomodoro timer starts, THE Fake Timer SHALL capture one new `setInterval` call
3. WHEN `togglePomodoro` is invoked on a running Timer Manager, THE Timer Manager SHALL stop the Pomodoro timer
4. WHEN the Pomodoro timer stops, THE Fake Timer SHALL capture one `clearInterval` call with the Pomodoro timer handle
5. THE Test Suite SHALL verify that the `onPomodoroTick` callback receives the running state as `true` after starting
6. THE Test Suite SHALL verify that the `onPomodoroTick` callback receives the running state as `false` after stopping

### Requirement 4: Pomodoro Countdown Verification

**User Story:** As a developer, I want to verify that the Pomodoro timer counts down correctly, so that time progression is accurate

#### Acceptance Criteria

1. WHEN the Pomodoro timer is running, THE Test Suite SHALL advance fake time by 1000ms intervals
2. WHEN fake time advances, THE Test Suite SHALL invoke the captured Pomodoro timer callback
3. WHEN the Pomodoro timer callback executes, THE Test Suite SHALL verify that `onPomodoroTick` is invoked
4. WHEN `onPomodoroTick` is invoked, THE Test Suite SHALL verify that the time string decrements by one second
5. WHEN the Pomodoro timer reaches 00:00, THE Test Suite SHALL verify that the phase switches automatically
6. THE Test Suite SHALL verify that the percentage value in `onPomodoroTick` decreases as time progresses

### Requirement 5: Phase Switching Validation

**User Story:** As a developer, I want to verify that phase transitions work correctly, so that Focus and Break cycles alternate properly

#### Acceptance Criteria

1. WHEN the Focus phase timer reaches zero, THE Timer Manager SHALL switch to Break phase
2. WHEN phase switches to Break, THE Timer Manager SHALL invoke the `onPhaseSwitch` callback with phase 'Break' and break duration
3. WHEN the Break phase timer reaches zero, THE Timer Manager SHALL switch to Focus phase
4. WHEN phase switches to Focus, THE Timer Manager SHALL invoke the `onPhaseSwitch` callback with phase 'Focus' and focus duration
5. WHEN phase switches, THE Test Suite SHALL verify that internal state reflects the new phase
6. WHEN phase switches, THE Test Suite SHALL verify that `onPomodoroTick` is invoked with the new phase name
7. WHEN phase switches, THE Test Suite SHALL verify that the timer resets to the appropriate duration for the new phase

### Requirement 6: Pomodoro Reset Validation

**User Story:** As a developer, I want to verify that resetting the Pomodoro timer restores initial state, so that users can restart their session

#### Acceptance Criteria

1. WHEN `resetPomodoro` is invoked on a running Timer Manager, THE Timer Manager SHALL stop the timer
2. WHEN `resetPomodoro` is invoked, THE Fake Timer SHALL capture a `clearInterval` call
3. WHEN `resetPomodoro` is invoked, THE Timer Manager SHALL reset the phase to 'Focus'
4. WHEN `resetPomodoro` is invoked, THE Timer Manager SHALL reset the remaining time to the focus duration
5. WHEN `resetPomodoro` is invoked, THE Test Suite SHALL verify that `onPomodoroTick` is invoked with the reset state
6. WHEN `resetPomodoro` is invoked, THE Test Suite SHALL verify that the running state is `false`

### Requirement 7: Pomodoro Time Configuration Validation

**User Story:** As a developer, I want to verify that setting custom focus and break durations works correctly, so that users can customize their Pomodoro cycles

#### Acceptance Criteria

1. WHEN `setPomodoroTime` is invoked with valid focus and break minutes, THE Timer Manager SHALL update the internal focus duration
2. WHEN `setPomodoroTime` is invoked with valid focus and break minutes, THE Timer Manager SHALL update the internal break duration
3. WHEN `setPomodoroTime` is invoked while the timer is stopped, THE Timer Manager SHALL reset remaining time to the new focus duration
4. WHEN `setPomodoroTime` is invoked while the timer is stopped, THE Test Suite SHALL verify that `onPomodoroTick` reflects the new duration
5. WHEN `setPomodoroTime` is invoked with a positive integer focus value, THE Timer Manager SHALL accept the value
6. WHEN `setPomodoroTime` is invoked with a positive integer break value, THE Timer Manager SHALL accept the value

### Requirement 8: Pomodoro Time Configuration Input Validation

**User Story:** As a developer, I want to verify that invalid time inputs are handled gracefully, so that the timer remains in a valid state

#### Acceptance Criteria

1. WHEN `setPomodoroTime` is invoked with zero focus minutes, THE Timer Manager SHALL ignore the focus value and preserve the existing focus duration
2. WHEN `setPomodoroTime` is invoked with negative focus minutes, THE Timer Manager SHALL ignore the focus value and preserve the existing focus duration
3. WHEN `setPomodoroTime` is invoked with non-numeric focus minutes, THE Timer Manager SHALL ignore the focus value and preserve the existing focus duration
4. WHEN `setPomodoroTime` is invoked with zero break minutes, THE Timer Manager SHALL ignore the break value and preserve the existing break duration
5. WHEN `setPomodoroTime` is invoked with negative break minutes, THE Timer Manager SHALL ignore the break value and preserve the existing break duration
6. WHEN `setPomodoroTime` is invoked with non-numeric break minutes, THE Timer Manager SHALL ignore the break value and preserve the existing break duration
7. THE Test Suite SHALL verify that no errors are thrown when invalid inputs are provided

### Requirement 9: Hydration Timer Validation

**User Story:** As a developer, I want to verify that the hydration reminder fires at the correct interval, so that periodic reminders work reliably

#### Acceptance Criteria

1. WHEN fake time advances by the hydration interval, THE Test Suite SHALL invoke the captured hydration timer callback
2. WHEN the hydration timer callback executes, THE Timer Manager SHALL invoke the `onHydration` callback
3. WHEN the hydration interval is set to 60 minutes, THE Test Suite SHALL verify that advancing fake time by 60 minutes triggers `onHydration`
4. THE Test Suite SHALL verify that `onHydration` is not invoked before the full interval elapses
5. THE Test Suite SHALL verify that `onHydration` is invoked repeatedly at the configured interval

### Requirement 10: Hydration Interval Configuration Validation

**User Story:** As a developer, I want to verify that updating the hydration interval works correctly, so that users can customize reminder frequency

#### Acceptance Criteria

1. WHEN `setHydrationInterval` is invoked with a valid minute value, THE Timer Manager SHALL clear the existing hydration timer
2. WHEN `setHydrationInterval` is invoked with a valid minute value, THE Fake Timer SHALL capture a `clearInterval` call
3. WHEN `setHydrationInterval` is invoked with a valid minute value, THE Timer Manager SHALL create a new hydration timer with the new interval
4. WHEN `setHydrationInterval` is invoked with a valid minute value, THE Fake Timer SHALL capture a new `setInterval` call
5. WHEN the new hydration interval elapses, THE Test Suite SHALL verify that `onHydration` is invoked at the new frequency
6. WHEN `setHydrationInterval` is invoked with a positive integer value, THE Timer Manager SHALL accept the value

### Requirement 11: Hydration Interval Input Validation

**User Story:** As a developer, I want to verify that invalid hydration interval inputs are handled gracefully, so that the timer remains functional

#### Acceptance Criteria

1. WHEN `setHydrationInterval` is invoked with zero minutes, THE Timer Manager SHALL ignore the value and preserve the existing interval
2. WHEN `setHydrationInterval` is invoked with negative minutes, THE Timer Manager SHALL ignore the value and preserve the existing interval
3. WHEN `setHydrationInterval` is invoked with non-numeric minutes, THE Timer Manager SHALL ignore the value and preserve the existing interval
4. WHEN `setHydrationInterval` is invoked with invalid input, THE Fake Timer SHALL not capture any new timer operations
5. THE Test Suite SHALL verify that no errors are thrown when invalid inputs are provided

### Requirement 12: Hydration Calibration Suppression

**User Story:** As a developer, I want to verify that hydration reminders are suppressed during calibration, so that reminders don't interrupt the calibration process

#### Acceptance Criteria

1. WHEN `setCalibrating(true)` is invoked, THE Timer Manager SHALL set an internal calibration flag
2. WHEN the hydration timer callback executes while calibrating, THE Timer Manager SHALL not invoke `onHydration`
3. WHEN `setCalibrating(false)` is invoked, THE Timer Manager SHALL clear the calibration flag
4. WHEN the hydration timer callback executes after calibration ends, THE Timer Manager SHALL resume invoking `onHydration`

### Requirement 13: Manual Hydration Trigger Validation

**User Story:** As a developer, I want to verify that manually triggering hydration reminders works, so that on-demand reminders can be tested

#### Acceptance Criteria

1. WHEN `triggerHydration` is invoked, THE Timer Manager SHALL invoke the `onHydration` callback immediately
2. WHEN `triggerHydration` is invoked while calibrating, THE Timer Manager SHALL not invoke `onHydration`
3. THE Test Suite SHALL verify that manual triggering does not interfere with the automatic hydration timer

### Requirement 14: Break Phase Detection Validation

**User Story:** As a developer, I want to verify that break phase detection works correctly, so that dependent systems can query the current phase

#### Acceptance Criteria

1. WHEN the Timer Manager is in Focus phase, THE `isBreakActive` method SHALL return `false`
2. WHEN the Timer Manager is in Break phase, THE `isBreakActive` method SHALL return `true`
3. WHEN the phase switches from Focus to Break, THE Test Suite SHALL verify that `isBreakActive` returns `true`
4. WHEN the phase switches from Break to Focus, THE Test Suite SHALL verify that `isBreakActive` returns `false`

### Requirement 15: Multiple Timer Coordination

**User Story:** As a developer, I want to verify that Pomodoro and hydration timers operate independently, so that both systems work correctly in parallel

#### Acceptance Criteria

1. WHEN both Pomodoro and hydration timers are active, THE Fake Timer SHALL track both timer handles separately
2. WHEN the Pomodoro timer is reset, THE Test Suite SHALL verify that the hydration timer remains active
3. WHEN the hydration interval is changed, THE Test Suite SHALL verify that the Pomodoro timer is unaffected
4. THE Test Suite SHALL verify that both callbacks can fire in the same test execution without interference

### Requirement 16: Callback Invocation Verification

**User Story:** As a developer, I want to verify that all callbacks are invoked with correct parameters, so that integration with the UI works reliably

#### Acceptance Criteria

1. WHEN `onPomodoroTick` is invoked, THE Test Suite SHALL verify that the callback receives an object with `time`, `phase`, `pct`, and `running` properties
2. WHEN `onPhaseSwitch` is invoked, THE Test Suite SHALL verify that the callback receives the phase name as the first argument and duration as the second argument
3. WHEN `onHydration` is invoked, THE Test Suite SHALL verify that the callback is invoked with no arguments
4. THE Test Suite SHALL verify that callback invocations occur in the expected sequence during phase transitions

### Requirement 17: Test Organization and Coverage

**User Story:** As a developer, I want tests to be organized logically with comprehensive coverage, so that the test suite is maintainable and reliable

#### Acceptance Criteria

1. THE Test Suite SHALL organize tests using `describe` blocks for logical grouping by feature area
2. THE Test Suite SHALL use descriptive test names in `it` blocks that clearly state the behavior being tested
3. THE Test Suite SHALL cover all public methods exposed by the Timer Manager
4. THE Test Suite SHALL cover both valid and invalid input scenarios for configuration methods
5. THE Test Suite SHALL cover phase transition edge cases including timer expiration
6. THE Test Suite SHALL verify both callback invocations and internal state changes where applicable
