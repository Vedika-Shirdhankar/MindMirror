// lib/api.js — MindMirror frontend API client and shared UI constants

// In production (Vercel), VITE_API_URL is set to the Render backend URL.
// In development, Vite's proxy forwards /api → localhost:4000, so we use the relative path.
const BASE_URL = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL}/api`
  : '/api';

// ── Shared UI Constants ──────────────────────────────────────────────────────

export const THEMES = {
  fear_of_failure:  { label: 'Fear of failure',  color: '#7F77DD' },
  career_anxiety:   { label: 'Career anxiety',   color: '#1D9E75' },
  self_worth:       { label: 'Self-worth',        color: '#D4537E' },
  loneliness:       { label: 'Loneliness',        color: '#EF9F27' },
  overwhelm:        { label: 'Overwhelm',         color: '#D85A30' },
  relationship:     { label: 'Relationship',      color: '#5DCAA5' },
  academic:         { label: 'Academic',           color: '#AFA9EC' },
  regret:           { label: 'Regret',             color: '#FAC775' },
};

export const TRIGGERS = {
  academics: 'Academics',
  placements: 'Placements',
  family: 'Family',
  health: 'Health',
  relationships: 'Relationships',
  self_esteem: 'Self-esteem',
  future_uncertainty: 'Future uncertainty',
  finances: 'Finances',
  social: 'Social',
  work: 'Work',
};

export const COPING_LABELS = {
  journaling:          'Journaling',
  exercise:            'Exercise',
  meditation:          'Meditation',
  talking_to_friend:   'Talking to a friend',
  structured_planning: 'Structured planning',
  taking_a_break:      'Taking a break',
  studying:            'Studying',
  creative_work:       'Creative work',
};

export const RISK_COLORS = {
  none: '#5DCAA5',
  low: '#AFA9EC',
  moderate: '#EF9F27',
  high: '#E24B4A',
};

export const EMOTION_META = {
  joy:        { label: 'Joy',        emoji: '✨' },
  sadness:    { label: 'Sadness',    emoji: '💧' },
  anger:      { label: 'Anger',      emoji: '🔥' },
  fear:       { label: 'Fear',       emoji: '😨' },
  anxiety:    { label: 'Anxiety',    emoji: '🌀' },
  shame:      { label: 'Shame',      emoji: '🫥' },
  guilt:      { label: 'Guilt',      emoji: '🪨' },
  loneliness: { label: 'Loneliness', emoji: '🌙' },
  relief:     { label: 'Relief',     emoji: '🌤️' },
  hope:       { label: 'Hope',       emoji: '🌱' },
  frustration:{ label: 'Frustration',emoji: '⚡' },
  numbness:   { label: 'Numbness',   emoji: '🩶' },
  gratitude:  { label: 'Gratitude',  emoji: '🌸' },
  overwhelm:  { label: 'Overwhelm',  emoji: '🌊' },
  calm:       { label: 'Calm',       emoji: '🌿' },
};

export const CALENDAR_MOOD_PALETTE = {
  calm: {
    id: 'calm',
    label: 'Calm & Grounded',
    color: '#529672',
    bg: 'rgba(82, 150, 114, 0.15)',
    border: 'rgba(82, 150, 114, 0.35)',
    glow: 'rgba(82, 150, 114, 0.25)',
    emoji: '🌿',
    emotions: ['calm', 'relief'],
  },
  joy: {
    id: 'joy',
    label: 'Joy & Gratitude',
    color: '#D4637B',
    bg: 'rgba(212, 99, 123, 0.15)',
    border: 'rgba(212, 99, 123, 0.35)',
    glow: 'rgba(212, 99, 123, 0.25)',
    emoji: '✨',
    emotions: ['joy', 'gratitude', 'hope'],
  },
  reflective: {
    id: 'reflective',
    label: 'Reflective & Mixed',
    color: '#8A76C9',
    bg: 'rgba(138, 118, 201, 0.15)',
    border: 'rgba(138, 118, 201, 0.35)',
    glow: 'rgba(138, 118, 201, 0.25)',
    emoji: '🪞',
    emotions: ['numbness'],
  },
  anxiety: {
    id: 'anxiety',
    label: 'Anxiety & Overwhelm',
    color: '#D9822B',
    bg: 'rgba(217, 130, 43, 0.15)',
    border: 'rgba(217, 130, 43, 0.35)',
    glow: 'rgba(217, 130, 43, 0.25)',
    emoji: '🌀',
    emotions: ['anxiety', 'fear', 'overwhelm'],
  },
  sadness: {
    id: 'sadness',
    label: 'Low Mood & Tender',
    color: '#655DC6',
    bg: 'rgba(101, 93, 198, 0.15)',
    border: 'rgba(101, 93, 198, 0.35)',
    glow: 'rgba(101, 93, 198, 0.25)',
    emoji: '💧',
    emotions: ['sadness', 'shame', 'guilt', 'loneliness'],
  },
  frustration: {
    id: 'frustration',
    label: 'Frustration & Tension',
    color: '#C64F42',
    bg: 'rgba(198, 79, 66, 0.15)',
    border: 'rgba(198, 79, 66, 0.35)',
    glow: 'rgba(198, 79, 66, 0.25)',
    emoji: '⚡',
    emotions: ['anger', 'frustration'],
  },
};

export function getMoodPaletteForEmotion(emotion) {
  if (!emotion) return CALENDAR_MOOD_PALETTE.calm;
  const em = String(emotion).toLowerCase().trim();
  for (const key of Object.keys(CALENDAR_MOOD_PALETTE)) {
    if (CALENDAR_MOOD_PALETTE[key].emotions.includes(em)) {
      return CALENDAR_MOOD_PALETTE[key];
    }
  }
  return CALENDAR_MOOD_PALETTE.reflective;
}

export const DISTORTION_LABELS = {
  catastrophizing: 'Catastrophizing',
  black_and_white_thinking: 'All-or-nothing thinking',
  overgeneralization: 'Overgeneralizing',
  mind_reading: 'Mind reading',
  fortune_telling: 'Fortune telling',
  should_statements: '"Should" statements',
  personalization: 'Personalizing',
  emotional_reasoning: 'Emotional reasoning',
  labeling: 'Self-labeling',
  discounting_positives: 'Discounting the positives',
};

// ── Auth Helpers ─────────────────────────────────────────────────────────────

export function getToken() {
  return localStorage.getItem('mm_token');
}

export function isLoggedIn() {
  return !!getToken();
}

export function logout() {
  localStorage.removeItem('mm_token');
}

// ── Core API Request Handler ──────────────────────────────────────────────────

async function request(path, options = {}) {
  const token = getToken();
  const headers = {
    ...(options.headers || {}),
  };
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    let errorMessage = errorBody.error || errorBody.message;
    if (Array.isArray(errorBody.details) && errorBody.details.length > 0) {
      const detailsStr = errorBody.details
        .map(d => `${d.field ? `${d.field}: ` : ''}${d.message}`)
        .join(', ');
      errorMessage = `${errorMessage ? `${errorMessage} (${detailsStr})` : detailsStr}`;
    }
    throw new Error(errorMessage || `Request failed with status ${response.status}`);
  }

  return response.json();
}

// ── API Operations ────────────────────────────────────────────────────────────

// 1. Auth Operations
export async function login(email, password) {
  const data = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  if (data.token) {
    localStorage.setItem('mm_token', data.token);
  }
  return data.user;
}

export async function signup(name, email, password) {
  const data = await request('/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ name, email, password }),
  });
  if (data.token) {
    localStorage.setItem('mm_token', data.token);
  }
  return data.user;
}

export async function googleAuth(credential, accessToken) {
  const data = await request('/auth/google', {
    method: 'POST',
    body: JSON.stringify({ credential, accessToken }),
  });
  if (data.token) {
    localStorage.setItem('mm_token', data.token);
  }
  return data;
}

export async function getMe() {
  const data = await request('/auth/me');
  return data.user;
}

export async function changePassword(currentPassword, newPassword) {
  return request('/auth/change-password', {
    method: 'PUT',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function deleteAccount(password) {
  return request('/users/me', {
    method: 'DELETE',
    body: JSON.stringify({ password }),
  });
}

/**
 * Downloads the user's full data export as a JSON file via a browser save prompt.
 */
export async function exportUserData() {
  const token = getToken();
  const response = await fetch(`${BASE_URL}/users/me/export`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Request failed with status ${response.status}`);
  }
  const blob = await response.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'mindmirror-export.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

// 2. Journal Entry Operations
export async function getEntries() {
  const data = await request('/journal');
  return data.entries || [];
}

export async function addEntry({ text, copingUsed, mood, date }) {
  const data = await request('/journal', {
    method: 'POST',
    body: JSON.stringify({ text, copingUsed, mood, date }),
  });
  return {
    entry: data.entry,
    aiError: data.aiError,
    support: data.support,
    recommendedVideos: data.recommendedVideos || [],
    mlAnalysis: data.mlAnalysis,
    mlAvailable: data.mlAvailable,
  };
}

export async function getCalendarData(year, month, timezone) {
  const tz = timezone || (typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC');
  const params = new URLSearchParams();
  if (year) params.append('year', year);
  if (month) params.append('month', month);
  if (tz) params.append('timezone', tz);
  return request(`/journal/calendar?${params.toString()}`);
}

export async function generateMonthlyReflection(year, month, forceRegenerate = false) {
  const timezone = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';
  return request('/journal/calendar/reflection', {
    method: 'POST',
    body: JSON.stringify({ year, month, timezone, forceRegenerate }),
  });
}

export async function deleteEntry(id) {
  return request(`/journal/${id}`, {
    method: 'DELETE',
  });
}

export async function markEntryResolved(id, resolvedNote = '') {
  const data = await request(`/journal/${id}/resolve`, {
    method: 'PATCH',
    body: JSON.stringify({ resolvedNote }),
  });
  return data.entry;
}

export async function togglePinEntry(id) {
  const data = await request(`/journal/${id}/pin`, {
    method: 'PATCH',
  });
  return data.entry;
}

export async function toggleNextStep(id) {
  const data = await request(`/journal/${id}/next-step`, {
    method: 'PATCH',
  });
  return data.entry;
}

export async function searchEntries(query) {
  const data = await request('/journal/search', {
    method: 'POST',
    body: JSON.stringify({ query }),
  });
  return data.results || [];
}

// 3. AI Companion Chat Operations
export async function getChatHistory() {
  const data = await request('/chat/history');
  return data.messages || [];
}

export async function sendChatMessage(content) {
  const data = await request('/chat/message', {
    method: 'POST',
    body: JSON.stringify({ content }),
  });
  return {
    reply: data.reply,
    messages: data.messages,
    support: data.support,
    recommendedVideos: data.recommendedVideos || [],
    pastSelfRecommendation: data.pastSelfRecommendation || null,
  };
}

/**
 * Streaming variant of sendChatMessage — calls onChunk(text) as tokens arrive.
 * Resolves with the same shape as sendChatMessage once the stream completes.
 * Uses fetch (not EventSource) because EventSource can't send POST bodies or auth headers.
 */
export async function streamChatMessage(content, onChunk, onStatus) {
  const token = getToken();
  const response = await fetch(`${BASE_URL}/chat/message/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ content }),
  });

  if (!response.ok || !response.body) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Request failed with status ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullReply = '';
  let finalPayload = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIndex;
    while ((sepIndex = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, sepIndex);
      buffer = buffer.slice(sepIndex + 2);
      const line = frame.split('\n').find(l => l.startsWith('data: '));
      if (!line) continue;

      let payload;
      try {
        payload = line.slice(6) === '[DONE]' ? { done: true } : JSON.parse(line.slice(6));
      } catch {
        continue;
      }

      // The API emits { chunk }, { final }, and [DONE] SSE frames.
      // Keep accepting the older event-based shape for compatibility.
      const chunkText = payload.chunk ?? (payload.event === 'chunk' ? payload.text : null);
      if (typeof chunkText === 'string') {
        fullReply += chunkText;
        onChunk?.(chunkText, fullReply);
      } else if (typeof payload.status === 'string') {
        onStatus?.(payload.status);
      } else if (payload.final || payload.event === 'done') {
        finalPayload = payload.final || payload;
      } else if (payload.error || payload.event === 'error') {
        throw new Error(payload.error || payload.message || 'The companion had trouble responding. Please try again.');
      }
    }
  }

  return {
    reply: fullReply || 'I am here with you. Could you tell me a little more?',
    messages: finalPayload?.messages,
    support: finalPayload?.support,
    recommendedVideos: finalPayload?.recommendedVideos || [],
    pastSelfRecommendation: finalPayload?.pastSelfRecommendation || null,
  };
}

// 4. Thought Ladder Operations
export async function buildThoughtLadder(situation) {
  const data = await request('/journal/thought-ladder', {
    method: 'POST',
    body: JSON.stringify({ situation }),
  });
  return data.ladder;
}

// 5. Analytics Dashboard Operations
export async function getAnalyticsDashboard() {
  return request('/analytics/dashboard');
}

// 6. Future Letters Operations
export async function getFutureLetters() {
  const data = await request('/letters');
  return data.letters || [];
}

export async function createFutureLetter({ title, body, triggerThemes }) {
  const data = await request('/letters', {
    method: 'POST',
    body: JSON.stringify({ title, body, triggerThemes }),
  });
  return data.letter;
}

export async function deleteFutureLetter(id) {
  return request(`/letters/${id}`, {
    method: 'DELETE',
  });
}

// 7. Profile Settings Operations
export async function updateProfile(name, avatar) {
  const data = await request('/users/me', {
    method: 'PUT',
    body: JSON.stringify({ name, avatar }),
  });
  return data.user;
}

export async function updatePreferences(preferences) {
  const data = await request('/users/me/preferences', {
    method: 'PATCH',
    body: JSON.stringify({ preferences }),
  });
  return data.user;
}

export async function updateLanguage(language) {
  return request('/users/me/language', {
    method: 'PATCH',
    body: JSON.stringify({ language }),
  });
}

// 8. Video Reflection Operations
export async function getVideoReflections() {
  const response = await request('/videos');
  return response.data?.videos || response.videos || [];
}

export async function uploadVideoReflection(formData) {
  const response = await request('/videos', {
    method: 'POST',
    body: formData,
  });
  return response.data?.reflection || response.reflection;
}

export async function deleteVideoReflection(id) {
  return request(`/videos/${id}`, {
    method: 'DELETE',
  });
}

export async function retryVideoAnalysis(id) {
  return request(`/videos/${id}/retry-analysis`, {
    method: 'POST',
  });
}

export async function updateVideoTranscript(id, transcript) {
  return request(`/videos/${id}/transcript`, {
    method: 'PATCH',
    body: JSON.stringify({ transcript }),
  });
}
export function getVideoUrl(url) {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }
  const apiBase = import.meta.env.VITE_API_URL || '';
  const serverBase = apiBase.replace(/\/api\/?$/, '');
  return `${serverBase}${url.startsWith('/') ? '' : '/'}${url}`;
}

// 9. Anchor Space Operations
export async function getAnchors() {
  const data = await request('/anchor');
  return data;
}

export async function getEmergencyAnchors(category) {
  return request(`/anchor/${category}`);
}

export async function createAnchor(payload) {
  return request('/anchor', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteAnchor(id) {
  return request(`/anchor/${id}`, {
    method: 'DELETE',
  });
}

// 10. Letter From MindMirror
export async function getLetterFromMirror() {
  return request('/letter-from-mirror');
}

// 11. Life Report
export async function getLifeReport() {
  return request('/life-report');
}

// 11. Bhashini Multilingual API ─────────────────────────────────────────────

/** Check if Bhashini is configured on the backend */
export async function getBhashiniStatus() {
  return request('/bhashini/status');
}

/**
 * Translate a single text via Bhashini NMT.
 * @param {string} text
 * @param {string} sourceLang  e.g. 'en'
 * @param {string} targetLang  e.g. 'hi'
 */
export async function bhashiniTranslate(text, sourceLang, targetLang) {
  return request('/bhashini/translate', {
    method: 'POST',
    body: JSON.stringify({ text, sourceLang, targetLang }),
  });
}

/**
 * Translate multiple strings at once via Bhashini.
 * @param {string[]} texts
 * @param {string} sourceLang
 * @param {string} targetLang
 */
export async function bhashiniTranslateBatch(texts, sourceLang, targetLang) {
  return request('/bhashini/translate-batch', {
    method: 'POST',
    body: JSON.stringify({ texts, sourceLang, targetLang }),
  });
}

/**
 * Detect the language of a given text.
 * @param {string} text
 */
export async function bhashiniDetectLanguage(text) {
  return request('/bhashini/detect-language', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

/**
 * Convert speech audio (base64) to text using Bhashini ASR.
 * @param {string} audioBase64
 * @param {string} language e.g. 'hi'
 * @param {string} format   e.g. 'wav'
 */
export async function bhashiniSpeechToText(audioBase64, language, format = 'wav') {
  return request('/bhashini/stt', {
    method: 'POST',
    body: JSON.stringify({ audioBase64, language, format }),
  });
}
export async function transcribeVoice(audioBase64, mimeType) {
  return request('/voice/transcribe', {
    method: 'POST',
    body: JSON.stringify({ audio: audioBase64, mimeType })
  });
}

// ── Support Preferences & Grounding ──────────────────────────────────────────
export async function getSupportPreferences() {
  const data = await request('/users/me/support-preferences');
  return data.supportPreferences || {};
}

export async function updateSupportPreferences(preferences) {
  const data = await request('/users/me/support-preferences', {
    method: 'PUT',
    body: JSON.stringify(preferences),
  });
  return data.supportPreferences;
}

// ── Future-Self Grounding Message ────────────────────────────────────────────
export async function getFutureSelfMessage() {
  const data = await request('/future-self/message');
  return data.message || null;
}

export async function saveFutureSelfTextMessage({ text, promptUsed }) {
  return request('/future-self/text', {
    method: 'POST',
    body: JSON.stringify({ text, promptUsed }),
  });
}

export async function uploadFutureSelfMedia(formData) {
  const token = getToken();
  const res = await fetch(`${BASE_URL}/future-self/upload`, {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: formData,
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `Media upload failed (${res.status})`);
  }
  return res.json();
}

export async function deleteFutureSelfMessage() {
  return request('/future-self/message', {
    method: 'DELETE',
  });
}

export async function updateFutureSelfStatus(status) {
  return request('/future-self/status', {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}
// ── DayFrame (handwritten daily journal) ─────────────────────────────────────

export async function getDayFrameSettings() {
  return request('/dayframe/settings');
}

export async function updateDayFrameSettings(patch) {
  return request('/dayframe/settings', { method: 'PUT', body: JSON.stringify(patch) });
}

/** pages: Blob[] (PNG/JPEG/WEBP/PDF). Returns { entry }. */
export async function uploadDayFramePages(pages, { inputMethod, journalDate, journalDateSource } = {}) {
  const form = new FormData();
  pages.forEach((blob, i) => {
    const ext = blob.type === 'application/pdf' ? 'pdf' : blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
    form.append('pages', blob, blob.name || `page-${i + 1}.${ext}`);
  });
  form.append('inputMethod', inputMethod);
  if (journalDate) form.append('journalDate', journalDate);
  if (journalDateSource) form.append('journalDateSource', journalDateSource);
  return request('/dayframe/upload', { method: 'POST', body: form });
}

/** Throws an Error with .code === 'AI_CONSENT_REQUIRED' when consent is needed. */
export async function extractDayFrameEntry(entryId, acknowledgeAiProcessing = false) {
  const token = getToken();
  const response = await fetch(`${BASE_URL}/dayframe/extract`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ entryId, acknowledgeAiProcessing }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(body.error || `Request failed with status ${response.status}`);
    err.code = body.code;
    err.status = response.status;
    err.entry = body.entry;
    throw err;
  }
  return body;
}

export async function getDayFrameEntries(params = {}) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '')).toString();
  return request(`/dayframe/entries${qs ? `?${qs}` : ''}`);
}

export async function getDayFrameEntry(id) {
  return request(`/dayframe/entries/${id}`);
}

export async function updateDayFrameEntry(id, payload) {
  return request(`/dayframe/entries/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
}

export async function reanalyzeDayFrameEntry(id) {
  return request(`/dayframe/entries/${id}/analyze`, { method: 'POST' });
}

export async function deleteDayFrameEntry(id) {
  return request(`/dayframe/entries/${id}`, { method: 'DELETE' });
}

export async function getDayFrameCalendar(year, month) {
  return request(`/dayframe/calendar?year=${year}&month=${month}`);
}

export async function getDayFrameAnalytics({ period = 'week', date, timezone, narrative = false } = {}) {
  const qs = new URLSearchParams({ period, ...(date ? { date } : {}), ...(timezone ? { timezone } : {}), ...(narrative ? { narrative: '1' } : {}) });
  return request(`/dayframe/analytics?${qs.toString()}`);
}

export async function searchDayFrame(query, timezone) {
  return request('/dayframe/search', { method: 'POST', body: JSON.stringify({ query, timezone }) });
}

/**
 * Fetches a private DayFrame page image with the auth header and returns an object URL.
 * Page images are never exposed through public URLs, so <img src> can't load them directly.
 */
const _dayFrameImageCache = new Map();
export async function fetchDayFrameImage(apiPath) {
  if (_dayFrameImageCache.has(apiPath)) return _dayFrameImageCache.get(apiPath);
  const promise = (async () => {
    const token = getToken();
    const path = apiPath.startsWith('/api/') ? apiPath.slice(4) : apiPath;
    const response = await fetch(`${BASE_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) throw new Error('Could not load page image.');
    const blob = await response.blob();
    return { url: URL.createObjectURL(blob), type: blob.type };
  })();
  _dayFrameImageCache.set(apiPath, promise);
  promise.catch(() => _dayFrameImageCache.delete(apiPath));
  return promise;
}

export function forgetDayFrameImages(entryId) {
  for (const [key, p] of _dayFrameImageCache.entries()) {
    if (key.includes(`/entries/${entryId}/`)) {
      p.then((r) => URL.revokeObjectURL(r.url)).catch(() => {});
      _dayFrameImageCache.delete(key);
    }
  }
}

// ── Memory Intelligence (/api/memory) ────────────────────────────────────────
const qs = (o = {}) => {
  const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '')).toString();
  return s ? `?${s}` : '';
};
export const memoryApi = {
  sync: () => request('/memory/sync', { method: 'POST' }),
  items: (params) => request(`/memory/items${qs(params)}`),
  item: (sourceType, sourceId) => request(`/memory/items/${sourceType}/${sourceId}`),
  connections: (sourceType, sourceId, explain = false) => request(`/memory/items/${sourceType}/${sourceId}/connections${explain ? '?explain=1' : ''}`),
  threads: (params) => request(`/memory/threads${qs(params)}`),
  ask: (question, history = []) => request('/memory/ask', {
    method: 'POST',
    body: JSON.stringify({ question, history, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  }),
  // opts.noAi: read facts without any AI call (Insights).
  reflection: (period, date, opts = {}) => request(`/memory/reflections${qs({ period, date, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, noAi: opts.noAi ? 1 : undefined })}`),
  generateReflection: (period, date) => request('/memory/reflections/generate', {
    method: 'POST', body: JSON.stringify({ period, date, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  }),
  chapters: () => request('/memory/chapters'),
  chapter: (id, page = 1) => request(`/memory/chapters/${id}?page=${page}`),
  createChapter: (data) => request('/memory/chapters', { method: 'POST', body: JSON.stringify(data) }),
  updateChapter: (id, data) => request(`/memory/chapters/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  chapterMemories: (id, data) => request(`/memory/chapters/${id}/memories`, { method: 'POST', body: JSON.stringify(data) }),
  deleteChapter: (id) => request(`/memory/chapters/${id}`, { method: 'DELETE' }),
  chapterSuggestions: () => request('/memory/chapters/suggestions'),
  graph: (params) => request(`/memory/graph${qs(params)}`),
  numbers: () => request(`/memory/numbers${qs({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })}`),
};

// ── Future You & Thought Parking (/api/future-you) ───────────────────────────
const tzName = () => Intl.DateTimeFormat().resolvedOptions().timeZone
export const futureYouApi = {
  card: () => request('/future-you/card'),
  choice: (choice) => request('/future-you/choice', { method: 'POST', body: JSON.stringify({ choice }) }),
  settings: () => request('/future-you/settings'),
  saveSettings: (patch) => request('/future-you/settings', { method: 'PUT', body: JSON.stringify(patch) }),
  syncTimezone: () => request('/future-you/settings', { method: 'PUT', body: JSON.stringify({ timezone: tzName() }) }),
  proof: (index = 0) => request(`/future-you/proof${qs({ index })}`),
  approveProof: (before, after, index = 0) => request('/future-you/proof/approve', { method: 'POST', body: JSON.stringify({ before, after, index }) }),
  hideProof: (memoryId) => request('/future-you/proof/hide', { method: 'POST', body: JSON.stringify({ memoryId }) }),
  hiddenProof: () => request('/future-you/proof/hidden'),
  unhideProof: (memoryId) => request(`/future-you/proof/hidden/${memoryId}`, { method: 'DELETE' }),
  park: (body) => request('/future-you/parked', { method: 'POST', body: JSON.stringify(body) }),
  parked: (params) => request(`/future-you/parked${qs(params)}`),
  thought: (id) => request(`/future-you/parked/${id}`),
  updateThought: (id, body) => request(`/future-you/parked/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  releaseThought: (id) => request(`/future-you/parked/${id}/release`, { method: 'POST' }),
  deleteThought: (id) => request(`/future-you/parked/${id}`, { method: 'DELETE' }),
  startSession: (body) => request('/future-you/sessions', { method: 'POST', body: JSON.stringify(body) }),
  activeSession: () => request('/future-you/sessions/active'),
  endSession: (id, reason) => request(`/future-you/sessions/${id}/end`, { method: 'POST', body: JSON.stringify({ reason }) }),
  checkIn: (id, body) => request(`/future-you/sessions/${id}/checkin`, { method: 'POST', body: JSON.stringify(body) }),
  notifications: () => request('/future-you/notifications'),
  markSeen: () => request('/future-you/notifications/seen', { method: 'POST' }),
}
