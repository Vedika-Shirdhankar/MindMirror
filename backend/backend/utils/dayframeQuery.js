// utils/dayframeQuery.js
// Understands natural-language DayFrame search queries:
//   "What did I write about my day last Monday?"      → date range = last Monday
//   "What were the difficult things I mentioned this week?" → range = this week, section = challenges
//   "What activities did I enjoy this month?"         → range = this month, sections = activities, positiveMoments
//   "Show me my reflections from December."           → range = December
// All date maths is done on calendar days (YYYY-MM-DD) in the user's timezone.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_SHORT = MONTHS.map((m) => m.slice(0, 3));
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const SECTION_INTENTS = [
  { re: /\b(difficult|hard|hardest|struggl\w*|challeng\w*|tough|problem\w*|stress\w*|worr\w*|bad)\b/, sections: ['challenges'] },
  { re: /\b(activit\w*|did i do|spent my time|spend my time|doing)\b/, sections: ['activities'] },
  { re: /\b(enjoy\w*|happy|happiest|fun|joy\w*|good moments?|made me smile|positive)\b/, sections: ['positiveMoments', 'highlights'] },
  { re: /\b(grateful|gratitude|thankful|appreciat\w*)\b/, sections: ['gratitude'] },
  { re: /\b(learn\w*|lessons?|realis\w*|realiz\w*)\b/, sections: ['learnings'] },
  { re: /\b(goals?|plans?|tomorrow|intentions?)\b/, sections: ['tomorrowGoals'] },
  { re: /\b(future self|note to (?:my )?(?:future )?self|letter to myself)\b/, sections: ['futureSelfNote'] },
  { re: /\b(feel|felt|feeling\w*|emotion\w*|mood\w*|check-?in)\b/, sections: ['emotionalCheckIn'] },
  { re: /\b(highlights?|what happened|my day)\b/, sections: ['highlights'] },
];

// Words that carry no topical meaning once dates / intents are extracted.
const STOP = new Set(`a an the and or of to in on at for from with about my me i i'm im was were is are be been did do does
what which who when where how show tell give find list all any some every things thing stuff that this these those
write wrote written writing mention mentioned mentions entries entry journal journals reflection reflections page pages
day days week weeks month months year years today yesterday last past previous this current ago recent recently during
monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september
october november december jan feb mar apr jun jul aug sep sept oct nov dec handwritten dayframe please can you have had
it its out up so just more most really very much many`.split(/\s+/));

function pad(n) { return String(n).padStart(2, '0'); }

function todayInTimezone(timezone, now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

function toUTC(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); }
function fromUTC(dt) { return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`; }
function addDays(iso, n) { const dt = toUTC(iso); dt.setUTCDate(dt.getUTCDate() + n); return fromUTC(dt); }
function weekday(iso) { return toUTC(iso).getUTCDay(); }
function startOfWeek(iso) { const wd = weekday(iso); return addDays(iso, -((wd + 6) % 7)); } // Monday
function lastDayOfMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
function monthRange(y, m) { return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDayOfMonth(y, m))}` }; }

/**
 * Extracts a {from, to, label} calendar range from the query, or null.
 */
function parseDateRange(query, { timezone = 'UTC', now = new Date() } = {}) {
  const q = String(query || '').toLowerCase();
  const today = todayInTimezone(timezone, now);
  const [ty, tm] = today.split('-').map(Number);

  if (/\btoday\b|\btonight\b/.test(q)) return { from: today, to: today, label: 'today' };
  if (/\byesterday\b/.test(q)) { const d = addDays(today, -1); return { from: d, to: d, label: 'yesterday' }; }

  let m = q.match(/\b(?:last|past|previous)\s+(\d{1,3})\s+days?\b/);
  if (m) return { from: addDays(today, -(+m[1] - 1)), to: today, label: `last ${m[1]} days` };

  m = q.match(/\b(last|this|on|past)?\s*(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/);
  if (m) {
    const target = WEEKDAYS.indexOf(m[2]);
    const wd = weekday(today);
    let diff = (wd - target + 7) % 7;
    if (m[1] === 'last' || m[1] === 'past') diff = diff === 0 ? 7 : diff;
    else if (m[1] === 'this') {
      // "this Monday" → the Monday of the current week (may be today or earlier)
      const d = addDays(startOfWeek(today), (target + 6) % 7);
      return { from: d, to: d, label: `this ${m[2]}` };
    }
    const d = addDays(today, -diff);
    return { from: d, to: d, label: `${m[1] === 'last' ? 'last ' : ''}${m[2]}` };
  }

  if (/\bthis week\b|\bpast week\b|\bthe week\b/.test(q) && !/\blast week\b/.test(q)) {
    if (/\bpast week\b/.test(q)) return { from: addDays(today, -6), to: today, label: 'past week' };
    return { from: startOfWeek(today), to: today, label: 'this week' };
  }
  if (/\blast week\b|\bprevious week\b/.test(q)) {
    const start = addDays(startOfWeek(today), -7);
    return { from: start, to: addDays(start, 6), label: 'last week' };
  }
  if (/\bthis month\b|\bpast month\b/.test(q)) {
    if (/\bpast month\b/.test(q)) return { from: addDays(today, -29), to: today, label: 'past month' };
    return { from: `${ty}-${pad(tm)}-01`, to: today, label: 'this month' };
  }
  if (/\blast month\b|\bprevious month\b/.test(q)) {
    const y = tm === 1 ? ty - 1 : ty; const mo = tm === 1 ? 12 : tm - 1;
    return { ...monthRange(y, mo), label: 'last month' };
  }
  if (/\bthis year\b/.test(q)) return { from: `${ty}-01-01`, to: today, label: 'this year' };
  if (/\blast year\b/.test(q)) return { from: `${ty - 1}-01-01`, to: `${ty - 1}-12-31`, label: 'last year' };

  // Month names: "December", "in dec 2025"
  const monthRe = new RegExp(`\\b(${MONTHS.join('|')}|${MONTH_SHORT.join('|')}|sept)\\b(?:\\s+(\\d{4}))?`);
  m = q.match(monthRe);
  if (m && !(m[1] === 'may' && !/\bin may\b|\bfrom may\b|\bduring may\b|\bmay \d{4}\b|^may$/.test(q))) {
    const key = m[1] === 'sept' ? 'sep' : m[1].slice(0, 3);
    const mo = MONTH_SHORT.indexOf(key) + 1;
    let y = m[2] ? +m[2] : ty;
    if (!m[2] && mo > tm) y -= 1; // "December" asked in March → last December
    return { ...monthRange(y, mo), label: `${MONTHS[mo - 1][0].toUpperCase()}${MONTHS[mo - 1].slice(1)} ${y}` };
  }

  return null;
}

function detectSections(query) {
  const q = String(query || '').toLowerCase();
  const out = [];
  for (const { re, sections } of SECTION_INTENTS) {
    if (re.test(q)) for (const s of sections) if (!out.includes(s)) out.push(s);
  }
  return out;
}

function topicalTerms(query) {
  return String(query || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^'+|'+$/g, ''))
    .filter((t) => t.length > 2 && !STOP.has(t) && !/^\d+$/.test(t));
}

/**
 * Full parse. `isBrowse` means the query is just "show me entries from <range>" —
 * there is nothing topical left to rank by, so results are returned chronologically.
 */
function parseSearchQuery(query, opts = {}) {
  const dateRange = parseDateRange(query, opts);
  const sections = detectSections(query);
  const intentWords = new Set(['difficult', 'hard', 'activities', 'activity', 'enjoy', 'enjoyed', 'happy', 'grateful',
    'gratitude', 'learned', 'learn', 'learnt', 'goals', 'goal', 'feel', 'felt', 'feeling', 'feelings', 'mood', 'emotions',
    'highlights', 'challenges', 'challenge', 'struggled', 'tough', 'thankful', 'happened', 'self', 'future', 'note',
    'plans', 'enjoying', 'fun', 'stressful', 'stress', 'spend', 'spent', 'time']);
  const terms = topicalTerms(query);
  const residual = terms.filter((t) => !intentWords.has(t));
  return {
    dateRange,
    sections,
    terms,
    residualTerms: residual,
    isBrowse: Boolean(dateRange) && residual.length === 0,
  };
}

module.exports = { parseDateRange, detectSections, parseSearchQuery, todayInTimezone, addDays, startOfWeek, monthRange };
