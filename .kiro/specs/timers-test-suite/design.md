# Design Document: timers-test-suite

## Overview

This document describes the architecture and implementation plan for the test suite targeting `src/backend/timers.js`. The test file is `src/backend/timers.test.js` and uses only Node.js built-in modules (`node:test`, `node:assert`) with no external dependencies. Time is controlled via a synchronous fake-timer layer that patches the global `setInterval`/`clearInterval` before the module under test is imported, allowing all intervals — including the construction-time hydration timer — to be captured and driven manually.

## Architecture

```
src/backend/timers.test.js
├── Fake Timer Infrastructure   (top-level setup, beforeEach/afterEach)
│   ├── fakeIntervals[]          captured setInterval calls
│   ├── fakeClearedIds[]         captured clearInterval calls
│   └── fake setInterval/clearInterval replacements
│
├── describe("createTimers construction")
│   └── it("captures exactly one setInterval on creation")
│
├── describe("togglePomodoro")
│   ├── it("starts the timer, capturing a new setInterval")
│   ├── it("callback receives running=true after start")
│   ├── it("stops the timer, calling clearInterval")
│   └── it("callback receives running=false after stop")
│
├── describe("switchPhase")
│   ├── it("Focus→Break: updates state and invokes onPhaseSwitch('Break', breakMin)")
│   ├── it("Break→Focus: updates state and invokes onPhaseSwitch('Focus', focusMin)")
│   ├── it("isBreakActive reflects the current phase")
│   └── it("onPomodoroTick receives updated phase name after switch")
│
├── describe("setPomodoroTime — valid inputs")
│   ├── it("accepts any positive integer pair and updates remaining time")
│   └── it("emits onPomodoroTick reflecting new duration when stopped")
│
├── describe("setPomodoroTime — invalid inputs")
│   ├── it("ignores zero focus value, preserves existing duration")
│   ├── it("ignores negative focus value, preserves existing duration")
│   ├── it("ignores NaN focus value, preserves existing duration")
│   ├── it("ignores zero break value, preserves existing duration")
│   ├── it("ignores negative break value, preserves existing duration")
│   ├── it("ignores NaN break value, preserves existing duration")
│   └── it("throws no errors on any invalid input")
│
├── describe("resetPomodoro")
│   ├── it("stops a running timer and calls clearInterval")
│   ├── it("resets phase to Focus regardless of current phase")
│   ├── it("resets remaining time to focus duration")
│   └── it("emits onPomodoroTick with running=false")
│
├── describe("hydration timer — basic")
│   ├── it("fires onHydration when callback is invoked manually")
│   └── it("does NOT fire onHydration before callback is triggered")
│
├── describe("setHydrationInterval — valid inputs")
│   ├── it("clears the old timer and creates a new one at the new interval")
│   └── it("new interval fires onHydration at the new frequency")
│
├── describe("setHydrationInterval — invalid inputs")
│   ├── it("ignores zero, preserves existing interval")
│   ├── it("ignores negative values, preserves existing interval")
│   ├── it("ignores non-numeric values, preserves existing interval")
│   └── it("throws no errors on any invalid input")
│
├── describe("calibration suppression")
│   ├── it("suppresses onHydration while calibrating=true")
│   ├── it("resumes onHydration after calibrating=false")
│   └── it("triggerHydration is also suppressed during calibration")
│
├── describe("isBreakActive")
│   ├── it("returns false in Focus phase")
│   └── it("returns true in Break phase")
│
├── describe("multiple timer coordination")
│   ├── it("reset does not affect the hydration timer")
│   └── it("changing hydration interval does not affect Pomodoro state")
│
└── describe("callback shapes")
    ├── it("onPomodoroTick receives {time, phase, pct, running}")
    ├── it("onPhaseSwitch receives (phaseName, durationMinutes)")
    └── it("onHydration is called with zero arguments")
```

## Components and Interfaces

### 1. Fake Timer Infrastructure

Defined once at module scope, before any test blocks. The fake replaces `globalThis.setInterval` and `globalThis.clearInterval` so that every call made by `createTimers` — including the construction-time `setHydrationInterval(60)` — is captured synchronously.

**Data structures:**

```js
// Each entry: { id, callback, interval }
let fakeIntervals = [];
let fakeClearedIds = [];
let nextId = 1;
```

**Replacement functions (installed in `beforeEach`, restored in `afterEach`):**

```js
const originalSetInterval    = globalThis.setInterval;
const originalClearInterval  = globalThis.clearInterval;

function installFakeTimers() {
  fakeIntervals   = [];
  fakeClearedIds  = [];
  nextId = 1;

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

function restoreRealTimers() {
  globalThis.setInterval   = originalSetInterval;
  globalThis.clearInterval = originalClearInterval;
}
```

**Helpers exposed to tests:**

```js
// Return the most-recently registered interval entry.
function lastCaptured() { return fakeIntervals.at(-1); }

// Fire a captured callback N times (simulates N ticks of an interval).
function tick(entry, n = 1) {
  for (let i = 0; i < n; i++) entry.callback();
}
```

### 2. Callback Spies

Each test creates fresh spy functions inside the `createTimers` call. Spies record their invocation count and their most-recent arguments:

```js
function makeSpy() {
  const spy = (...args) => { spy.calls++; spy.lastArgs = args; };
  spy.calls    = 0;
  spy.lastArgs = undefined;
  return spy;
}
```

Usage in a test:

```js
const onTick   = makeSpy();
const onSwitch = makeSpy();
const onHydro  = makeSpy();

const tm = createTimers({
  onPomodoroTick: onTick,
  onPhaseSwitch:  onSwitch,
  onHydration:    onHydro,
});
```

### 3. Timer Manager Under Test

`createTimers` returns a plain object:

```js
{
  togglePomodoro,
  resetPomodoro,
  setPomodoroTime,
  setHydrationInterval,
  triggerHydration,
  switchPhase,
  isBreakActive,   // () => boolean
  setCalibrating,  // (flag: boolean) => void
}
```

All methods are synchronous except those that install intervals; no real time is ever waited on in tests.

### createTimers(callbacks) → TimerManager

| Callback | Signature | Purpose |
|---|---|---|
| `onPomodoroTick` | `({ time, phase, pct, running }) => void` | Fired on each second tick and on start/stop/reset/switch |
| `onPhaseSwitch` | `(phase: string, durationMin: number) => void` | Fired once per Focus↔Break transition |
| `onHydration` | `() => void` | Fired each time the hydration interval elapses |

### TimerManager public API

| Method | Parameters | Behaviour |
|---|---|---|
| `togglePomodoro()` | — | Starts if stopped; stops if running |
| `resetPomodoro()` | — | Clears interval, resets to Focus, emits tick |
| `setPomodoroTime(fMin, bMin)` | positive integers | Updates focus and break durations; rejects ≤0 or non-numeric |
| `setHydrationInterval(mins)` | positive integer | Clears old interval, creates new one; rejects ≤0 or non-numeric |
| `triggerHydration()` | — | Calls `onHydration` immediately unless calibrating |
| `switchPhase()` | — | Flips Focus↔Break, resets remaining, emits both callbacks |
| `isBreakActive()` | — | Returns `true` iff current phase is 'Break' |
| `setCalibrating(flag)` | boolean | Suppresses `onHydration` while `true` |

## Data Models

### PomodoroTickPayload

```js
{
  time:    string,  // "MM:SS", zero-padded
  phase:   string,  // "Focus" | "Break"
  pct:     number,  // 0–100 inclusive, remaining / total * 100
  running: boolean,
}
```

### FakeCapturedInterval

```js
{
  id:       number,   // numeric handle returned by fake setInterval
  callback: function, // the closure registered by timers.js
  interval: number,   // milliseconds (e.g. 1000, 3600000)
}
```

## Error Handling

### Invalid configuration inputs

`setPomodoroTime` and `setHydrationInterval` both use `parseInt(value, 10)` and guard with `if (value > 0)`. Any input that parses to `NaN`, `0`, or a negative integer is silently ignored; the existing state is left unchanged and no error is thrown.

Test approach: call each method with `0`, `-1`, and `'abc'` (which produces `NaN` after parseInt), then assert that:
- the duration/interval variable is unchanged (verified via the `onPomodoroTick` payload),
- no new `setInterval` or `clearInterval` entries appear in the fake tracking arrays,
- no exception propagates.

### Missing callbacks

All three callbacks are guarded with `&&` before invocation (`onPomodoroTick && onPomodoroTick(...)`), so passing `undefined` for any callback is safe. Tests do not need to cover this path explicitly, but all test factories provide spies for all three callbacks to avoid masking real bugs.

## Testing Strategy

### Unit Test Approach

The test suite uses Node.js built-in `node:test` and `node:assert` modules exclusively. All tests are synchronous unit tests that verify:

1. **Callback invocation verification**: Spy functions track call counts and arguments to verify the Timer Manager invokes callbacks at the correct times with correct parameters.

2. **State verification**: Public methods like `isBreakActive()` are used to verify internal state transitions.

3. **Timer operation tracking**: The fake timer infrastructure captures all `setInterval` and `clearInterval` calls, allowing verification that timers are created and cleared correctly.

4. **Input validation**: Both valid and invalid inputs are tested to ensure robust error handling.

### Test Organization

Tests are grouped by feature area using `describe` blocks:
- Construction-time behavior
- Toggle/reset operations  
- Phase switching
- Configuration with valid inputs
- Configuration with invalid inputs
- Hydration timer behavior
- Calibration mode
- Multiple timer coordination
- Callback payload verification

### Edge Cases Covered

- **Timer expiry**: Simulated by ticking the Pomodoro callback until remaining time reaches zero
- **Invalid configuration**: Zero, negative, and non-numeric inputs for all configuration methods
- **Phase transitions**: Both Focus→Break and Break→Focus paths
- **Calibration suppression**: Both automatic and manual hydration triggers while calibrating
- **Multiple timers**: Verifying Pomodoro and hydration timers operate independently

### Fake Timer Rationale

Fake timers are essential because:
1. The module creates a hydration timer at construction time (before any test code runs)
2. Real timers would make tests slow and non-deterministic
3. Direct control over time progression allows precise testing of countdown logic
4. Synchronous execution simplifies test logic and debugging

## Implementation Notes

### ES module import

`timers.js` uses `export function createTimers(...)`. The test file must use:

```js
import { createTimers } from './timers.js';
```

Node.js requires `--experimental-vm-modules` or `"type": "module"` in `package.json` to run `.js` files as ES modules. Because `package.json` already sets `"main": "main.js"` without `"type": "module"`, the test runner command must pass `--input-type=module` or the test file should use the `.mjs` extension. The simplest approach is to run:

```
node --experimental-vm-modules --test src/backend/timers.test.js
```

### Fake timer ordering

The fake replacements must be installed *before* `createTimers` is called. Because ES module imports are hoisted, the patch must be applied at module evaluation time (top-level code before the first `describe` block) and the `createTimers` call must happen inside a test body or `beforeEach` hook, not at import time.

### switchPhase direct call vs. timer expiry

The requirements call for testing both: (a) direct `switchPhase()` invocation and (b) timer expiry (Requirement 4.5 and 5.x). Both paths share the same `switchPhase` function in the implementation. Direct invocation is used for the phase-switch unit tests; timer expiry is simulated by ticking the Pomodoro callback `remaining` times until `remaining` reaches zero, which then calls `switchPhase` internally.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Pomodoro tick payload is well-formed

*For any* state the Timer Manager is in when `onPomodoroTick` fires, the callback argument SHALL be an object containing a `time` string in `"MM:SS"` format, a `phase` string equal to `"Focus"` or `"Break"`, a `pct` number in the range [0, 100] inclusive, and a `running` boolean.

**Validates: Requirements 16.1**

---

### Property 2: Phase switch payload is well-formed

*For any* phase transition (Focus→Break or Break→Focus), `onPhaseSwitch` SHALL be invoked with a string phase name as the first argument and a positive integer minute value as the second argument, where the minute value matches the configured duration for the new phase.

**Validates: Requirements 5.2, 5.4, 16.2**

---

### Property 3: Invalid setPomodoroTime inputs are silently ignored

*For any* call to `setPomodoroTime` where either argument is zero, negative, or non-numeric (NaN), the Timer Manager SHALL preserve the existing focus and break durations unchanged, SHALL NOT create or clear any timer intervals, and SHALL NOT throw an exception.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7**

---

### Property 4: Invalid setHydrationInterval inputs are silently ignored

*For any* call to `setHydrationInterval` where the argument is zero, negative, or non-numeric (NaN), the Timer Manager SHALL preserve the existing hydration interval unchanged, SHALL NOT register any new timer operations, and SHALL NOT throw an exception.

**Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.5**

---

### Property 5: Reset always returns to initial Focus state

*For any* internal state (any phase, any remaining time, running or stopped), calling `resetPomodoro` SHALL result in `isBreakActive()` returning `false`, the `onPomodoroTick` payload reporting `phase === "Focus"` and `running === false`, and the remaining time being reset to the configured focus duration.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.6**

---

### Property 6: Calibration suppresses all hydration callbacks

*For any* invocation of `triggerHydration` or expiry of the hydration timer while `setCalibrating(true)` has been called and `setCalibrating(false)` has not yet been called, `onHydration` SHALL NOT be invoked.

**Validates: Requirements 12.2, 13.2**

---

### Property 7: Valid setPomodoroTime updates durations and remaining time

*For any* pair of positive integer values `(fMin, bMin)`, calling `setPomodoroTime(fMin, bMin)` while the timer is stopped SHALL update the remaining time to `fMin * 60` seconds and the `onPomodoroTick` payload SHALL reflect `time === "${fMin}:00"` with `pct === 100`.

**Validates: Requirements 7.1, 7.2, 7.3, 7.4**

---

### Property 8: Valid setHydrationInterval replaces the interval

*For any* positive integer `mins`, calling `setHydrationInterval(mins)` SHALL clear the previously registered hydration timer (capturing one `clearInterval` call) and register a new interval of `mins * 60 * 1000` ms (capturing one new `setInterval` call), so that subsequently invoking the new callback triggers `onHydration`.

**Validates: Requirements 10.1, 10.3, 10.5**
