# Kiroween Study Companion — Backend

## Overview

The backend lives entirely in `src/backend/` and runs in the browser as ES modules. It adds three features to the existing frontend:

1. **Drowsiness & sleep detection** — MediaPipe tracks your face, pose and hands via webcam. Two states can be sent: `DROWSY` (you're nodding off) and `ASLEEP` (you've fallen asleep). The frontend handles all sounds and visuals when these fire.
2. **AI study chatbot** — Powered by Google Gemini (free tier). Answers homework questions, formulas and concepts. Optionally sees your screen.
3. **Hydration reminders** — A repeating timer dispatches the `HYDRATION_REMINDER` event that the frontend already listens for.

---

## File structure

```
src/backend/
├── backend.js          Main entry point (ES module). Auto-initialises on load.
├── detection.js        Camera, MediaPipe, calibration, state machine.
├── chatbot.js          Gemini chatbot + screen-share capture.
├── timers.js           Hydration timer + Pomodoro break detection.
├── config.js           ⚠️  Your real API key. NEVER committed. Git-ignored.
├── config.example.js   Shape of config.js, with placeholder values. Committed.
└── README.md           This file.
```

---

## Setup

### 1. Copy config and add your API key

```bash
cp src/backend/config.example.js src/backend/config.js
```

Then open `src/backend/config.js` and replace `PASTE_YOUR_KEY_HERE` with your Gemini API key.

**Get a free key:** Go to [https://aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey), sign in with a Google account, and create an API key. The free tier is sufficient.

> ⚠️ **Never commit `config.js`.** It is in `.gitignore`. Committing an API key to git exposes it publicly and can result in unexpected charges.

### 2. Run a local HTTP server

The webcam API only works on `http://localhost` or `https://`. Open a terminal in the **project root** (not inside `src/`) and run:

**macOS / Linux:**
```bash
python3 -m http.server 8000
```

**Windows:**
```bash
python -m http.server 8000
```

Then open: [http://localhost:8000/src/frontend/only/](http://localhost:8000/src/frontend/only/)

> Opening `index.html` directly as a `file://` URL will block camera access and module imports.

---

## How the two states work

### DROWSY

Fires **once** when, relative to your personal calibration baseline, the backend detects a **sustained drowsiness pattern** over a 60-second rolling window:

- Eyes closed more than 25% of the window, **or**
- Three or more slow long blinks (0.5–2 s each) within 30 seconds, **or**
- Three or more head nods (dipping forward past baseline) within 60 seconds.

After firing, DROWSY is disarmed until a normal blink pattern returns for 60 continuous seconds.

### ASLEEP

Fires **once** when:

- Eyes are continuously closed for 9 seconds (default), **or**
- Head is slumped/rolled far past baseline with no movement for 10 seconds, **or**
- No face and no hand detected, body motionless for 20 seconds.

After ASLEEP fires, the backend sends nothing more until you are clearly awake: eyes open, head upright near baseline, and visible movement for 3 continuous seconds.

### Exceptions (never fire while these are active)

| Exception | Condition |
|-----------|-----------|
| **Break** | `#pomo-phase-label` text is "Break", or a `POMODORO_TIMER` event was received and the break hasn't ended yet. |
| **Working** | Head is tilted down but hands are visible and moving (writing/typing). |
| **User away** | No face and no body detected for more than 8 seconds. |
| **Brief dropout** | Face drops for under 8 seconds (sneeze, turning away) — ignored silently. |

---

## Config thresholds

All tunable numbers are in `detection.js` → `export const CONFIG` and are also accessible at runtime as `window.StudyBackend.config`. Change them in the browser console without reloading:

```js
StudyBackend.config.asleepEyesClosedSeconds = 5   // fire ASLEEP after 5s instead of 9s
StudyBackend.config.drowsyEyeClosedFraction = 0.3  // eyes closed 30% of window
StudyBackend.config.detectionFPS = 10              // reduce CPU usage
```

| Key | Default | Meaning |
|-----|---------|---------|
| `detectionFPS` | 12 | Frame rate for MediaPipe inference |
| `calibrationSeconds` | 10 | Length of the initial calibration phase |
| `drowsyWindowSeconds` | 60 | Rolling window for drowsy detection |
| `drowsyEyeClosedFraction` | 0.25 | Fraction of window eyes must be closed |
| `drowsySlowBlinkMin` | 0.5 | Min seconds for a "slow" blink |
| `drowsySlowBlinkMax` | 2.0 | Max seconds for a "slow" blink |
| `drowsySlowBlinkCountIn30s` | 3 | Slow blinks in 30 s to trigger DROWSY |
| `drowsyNodCountIn60s` | 3 | Head nods in 60 s to trigger DROWSY |
| `drowsyNodDipDeg` | 12 | Degrees of forward pitch = one nod |
| `drowsyRearmSeconds` | 60 | Normal blink time before DROWSY re-arms |
| `asleepEyesClosedSeconds` | 9 | Continuous closure before ASLEEP fires |
| `asleepSlumpDeg` | 35 | Degrees of slump past baseline |
| `asleepSlumpMotionSeconds` | 10 | Slump + motionless duration for ASLEEP |
| `asleepNoFaceHandSeconds` | 20 | No face/hand + motionless for ASLEEP |
| `awakeAgainSeconds` | 3 | Eyes open + upright + moving to re-arm |
| `awayDropoutIgnoreSeconds` | 8 | Absence before "user away" mode |
| `awayReturnSettleSeconds` | 5 | Settling time after returning |
| `workingHandMovementThreshold` | 0.015 | Hand movement to count as "working" |

---

## `window.StudyBackend` API

| Method | Description |
|--------|-------------|
| `start()` | Start tracking (called automatically on page load) |
| `stop()` | Stop all tracking and timers |
| `recalibrate()` | Show calibration overlay and redo baseline measurement |
| `forceState("DROWSY" \| "ASLEEP")` | Instantly trigger a state (for testing) |
| `debug(true \| false)` | Toggle the corner debug overlay (Shift+D also works) |
| `enableScreenContext(true \| false)` | Turn screen sharing on/off programmatically |
| `config` | Object of all tunable thresholds (writable at runtime) |

---

## Testing DROWSY and ASLEEP

**Quickest method — use `forceState`:**
```js
StudyBackend.forceState('DROWSY')   // peek ghost appears
StudyBackend.forceState('ASLEEP')   // jump scare fires
```

**Or use the on-screen Test Panel** (top-right corner of the page):
- "😴 Trigger DROWSY" button
- "💀 Trigger ASLEEP" button

**To test natural detection:**
1. After calibration completes, close your eyes and keep them closed for 10 seconds → ASLEEP fires.
2. Keep your eyes half-closed and nod your head three times in a minute → DROWSY fires.
3. Enable debug overlay (`Shift+D`) to see live eye-blend scores, head angles, and internal state.

---

## Network allowlist

The backend contacts **only** these hosts:

| Host | Purpose |
|------|---------|
| `cdn.jsdelivr.net` | MediaPipe Tasks Vision JS (pinned to `@0.10.14`) |
| `storage.googleapis.com` | MediaPipe model files (.task) |
| `generativelanguage.googleapis.com` | Gemini API (direct mode) |
| *(your proxy URL)* | Optional server-side proxy (if `AI_PROXY_URL` is set) |

No analytics, telemetry, fonts, or other third-party calls are made.

---

## Security

- **Never commit `config.js`.** It is in `.gitignore`. If you accidentally commit it, rotate your API key immediately at [https://aistudio.google.com/](https://aistudio.google.com/).
- The API key is sent only in the `x-goog-api-key` HTTP header, never in URLs or logged to the console.
- Camera frames are processed in memory only. They are never stored (no localStorage, IndexedDB, cookies) and never uploaded anywhere.
- Screen frames are captured only while the user has the "🖥️ Share screen" toggle active, and only the moment a chat message is sent. They go to the AI as inline data for that single request and are immediately discarded.
- All DOM is built with `createElement` / `textContent`. No `innerHTML`, `eval`, `new Function`, or `document.write` are used anywhere.
- CDN dependencies are pinned to an exact version (`@mediapipe/tasks-vision@0.10.14`). Never use `latest`.
- The chatbot returns plain text strings only. It cannot trigger actions, navigate, or run code.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Calibration overlay never loads models | Check the browser console for CORS or network errors; ensure you're on `localhost` not `file://` |
| "PASTE_YOUR_KEY_HERE" error in chatbot | Copy `config.example.js` to `config.js` and add your real key |
| Camera permission denied | Click "Try again" in the overlay, or check browser site permissions |
| `getChatbotReply` returns a rate-limit message | The free Gemini tier has per-minute limits; wait a few seconds |
| DROWSY fires too easily / too rarely | Adjust `drowsyEyeClosedFraction` or `drowsySlowBlinkCountIn30s` in `StudyBackend.config` |
| ASLEEP fires too fast | Increase `asleepEyesClosedSeconds` in `StudyBackend.config` |
