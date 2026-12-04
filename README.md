# Boohoo

A Mist & Charcoal background desktop study guard that keeps on-device webcam drowsiness detection running silently while you study in any app.

## Download & Run (No Terminal Required)
1. Open the **Releases** section on the right side of this GitHub page.
2. Download **Boohoo-1.0.0-arm64.dmg** (Apple Silicon Mac) or **Boohoo.Setup.1.0.0.exe** / **Boohoo.1.0.0.exe** (Windows).
3. **First-time open (unsigned hackathon build):**
   - **Windows:** If Microsoft Defender SmartScreen pops up, click **More info → Run anyway**.
   - **macOS:** Drag **Boohoo** into Applications, then run `xattr -cr /Applications/Boohoo.app` once in Terminal before opening.
4. **Or run directly from source:** `npm install && npm start` (no OS warnings).

## How It Works
- **Background Guard**: Open Boohoo to calibrate your face for 10 seconds and adjust settings, then click **Minimize to Overlay**. Detection keeps running silently in the background with 100% on-device MediaPipe vision (no video ever leaves your laptop).
- **Transparent Always-On-Top Overlays**: Only the compact Mist & Charcoal gradient-drop Pomodoro meter (with your live reading ghost on top), hourly top-of-screen hydration dropdown, center-right drowsy peeking ghost, and friendly wake-up jumpscare/roaming ghost appear over your study apps.
- **Smart Exceptions**: Automatically pauses during Pomodoro breaks, when you step away for water/washroom, or when you're bending down to write with active hand movement.

## Project Structure
- `src/backend/` — On-device dual-signal drowsiness detection (`detection.js`), Pomodoro & hydration timers (`timers.js`), and contract bridge (`backend.js`).
- `src/frontend/` — Mist & Charcoal main control window (`index.html`, `styles.css`, `app.js`) and transparent always-on-top overlays (`overlay.html`, `overlay.css`, `overlay.js`).
- `main.js` & `preload.js` — Electron desktop shell, tray icon, and click-through overlay window.
