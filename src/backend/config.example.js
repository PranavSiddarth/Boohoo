// ══════════════════════════════════════════════════════════
//  KIROWEEN STUDY COMPANION — config.example.js
//  This file IS committed.  Copy it to config.js and fill
//  in your real Gemini API key.  Never commit config.js.
//
//  Get a free key at: https://aistudio.google.com/app/apikey
// ══════════════════════════════════════════════════════════

window.STUDY_CONFIG = {
  // Paste your Gemini API key here (in config.js, not here)
  AI_API_KEY:   "PASTE_YOUR_KEY_HERE",

  // Model to use; falls back to gemini-3.5-flash-lite then gemini-3.8-flash
  AI_MODEL:     "gemini-3.5-flash-lite",

  // Optional: URL of a server-side proxy that holds the key.
  // If set, the browser sends requests here and the key never
  // leaves the server.  Leave empty to call Gemini directly.
  AI_PROXY_URL: "",

  // Set to true only if your API tier supports Google Search grounding.
  // The free tier does not; leave this false to avoid quota errors.
  USE_SEARCH_GROUNDING: false
};
