// utils/dayframeTemplate.js
// Single source of truth for the DayFrame daily reflection template on the server:
// section keys, labels, normalisation of extraction output, and helpers that turn a
// verified entry into plain text for the existing journaling / AI pipeline.

const SECTIONS = [
  { key: 'highlights',       number: 1, label: "Today's Highlights",          prompt: 'What happened today?',                 type: 'text' },
  { key: 'activities',       number: 2, label: 'Activities',                  prompt: 'What did I spend my time doing?',      type: 'list' },
  { key: 'emotionalCheckIn', number: 3, label: 'Emotional Check-in',          prompt: 'How did I feel today?',                type: 'checkin' },
  { key: 'positiveMoments',  number: 4, label: 'Something That Made Me Happy', prompt: '',                                     type: 'text' },
  { key: 'challenges',       number: 5, label: 'Something That Was Difficult', prompt: '',                                     type: 'text' },
  { key: 'learnings',        number: 6, label: 'What I Learned Today',        prompt: '',                                     type: 'text' },
  { key: 'gratitude',        number: 7, label: 'Gratitude',                   prompt: "Three things I'm grateful for",         type: 'list' },
  { key: 'tomorrowGoals',    number: 8, label: "Tomorrow's Goals",            prompt: '',                                     type: 'text' },
  { key: 'futureSelfNote',   number: 9, label: 'A Note to My Future Self',    prompt: '',                                     type: 'text' },
];

const SECTION_KEYS = SECTIONS.map((s) => s.key);
const CHECKIN_PERIODS = ['morning', 'afternoon', 'evening', 'overall'];
const CONFIDENCE_LEVELS = ['high', 'medium', 'low', 'empty'];

// Markers the extractor uses inside text. Kept visible to the user until they fix them.
const UNREADABLE_MARKER = '[unreadable]';
const UNCERTAIN_RE = /\[\?([^\]]*?)\?\]/g;            // [?best guess?]
const UNREADABLE_RE = /\[unreadable\]/gi;

const MAX_TEXT = 8000;
const MAX_ITEMS = 30;

function cleanText(v) {
  if (v == null) return '';
  if (Array.isArray(v)) v = v.filter(Boolean).join('\n');
  if (typeof v !== 'string') v = String(v);
  // normalise line endings, trim trailing spaces per line, collapse 3+ blank lines
  return v
    .replace(/\r\n?/g, '\n')
    .split('\n').map((l) => l.replace(/\s+$/g, '')).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_TEXT);
}

function cleanList(v) {
  let arr = v;
  if (typeof arr === 'string') arr = arr.split(/\n+/);
  if (!Array.isArray(arr)) return [];
  return arr
    .map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? (x.text || x.value || '') : String(x ?? '')))
    .map((x) => x.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim()) // strip bullets / numbering
    .filter(Boolean)
    .slice(0, MAX_ITEMS)
    .map((x) => x.slice(0, 500));
}

function cleanConfidence(v) {
  const s = String(v || '').toLowerCase().trim();
  return CONFIDENCE_LEVELS.includes(s) ? s : null;
}

function cleanRating(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'string') {
    const m = v.trim().match(/^([1-5])(?:\s*(?:\/\s*5|out of 5))?$/i);
    if (m) return Number(m[1]);
  }
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n);
  return r >= 1 && r <= 5 ? r : null;
}

/**
 * Validates a YYYY-MM-DD string. Returns it, or '' when invalid / implausible.
 * Refuses dates more than 1 day in the future (timezone skew buffer) or before 1990.
 */
function cleanIsoDate(v, now = new Date()) {
  if (typeof v !== 'string') return '';
  const m = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const dt = new Date(Date.UTC(y, mo - 1, d, 12));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return '';
  if (y < 1990) return '';
  if (dt.getTime() > now.getTime() + 36 * 3600 * 1000) return '';
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** Noon-UTC Date for a YYYY-MM-DD string — keeps the calendar day stable across timezones. */
function isoToJournalDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
}

function journalDateToIso(date) {
  if (!date) return '';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function emptyStructuredContent() {
  return {
    date: '',
    highlights: '',
    activities: [],
    emotionalCheckIn: { morning: '', afternoon: '', evening: '', overall: '' },
    dayRating: null,
    positiveMoments: '',
    challenges: '',
    learnings: '',
    gratitude: [],
    tomorrowGoals: '',
    futureSelfNote: '',
    additionalText: '',
  };
}

/**
 * Normalises structured content coming from the user (verification screen) or from the
 * extractor. Unknown keys are dropped; types are coerced; nothing is invented.
 */
function normalizeStructuredContent(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const out = emptyStructuredContent();
  out.date = cleanIsoDate(src.date);
  out.highlights = cleanText(src.highlights);
  out.activities = cleanList(src.activities);
  const ci = src.emotionalCheckIn && typeof src.emotionalCheckIn === 'object' ? src.emotionalCheckIn : {};
  for (const p of CHECKIN_PERIODS) out.emotionalCheckIn[p] = cleanText(ci[p]).slice(0, 2000);
  out.dayRating = cleanRating(src.dayRating);
  out.positiveMoments = cleanText(src.positiveMoments);
  out.challenges = cleanText(src.challenges);
  out.learnings = cleanText(src.learnings);
  out.gratitude = cleanList(src.gratitude).slice(0, 10);
  out.tomorrowGoals = cleanText(src.tomorrowGoals);
  out.futureSelfNote = cleanText(src.futureSelfNote);
  out.additionalText = cleanText(src.additionalText);
  return out;
}

function sectionHasContent(content, key) {
  const v = content[key];
  if (key === 'emotionalCheckIn') return CHECKIN_PERIODS.some((p) => (v?.[p] || '').trim());
  if (Array.isArray(v)) return v.length > 0;
  return Boolean((v || '').trim());
}

function isContentEmpty(content) {
  return !SECTION_KEYS.some((k) => sectionHasContent(content, k)) && !(content.additionalText || '').trim();
}

/**
 * Normalises the raw JSON the Gemini Vision extractor returns into
 * { structuredContent, extractionConfidence, uncertainSegments, extractedText, meta }.
 * Defensive: tolerates both the requested shape and a flat shape.
 */
function normalizeExtraction(raw = {}) {
  const unwrapped = Array.isArray(raw) ? raw[0] : raw;
  const r = unwrapped && typeof unwrapped === 'object' ? unwrapped : {};
  const s = r.sections && typeof r.sections === 'object' ? r.sections : r;

  const pickSection = (...keys) => {
    for (const k of keys) {
      if (s[k] !== undefined) return s[k];
    }
    return undefined;
  };
  const pickText = (sec) => (sec && typeof sec === 'object' && !Array.isArray(sec) ? sec.text : sec);
  const pickItems = (sec) => (sec && typeof sec === 'object' && !Array.isArray(sec) ? (sec.items ?? sec.text) : sec);

  const rawCi = pickSection('emotionalCheckIn', 'emotional_check_in', 'emotionalCheckin');
  const ciSrc = typeof rawCi === 'string'
    ? { overall: rawCi }
    : (rawCi && typeof rawCi === 'object' ? rawCi : {});
  const ciOverall = ciSrc.overall || (!ciSrc.morning && !ciSrc.afternoon && !ciSrc.evening ? ciSrc.text : '');

  const rawRating = pickSection('dayRating', 'day_rating');
  const dayRatingSrc = rawRating && typeof rawRating === 'object' ? (rawRating.value ?? rawRating.text) : rawRating;

  const dateObj = r.date && typeof r.date === 'object' ? r.date : { iso: r.date, asWritten: '' };

  const structuredContent = normalizeStructuredContent({
    date: dateObj.iso,
    highlights: pickText(pickSection('highlights', 'todaysHighlights', 'today_highlights')),
    activities: pickItems(pickSection('activities')),
    emotionalCheckIn: {
      morning: ciSrc.morning,
      afternoon: ciSrc.afternoon,
      evening: ciSrc.evening,
      overall: ciOverall,
    },
    dayRating: dayRatingSrc,
    positiveMoments: pickText(pickSection('positiveMoments', 'positive_moments', 'happyMoments')),
    challenges: pickText(pickSection('challenges', 'difficulties')),
    learnings: pickText(pickSection('learnings', 'whatILearned')),
    gratitude: pickItems(pickSection('gratitude')),
    tomorrowGoals: pickText(pickSection('tomorrowGoals', 'tomorrow_goals', 'goals')),
    futureSelfNote: pickText(pickSection('futureSelfNote', 'future_self_note', 'noteToFutureSelf')),
    additionalText: pickText(pickSection('additionalText', 'additional_text', 'otherNotes', 'notes')),
  });

  if (isContentEmpty(structuredContent) && cleanText(r.fullTranscription)) {
    structuredContent.additionalText = cleanText(r.fullTranscription);
  }
  const extractedText = cleanText(r.fullTranscription) || structuredToJournalText(structuredContent);

  // Per-section confidence: model-reported, then downgraded if markers are present, 'empty' when blank
  const sections = {};
  for (const key of SECTION_KEYS) {
    const reported = cleanConfidence(s[key]?.confidence) || cleanConfidence(r.extractionConfidence?.[key]);
    const has = sectionHasContent(structuredContent, key);
    let level = has ? (reported && reported !== 'empty' ? reported : 'medium') : 'empty';
    const text = sectionToText(structuredContent, key);
    if (has && countMarkers(text).unreadable > 0 && level === 'high') level = 'medium';
    if (has && countMarkers(text).unreadable >= 3) level = 'low';
    sections[key] = level;
  }
  const scored = Object.values(sections).filter((l) => l !== 'empty');
  const weights = { high: 1, medium: 0.6, low: 0.25 };
  const overallScore = scored.length ? scored.reduce((a, l) => a + weights[l], 0) / scored.length : 0;
  const overall = !scored.length ? 'empty' : overallScore >= 0.85 ? 'high' : overallScore >= 0.5 ? 'medium' : 'low';

  const uncertainSegments = (Array.isArray(r.uncertain) ? r.uncertain : [])
    .map((u) => ({
      section: SECTION_KEYS.includes(u?.section) || u?.section === 'additionalText' || u?.section === 'date' ? u.section : 'unknown',
      text: cleanText(u?.text).slice(0, 300),
      reason: cleanText(u?.reason).slice(0, 300),
    }))
    .filter((u) => u.text || u.reason)
    .slice(0, 50);

  return {
    structuredContent,
    extractionConfidence: { overall, overallScore: Math.round(overallScore * 100) / 100, sections },
    uncertainSegments,
    extractedText,
    meta: {
      isJournalPage: r.isJournalPage !== false,
      templateDetected: Boolean(r.templateDetected),
      dateAsWritten: cleanText(dateObj.asWritten).slice(0, 100),
      notes: cleanText(r.notes).slice(0, 1000),
    },
  };
}

function countMarkers(text = '') {
  const t = String(text || '');
  return {
    unreadable: (t.match(UNREADABLE_RE) || []).length,
    uncertain: (t.match(UNCERTAIN_RE) || []).length,
  };
}

function countAllMarkers(content) {
  let unreadable = 0;
  let uncertain = 0;
  for (const key of [...SECTION_KEYS, 'additionalText']) {
    const c = countMarkers(sectionToText(content, key));
    unreadable += c.unreadable;
    uncertain += c.uncertain;
  }
  return { unreadable, uncertain, total: unreadable + uncertain };
}

function sectionToText(content, key) {
  const v = content?.[key];
  if (key === 'emotionalCheckIn') {
    return CHECKIN_PERIODS
      .filter((p) => (v?.[p] || '').trim())
      .map((p) => `${p[0].toUpperCase()}${p.slice(1)}: ${v[p].trim()}`)
      .join('\n');
  }
  if (Array.isArray(v)) return v.map((x) => `- ${x}`).join('\n');
  return (v || '').trim();
}

/**
 * Converts verified structured content into the plain-text journal format consumed by
 * the existing MindMirror pipeline (DistilBERT, Gemini analysis, embeddings, search).
 * Only sections the user actually wrote are included — nothing is filled in.
 */
function structuredToJournalText(content) {
  const parts = [];
  for (const s of SECTIONS) {
    if (!sectionHasContent(content, s.key)) continue;
    parts.push(`${s.label}:\n${sectionToText(content, s.key)}`);
  }
  if (content.dayRating) parts.push(`Day rating (self-reported, 1-5): ${content.dayRating}`);
  if ((content.additionalText || '').trim()) parts.push(`Other notes:\n${content.additionalText.trim()}`);
  return parts.join('\n\n');
}

module.exports = {
  SECTIONS,
  SECTION_KEYS,
  CHECKIN_PERIODS,
  UNREADABLE_MARKER,
  emptyStructuredContent,
  normalizeStructuredContent,
  normalizeExtraction,
  structuredToJournalText,
  sectionToText,
  sectionHasContent,
  isContentEmpty,
  countMarkers,
  countAllMarkers,
  cleanIsoDate,
  isoToJournalDate,
  journalDateToIso,
};
