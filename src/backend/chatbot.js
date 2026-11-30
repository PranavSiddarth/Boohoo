// ══════════════════════════════════════════════════════════
//  KIROWEEN STUDY COMPANION — chatbot.js
//  Gemini-powered study chatbot + screen-share helper.
//  ES module; imported by backend.js.
// ══════════════════════════════════════════════════════════

'use strict';

/* ─── Conversation history (last 10 messages) ──────────── */
const _history = [];
const MAX_HISTORY = 10;
const MAX_MSG_CHARS = 2000;
const MIN_REQUEST_GAP_MS = 1500;

let _lastRequestTime = 0;
let _screenStream = null;        // MediaStream when sharing is on
let _screenEnabled = false;      // logical on/off flag
let _screenBtn = null;           // injected DOM button

/* ─── Model fallback list ───────────────────────────────── */
function getModelList() {
  const cfg = (typeof window !== 'undefined' && window.STUDY_CONFIG) || {};
  const primary = cfg.AI_MODEL || 'gemini-3.5-flash-lite';
  const fallbacks = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  // Deduplicate while preserving order
  const list = [primary, ...fallbacks];
  return [...new Map(list.map(m => [m, m])).values()];
}

/* ─── Search grounding flag ─────────────────────────────── */
function useSearchGrounding() {
  return !!(typeof window !== 'undefined' && window.STUDY_CONFIG?.USE_SEARCH_GROUNDING);
}

/* ─── Config helpers ────────────────────────────────────── */
function getApiKey() {
  return (typeof window !== 'undefined' && window.STUDY_CONFIG?.AI_API_KEY) || '';
}

function getProxyUrl() {
  return (typeof window !== 'undefined' && window.STUDY_CONFIG?.AI_PROXY_URL) || '';
}

function apiKeyMissing() {
  const key = getApiKey();
  return !key || key === 'PASTE_YOUR_KEY_HERE' || key.trim() === '';
}

/* ─── Rate limiting ─────────────────────────────────────── */
async function enforceRateLimit() {
  const now = Date.now();
  const wait = MIN_REQUEST_GAP_MS - (now - _lastRequestTime);
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  _lastRequestTime = Date.now();
}

/* ─── Capture one screen frame as JPEG base64 ──────────── */
async function captureScreenFrame() {
  if (!_screenStream || !_screenEnabled) return null;
  try {
    const track = _screenStream.getVideoTracks()[0];
    if (!track || track.readyState !== 'live') {
      await disableScreenContext();
      return null;
    }
    // ImageCapture API — most Chromium browsers support it
    if (typeof ImageCapture !== 'undefined') {
      const capture = new ImageCapture(track);
      const bitmap = await capture.grabFrame();
      const canvas = document.createElement('canvas');
      // Downscale to max 1024px wide
      const scale = Math.min(1, 1024 / bitmap.width);
      canvas.width  = Math.round(bitmap.width  * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx2d = canvas.getContext('2d');
      ctx2d.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      // Return as base64 JPEG (no data URI prefix — just the raw b64)
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      return dataUrl.split(',')[1]; // strip "data:image/jpeg;base64,"
    }
    // Fallback: video element approach
    const video = document.createElement('video');
    video.srcObject = new MediaStream([track]);
    video.muted = true;
    await new Promise((res, rej) => {
      video.onloadedmetadata = res;
      video.onerror = rej;
      video.play().catch(rej);
    });
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1024 / video.videoWidth);
    canvas.width  = Math.round(video.videoWidth  * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx2d = canvas.getContext('2d');
    ctx2d.drawImage(video, 0, 0, canvas.width, canvas.height);
    video.pause();
    video.srcObject = null;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    return dataUrl.split(',')[1];
  } catch (err) {
    console.warn('[Chatbot] Screen capture failed:', err.message);
    return null;
  }
}

/* ─── Build Gemini request body ─────────────────────────── */
function buildRequest(userText, imageB64, useSearch) {
  const systemInstruction = {
    parts: [{
      text: 'You are a friendly ghost study buddy. Help students with questions, formulas, concepts and homework. Be concise, accurate and step-by-step for problems. A light spooky tone is fine, but never at the cost of clarity.'
    }]
  };

  // Build conversation history turns
  const contents = _history.map(h => ({
    role: h.role,
    parts: [{ text: h.text }]
  }));

  // Build the new user turn parts
  const userParts = [];
  if (imageB64) {
    userParts.push({
      inline_data: {
        mime_type: 'image/jpeg',
        data: imageB64
      }
    });
  }
  userParts.push({ text: userText });

  contents.push({ role: 'user', parts: userParts });

  const body = {
    system_instruction: systemInstruction,
    contents,
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 1024,
    }
  };

  if (useSearch) {
    body.tools = [{ google_search: {} }];
  }

  return body;
}

/* ─── Call Gemini (one model, one search setting) ────────── */
async function callGemini(model, requestBody) {
  const proxyUrl = getProxyUrl();

  if (proxyUrl) {
    // Proxy mode: POST to our server, no key in browser
    const res = await fetch(proxyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, request: requestBody })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw Object.assign(new Error(`Proxy error ${res.status}`), { status: res.status, body: errText });
    }
    return res.json();
  }

  // Direct mode: key comes from config.js, never in URL
  const apiKey = getApiKey();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey   // header, NOT query string
    },
    body: JSON.stringify(requestBody)
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw Object.assign(new Error(`Gemini API error ${res.status}`), { status: res.status, body: errText });
  }
  return res.json();
}

/* ─── Extract text from Gemini response ─────────────────── */
function extractText(json) {
  try {
    return json?.candidates?.[0]?.content?.parts
      ?.map(p => p.text || '')
      .join('')
      .trim() || '';
  } catch {
    return '';
  }
}

function isNotFound(err) {
  return err.status === 404 || (err.body && /not found|not_found|does not exist|not available to new users|unavailable/i.test(err.body));
}

function isToolError(err) {
  return /grounding|quota|tool/i.test(err.body || '') ||
         err.status === 429 || err.status === 400 || err.status === 403;
}

/* ─── Main: getChatbotReply ─────────────────────────────── */
export async function getChatbotReply(message) {
  // Truncate overlong messages
  const userText = String(message).slice(0, MAX_MSG_CHARS);

  // Key check
  if (apiKeyMissing() && !getProxyUrl()) {
    return "👻 I need a Gemini API key to answer properly! Open src/backend/config.js and paste your key into the AI_API_KEY field. Get a free key at https://aistudio.google.com/app/apikey";
  }

  await enforceRateLimit();

  // Capture screen frame if sharing is active
  const imageB64 = await captureScreenFrame();

  const models = getModelList();
  let lastError = null;

  for (const model of models) {
    const withSearch = useSearchGrounding();

    // Attempt 1: with search grounding if enabled, without if not
    try {
      const body = buildRequest(userText, imageB64, withSearch);
      const json = await callGemini(model, body);
      const text = extractText(json);
      if (!text) continue;

      _history.push({ role: 'user',  text: userText });
      _history.push({ role: 'model', text });
      while (_history.length > MAX_HISTORY) _history.shift();
      return text;
    } catch (err) {
      lastError = err;

      if (isNotFound(err)) {
        // Model unavailable — try the next one
        continue;
      }

      if (withSearch && isToolError(err)) {
        // The search tool caused the failure — retry once without it
        try {
          const bodyNoSearch = buildRequest(userText, imageB64, false);
          const json2 = await callGemini(model, bodyNoSearch);
          const text2 = extractText(json2);
          if (text2) {
            _history.push({ role: 'user',  text: userText });
            _history.push({ role: 'model', text: text2 });
            while (_history.length > MAX_HISTORY) _history.shift();
            return text2;
          }
        } catch (err2) {
          lastError = err2;
          if (isNotFound(err2)) continue;
          // Retry also failed — fall through to error messages below
        }
      }

      // Plain 429 on a no-tool request: rate limit, don't switch models
      if (err.status === 429) {
        return "👻 The spirits are overwhelmed — I've hit a rate limit! Wait a moment and try again.";
      }
      if (err.status === 403) {
        return "🕯️ My key doesn't have permission for that. Check your Gemini API key in config.js.";
      }
      break;
    }
  }

  // All models failed
  console.error('[Chatbot] All models failed:', lastError);
  if (!navigator.onLine) {
    return "🌙 The spectral network is down — no internet connection. Check your connection and try again.";
  }
  return "👻 The ghost connection is haunted right now. Try again in a moment!";
}

/* ─── Screen share: enableScreenContext ─────────────────── */
export async function enableScreenContext(enabled) {
  _screenEnabled = !!enabled;

  if (!_screenEnabled) {
    await disableScreenContext();
    updateScreenBtn(false);
    return;
  }

  // Request screen share
  try {
    _screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    _screenStream.getVideoTracks()[0].addEventListener('ended', () => {
      _screenEnabled = false;
      _screenStream = null;
      updateScreenBtn(false);
      console.log('[Chatbot] Screen share ended by user');
    });
    updateScreenBtn(true);
    console.log('[Chatbot] Screen sharing started');
  } catch (err) {
    _screenEnabled = false;
    _screenStream = null;
    updateScreenBtn(false);
    if (err.name !== 'NotAllowedError') {
      console.warn('[Chatbot] getDisplayMedia failed:', err.message);
    }
  }
}

async function disableScreenContext() {
  if (_screenStream) {
    _screenStream.getTracks().forEach(t => t.stop());
    _screenStream = null;
  }
}

function updateScreenBtn(active) {
  if (!_screenBtn) return;
  _screenBtn.textContent = active ? '🖥️ Sharing ●' : '🖥️ Share screen';
  _screenBtn.style.background = active
    ? 'linear-gradient(135deg, #2a8a4a, #1a6a2a)'
    : 'linear-gradient(135deg, #2e2e3a, #3a3a4e)';
  _screenBtn.style.boxShadow = active ? '0 0 10px #2a8a4a66' : 'none';
  _screenBtn.title = active ? 'Screen sharing is ON — click to stop' : 'Share your screen so I can see your problem';
}

/* ─── Inject screen-share button into .chatbot-input-row ── */
export function injectScreenShareButton() {
  const row = document.querySelector('.chatbot-input-row');
  if (!row) {
    console.warn('[Chatbot] .chatbot-input-row not found — cannot inject screen-share button');
    return;
  }

  _screenBtn = document.createElement('button');
  _screenBtn.type = 'button';
  _screenBtn.textContent = '🖥️ Share screen';
  _screenBtn.title = 'Share your screen so I can see your problem';

  // Inline styles — size override as required, dark theme to match
  Object.assign(_screenBtn.style, {
    background:   'linear-gradient(135deg, #2e2e3a, #3a3a4e)',
    border:       '1px solid #4a4a60',
    borderRadius: '10px',
    color:        '#d4dde3',
    fontSize:     '0.68rem',
    padding:      '4px 8px',
    cursor:       'pointer',
    whiteSpace:   'nowrap',
    flexShrink:   '0',
    transition:   'background 0.2s, box-shadow 0.2s, transform 0.1s',
    height:       '34px',
    lineHeight:   '1',
  });

  _screenBtn.addEventListener('mouseover', () => {
    if (!_screenEnabled) _screenBtn.style.transform = 'scale(1.04)';
  });
  _screenBtn.addEventListener('mouseout', () => {
    _screenBtn.style.transform = 'scale(1)';
  });

  _screenBtn.addEventListener('click', async () => {
    if (_screenEnabled) {
      _screenEnabled = false;
      await disableScreenContext();
      updateScreenBtn(false);
    } else {
      await enableScreenContext(true);
    }
  });

  // Insert before the send button (last child of the row)
  const sendBtn = row.querySelector('button');
  if (sendBtn) {
    row.insertBefore(_screenBtn, sendBtn);
  } else {
    row.appendChild(_screenBtn);
  }
}
