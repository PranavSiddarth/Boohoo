# Boohoo Architecture & Privacy Rules
- Privacy: All webcam drowsiness detection runs 100% on-device in RAM. Never save video frames to disk, localStorage, or upload them anywhere.
- Theme: Strictly follow the Mist & Charcoal color palette (#14151a, #1c1d24, #252730, #b8c4cc, #eef2f5).
- States: Maintain exactly two alert states: DROWSY and ASLEEP.
- Structure: Keep detection/timers in src/backend/ and UI/overlays/audio in src/frontend/.
