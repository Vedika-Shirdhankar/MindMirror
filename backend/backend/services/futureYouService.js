// services/futureYouService.js — Future You & Thought Parking.
//
// Design rules (see FUTURE_YOU.md):
//  • The card is opened by the user ("I'm stuck"). Nothing here infers emotions.
//  • All copy is fixed text per tone. No AI writes words that could be mistaken for the user's.
//  • Proof only uses the user's own entries; excerpts are revealed only after the user approves
//    that pair, and any entry can be hidden for good.
//  • A parked thought that reads like a crisis is not silently scheduled — support comes first.

const mongoose = require('mongoose');
const ParkedThought = require('../models/ParkedThought');
const FocusSession = require('../models/FocusSession');
const FutureYouSettings = require('../models/FutureYouSettings');
const FutureSelfMessage = require('../models/FutureSelfMessage');
const MemoryIndex = require('../models/MemoryIndex');
const memoryService = require('./memoryService');
const { CRISIS_RESOURCES } = require('../utils/crisisResources');
const { cosineSimilarity } = require('../utils/embeddings');

// Same bar the Memory connections use for "about the same thing".
const SAME_SUBJECT = Number(process.env.MEMORY_LINK_THRESHOLD) || 0.75;

const DAY = 24 * 60 * 60 * 1000;
const MAX_PARK_AHEAD_DAYS = 60;

class FutureYouError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ── Copy ──────────────────────────────────────────────────────────────────────
// {goal} = the user's goal label, {when} = "in 3 days" / "today" / "" (no date set).
const COPY = {
  gentle: {
    headline: 'The past has your attention today.',
    sub: '{goalLine}Here are two ways today can go.',
    stayTitle: 'Stay with the thought',
    stayBody: "That's okay. Study can wait until you're ready.",
    parkTitle: 'Park it and study for a while',
    parkBody: 'It waits for you — and you walk in knowing you tried.',
    start: 'Start a focus session',
    notNow: "Fine. It'll be here when you want it.",
    sessionDone: 'You gave it {minutesText}. That counts.',
    sessionSkipped: "Today was hard. That's allowed. Tomorrow is another go.",
  },
  direct: {
    headline: "Thinking about it won't change it.",
    sub: '{goalLine}Here is what each choice costs.',
    stayTitle: 'Keep thinking about it',
    stayBody: "You'll still have the thought tonight, and less time for {goalShort}.",
    parkTitle: 'Park it and study now',
    parkBody: 'The thought keeps. Study time today does not.',
    start: 'Start a focus session',
    notNow: 'Okay. The time you have left is still there if you change your mind.',
    sessionDone: '{minutesText} done. That moved things forward.',
    sessionSkipped: "It didn't happen today. Ten minutes tomorrow is enough to restart.",
  },
  blunt: {
    headline: "Replaying it won't change it.",
    sub: '{goalLine}Studying will change that. Here is the honest maths.',
    stayTitle: 'Keep dwelling on it',
    stayBody: "Tonight you'll regret the past and a wasted day. Two regrets instead of one.",
    parkTitle: 'Park it and study now',
    parkBody: "The past stays the same either way. The exam doesn't. Tonight you won't regret today.",
    start: 'Stop replaying. Start 25 minutes',
    notNow: "Fine. But {goalShort} won't wait for you.",
    sessionDone: "That's {minutesText} the past didn't get. Keep it.",
    sessionSkipped: "Today didn't happen. Tomorrow can. 10 minutes — start there.",
  },
};

function fill(text, vars) {
  return text.replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '' : String(vars[k])));
}

// ── Safety ────────────────────────────────────────────────────────────────────
// Fast, deterministic check for crisis language in what the user is about to park. It is a
// keyword screen, not a diagnosis: it can miss things and it can over-trigger, so the user can
// always continue after seeing support.
const DISTRESS_PATTERNS = [
  /\bkill(ing)?\s+my\s*self\b/i,
  /\bsuicid(e|al)\b/i,
  /\b(want|wanna|wish)\s+(to\s+)?(die|be\s+dead|disappear\s+forever)\b/i,
  /\bend\s+(it\s+all|my\s+life|everything)\b/i,
  /\bdon'?t\s+want\s+to\s+(live|be\s+alive|exist|be\s+here\s+anymore)\b/i,
  /\b(self[-\s]?harm|hurt(ing)?\s+my\s*self|cut(ting)?\s+my\s*self)\b/i,
  /\bno\s+(reason|point)\s+(to|in)\s+(live|living|going\s+on)\b/i,
  /\b(better\s+off\s+without\s+me|can'?t\s+go\s+on)\b/i,
  /\b(mar\s+jaana|marna\s+chaht[aie]|jeena\s+nahi)\b/i,
];

function detectDistress(text) {
  const t = String(text || '');
  return DISTRESS_PATTERNS.some((re) => re.test(t));
}

// ── Time helpers ──────────────────────────────────────────────────────────────
function safeTz(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch { return 'Asia/Kolkata'; }
}

function localParts(date, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTz(tz), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((p) => [p.type, p.value]));
  return { ymd: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

function inQuiet(date, settings) {
  const m = localParts(date, settings.timezone).minutes;
  const s = toMin(settings.quietStart); const e = toMin(settings.quietEnd);
  if (s === e) return false;
  return s < e ? m >= s && m < e : m >= s || m < e;
}

/** Moves a time out of quiet hours to the end of the quiet window. */
function shiftOutOfQuiet(date, settings) {
  if (!inQuiet(date, settings)) return { date, shifted: false };
  let d = new Date(date);
  for (let i = 0; i < 24 * 60 && inQuiet(d, settings); i += 1) d = new Date(d.getTime() + 60 * 1000);
  return { date: d, shifted: true };
}

/** Whole days from today (user's timezone) to a YYYY-MM-DD date; null if no date. */
function daysUntil(ymd, tz, now = new Date()) {
  if (!ymd) return null;
  const today = localParts(now, tz).ymd;
  return Math.round((Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
}

/** End of a YYYY-MM-DD day (20:00 local is a reasonable "after the event" return). */
function eveningOf(ymd, settings) {
  // Find the UTC instant whose local date is ymd and local time 20:00.
  let d = new Date(`${ymd}T20:00:00Z`);
  for (let i = 0; i < 3; i += 1) {
    const p = localParts(d, settings.timezone);
    const diffMin = (Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${p.ymd}T00:00:00Z`)) / 60000 + (20 * 60 - p.minutes);
    if (diffMin === 0) break;
    d = new Date(d.getTime() + diffMin * 60000);
  }
  return d;
}

// ── Settings ──────────────────────────────────────────────────────────────────
async function getSettings(userId) {
  let s = await FutureYouSettings.findOne({ user: userId });
  if (!s) s = await new FutureYouSettings({ user: userId }).save();
  return s;
}

function publicSettings(s) {
  return {
    tone: s.tone,
    goal: { label: s.goal?.label || '', date: s.goal?.date || '' },
    timezone: s.timezone,
    quietStart: s.quietStart,
    quietEnd: s.quietEnd,
    useProof: s.useProof,
    showFutureSelf: s.showFutureSelf,
    hiddenProofCount: (s.hiddenProof || []).length,
  };
}

async function updateSettings(userId, patch) {
  const s = await getSettings(userId);
  for (const k of ['tone', 'timezone', 'quietStart', 'quietEnd', 'useProof', 'showFutureSelf']) {
    if (patch[k] !== undefined) s[k] = k === 'timezone' ? safeTz(patch[k]) : patch[k];
  }
  if (patch.goal !== undefined) {
    s.goal = { label: patch.goal.label ?? s.goal?.label ?? '', date: patch.goal.date ?? s.goal?.date ?? '' };
  }
  await s.save();
  return publicSettings(s);
}

// ── Proof ─────────────────────────────────────────────────────────────────────
const STOP = new Set(['the', 'and', 'for', 'with', 'about', 'exam', 'exams', 'test', 'paper', 'study', 'studying',
  'revision', 'revise', 'module', 'my', 'final', 'semester', 'sem', 'prep', 'preparation', 'work', 'on', 'of', 'to', 'a', 'an', 'in']);
const STRUGGLE_RE = /\b(confus\w*|stress\w*|worr\w*|scared|afraid|anxious|nervous|panic\w*|hard|difficult|stuck|behind|fail\w*|can'?t|overwhelm\w*|tense|dread\w*|intense|lost)\b/i;

function goalKeywords(label) {
  const words = String(label || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const keep = words.filter((w) => !STOP.has(w) && (w.length >= 3 || /^[a-z]{2}$/.test(w)));
  return [...new Set(keep)].slice(0, 6);
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function sentenceWith(text, keywords, prefer) {
  const sentences = String(text || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).filter(Boolean);
  const kw = keywords.map((k) => new RegExp(`\\b${escapeRe(k)}\\b`, 'i'));
  const hit = sentences.find((s) => kw.some((r) => r.test(s)) && (!prefer || prefer.test(s)))
    || sentences.find((s) => kw.some((r) => r.test(s))) || sentences[0] || '';
  return memoryService.excerpt(hit, 200);
}

const pairKey = (a, b) => `${a}|${b}`;

function side(m, keywords, prefer, reveal) {
  return {
    memoryId: m.id,
    date: m.date,
    sourceType: m.sourceType,
    sourceId: m.sourceId,
    sourceLabel: m.sourceLabel,
    openUrl: m.openUrl,
    excerpt: reveal ? sentenceWith(m.text, keywords, prefer) : null,
  };
}

/** Finds "before → after" pairs in the user's own entries for the current goal. */
async function findProofPairs(userId, settings, { now = new Date() } = {}) {
  const keywords = goalKeywords(settings.goal?.label);
  if (!keywords.length) return { keywords, pairs: [] };
  // Keep the unified memory index fresh (throttled + deduplicated inside memoryService).
  try { await memoryService.syncUserMemories(userId); } catch { /* fall back to the last good index */ }
  const hidden = new Set((settings.hiddenProof || []).map(String));
  const rows = (await MemoryIndex.find({ user: userId, date: { $gte: new Date(now.getTime() - 400 * DAY) } }).select('+embedding').sort({ date: -1 }).limit(400))
    .filter((r) => !hidden.has(String(r._id)));
  if (!rows.length) return { keywords, pairs: [] };
  const vectors = new Map(rows.map((r) => [String(r._id), r.embedding]));
  const mems = await memoryService.hydrate(userId, rows);
  const kw = keywords.map((k) => new RegExp(`\\b${escapeRe(k)}\\b`, 'i'));
  const mentions = (m) => Boolean(m.text) && kw.some((r) => r.test(m.text));
  // The win must name the goal. The earlier, harder entry may describe it in other words
  // ("operating systems" for "OS"), so it can also match by meaning via the stored embeddings.
  const wins = mems.filter((m) => mentions(m) && (m.signals?.hasAchievement || memoryService.ACHIEVEMENT_RE.test(m.text)));
  const struggles = mems.filter((m) => m.text && !wins.includes(m) && STRUGGLE_RE.test(m.text));
  const pairs = [];
  for (const win of wins) {
    const candidates = struggles
      .filter((st) => st.date < win.date && Date.parse(win.date) - Date.parse(st.date) <= 120 * DAY)
      .map((st) => {
        const sim = cosineSimilarity(vectors.get(st.id), vectors.get(win.id));
        return { st, byWord: mentions(st), sim: sim == null ? 0 : sim };
      })
      .filter((c) => c.byWord || c.sim >= SAME_SUBJECT)
      .sort((a, b) => (b.byWord - a.byWord) || (a.st.date < b.st.date ? 1 : -1));
    if (candidates.length) pairs.push({ before: candidates[0].st, after: win, matchedBy: candidates[0].byWord ? 'words' : 'meaning' });
  }
  pairs.sort((a, b) => (a.after.date < b.after.date ? 1 : -1));
  return { keywords, pairs };
}

async function getProof(userId, { index = 0, now } = {}) {
  const settings = await getSettings(userId);
  if (!settings.useProof) return { status: 'off' };
  const { keywords, pairs } = await findProofPairs(userId, settings, { now });
  if (pairs.length) {
    const i = ((index % pairs.length) + pairs.length) % pairs.length;
    const { before, after, matchedBy } = pairs[i];
    const approved = (settings.approvedPairs || []).includes(pairKey(before.id, after.id));
    const daysApart = Math.round((Date.parse(after.date) - Date.parse(before.date)) / DAY);
    const matched = keywords.filter((k) => new RegExp(`\\b${escapeRe(k)}\\b`, 'i').test(`${before.text} ${after.text}`));
    return {
      status: 'pair',
      approved,
      index: i,
      total: pairs.length,
      daysApart,
      reason: `${matchedBy === 'words' ? `Both entries mention "${matched.join(', ') || keywords[0]}".` : `The later entry mentions "${matched.join(', ') || keywords[0]}", and the earlier one is about the same subject.`} The earlier one sounds hard; the later one, ${daysApart} days after, says it went well. These are your words — nothing was added.`,
      before: side(before, keywords, STRUGGLE_RE, approved),
      after: side(after, keywords, memoryService.ACHIEVEMENT_RE, approved),
    };
  }
  // Fallback 1: focus sessions the user marked as a win.
  const win = (await FocusSession.find({ user: userId, 'checkIn.keepAsWin': true }).sort({ endedAt: -1 }).limit(1))[0];
  if (win) {
    return {
      status: 'session_win',
      session: { id: String(win._id), goalLabel: win.goalLabel, minutes: win.plannedMinutes, date: (win.endedAt || win.startedAt).toISOString().slice(0, 10), note: win.checkIn?.note || '' },
    };
  }
  return { status: 'none' };
}

async function approvePair(userId, beforeId, afterId) {
  const s = await getSettings(userId);
  const key = pairKey(beforeId, afterId);
  if (!(s.approvedPairs || []).includes(key)) { s.approvedPairs = [...(s.approvedPairs || []), key].slice(-200); await s.save(); }
}

async function hideMemory(userId, memoryId) {
  const owned = await MemoryIndex.findOne({ user: userId, _id: memoryId });
  if (!owned) throw new FutureYouError(404, 'Memory not found');
  const s = await getSettings(userId);
  if (!(s.hiddenProof || []).map(String).includes(String(memoryId))) { s.hiddenProof = [...(s.hiddenProof || []), owned._id]; await s.save(); }
}

async function listHidden(userId) {
  const s = await getSettings(userId);
  const ids = (s.hiddenProof || []).map(String);
  if (!ids.length) return [];
  const rows = await MemoryIndex.find({ user: userId, _id: { $in: ids } });
  return rows.map((r) => memoryService.toPublic(r));
}

async function unhideMemory(userId, memoryId) {
  const s = await getSettings(userId);
  s.hiddenProof = (s.hiddenProof || []).filter((x) => String(x) !== String(memoryId));
  await s.save();
}

// ── Card ──────────────────────────────────────────────────────────────────────
async function getCard(userId, { now = new Date() } = {}) {
  const s = await getSettings(userId);
  const goalLabel = s.goal?.label || '';
  const days = daysUntil(s.goal?.date, s.timezone, now);
  let goalLine = '';
  if (goalLabel && days != null && days >= 0) goalLine = `${goalLabel} is ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}. `;
  else if (goalLabel) goalLine = `You're working towards ${goalLabel}. `;
  const vars = { goalLine, goalShort: goalLabel || 'what you planned' };
  const copy = Object.fromEntries(Object.entries(COPY[s.tone] || COPY.gentle).map(([k, v]) => [k, fill(v, vars).trim()]));

  let futureSelf = null;
  if (s.showFutureSelf) {
    const msg = await FutureSelfMessage.findOne({ user: userId });
    if (msg) futureSelf = { type: msg.messageType, text: msg.messageType === 'text' ? msg.text : '', manageUrl: '/settings' };
  }
  const [proof, back] = await Promise.all([
    getProof(userId, { now }),
    ParkedThought.countDocuments({ user: userId, status: 'returned' }),
  ]);
  return {
    tone: s.tone,
    goal: { label: goalLabel, date: s.goal?.date || '', daysLeft: days },
    copy,
    proof,
    futureSelf,
    returnedThoughts: back,
  };
}

async function recordChoice(userId, choice) {
  if (choice === 'not_happening') {
    const s = await getSettings(userId);
    s.notHappeningCount = (s.notHappeningCount || 0) + 1;
    await s.save();
  }
  const s = await getSettings(userId);
  const vars = { goalShort: s.goal?.label || 'what you planned' };
  return { reply: choice === 'not_now' ? fill((COPY[s.tone] || COPY.gentle).notNow, vars) : '' };
}

// ── Parked thoughts ───────────────────────────────────────────────────────────
function publicThought(t) {
  const o = t.toJSON();
  return {
    id: String(o._id),
    text: o.text,
    status: o.status,
    returnMode: o.returnMode,
    returnAt: o.returnAt,
    eventLabel: o.eventLabel,
    focusSession: o.focusSession ? String(o.focusSession) : null,
    returnedAt: o.returnedAt,
    seenAt: o.seenAt,
    releasedAt: o.releasedAt,
    createdAt: o.createdAt,
  };
}

async function resolveReturn(settings, { returnMode, returnAt, eventDate }, now = new Date()) {
  if (returnMode === 'after_session') return { returnAt: null, shifted: false };
  let at;
  if (returnMode === 'time') {
    at = new Date(returnAt);
    if (Number.isNaN(at.getTime())) throw new FutureYouError(400, 'Pick a valid time');
  } else {
    if (!eventDate) throw new FutureYouError(400, 'Pick the date of the event');
    at = eveningOf(eventDate, settings);
  }
  if (at.getTime() <= now.getTime() + 60 * 1000) throw new FutureYouError(400, 'Pick a time in the future');
  if (at.getTime() > now.getTime() + MAX_PARK_AHEAD_DAYS * DAY) throw new FutureYouError(400, `You can park a thought for up to ${MAX_PARK_AHEAD_DAYS} days`);
  const r = shiftOutOfQuiet(at, settings);
  return { returnAt: r.date, shifted: r.shifted };
}

/** Moves due thoughts to "returned" and closes sessions whose timer ran out. */
async function surfaceDue(userId, now = new Date()) {
  const expired = await FocusSession.find({ user: userId, status: 'active', endsAt: { $lte: now } });
  for (const sess of expired) await closeSession(userId, sess, 'completed', sess.endsAt);
  const due = await ParkedThought.find({ user: userId, status: 'parked', returnAt: { $ne: null, $lte: now } });
  for (const t of due) { t.status = 'returned'; t.returnedAt = now; await t.save(); }
}

async function parkThought(userId, body, now = new Date()) {
  if (!body.acknowledgedSupport && detectDistress(body.text)) {
    return { needsSupport: true, support: CRISIS_RESOURCES };
  }
  const settings = await getSettings(userId);
  const { returnAt, shifted } = await resolveReturn(settings, body, now);
  const t = new ParkedThought({
    user: userId,
    text: body.text,
    returnMode: body.returnMode,
    returnAt,
    eventLabel: body.returnMode === 'after_event' ? body.eventLabel || '' : '',
    origin: body.origin || 'manual',
  });
  if (body.returnMode === 'after_session') {
    const active = await FocusSession.findOne({ user: userId, status: 'active' });
    if (active && active.endsAt > now) t.focusSession = active._id;
  }
  await t.save();
  return { thought: publicThought(t), shiftedForQuietHours: shifted };
}

const STATUS_FILTER = { waiting: 'parked', back: 'returned', released: 'released' };

async function listThoughts(userId, { status = 'waiting', page = 1, limit = 20 }, now = new Date()) {
  await surfaceDue(userId, now);
  const filter = { user: userId, status: STATUS_FILTER[status] };
  const [items, total, parked, back, released] = await Promise.all([
    ParkedThought.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    ParkedThought.countDocuments(filter),
    ParkedThought.countDocuments({ user: userId, status: 'parked' }),
    ParkedThought.countDocuments({ user: userId, status: 'returned' }),
    ParkedThought.countDocuments({ user: userId, status: 'released' }),
  ]);
  return { items: items.map(publicThought), page, total, hasMore: page * limit < total, counts: { waiting: parked, back, released } };
}

async function ownThought(userId, id) {
  const t = await ParkedThought.findOne({ user: userId, _id: id });
  if (!t) throw new FutureYouError(404, 'Thought not found');
  return t;
}

async function getThought(userId, id, now = new Date()) {
  await surfaceDue(userId, now);
  const t = await ownThought(userId, id);
  if (t.status === 'returned' && !t.seenAt) { t.seenAt = now; await t.save(); }
  return publicThought(t);
}

async function updateThought(userId, id, body, now = new Date()) {
  const t = await ownThought(userId, id);
  if (t.status === 'released') throw new FutureYouError(409, 'This thought was let go. Park it again to change it.');
  if (body.text !== undefined) {
    if (!body.acknowledgedSupport && detectDistress(body.text)) return { needsSupport: true, support: CRISIS_RESOURCES };
    t.text = body.text;
  }
  let shifted = false;
  if (body.returnMode !== undefined) {
    const settings = await getSettings(userId);
    const r = await resolveReturn(settings, body, now);
    t.returnMode = body.returnMode;
    t.returnAt = r.returnAt;
    t.eventLabel = body.returnMode === 'after_event' ? body.eventLabel || '' : '';
    t.focusSession = null;
    t.status = 'parked';
    t.returnedAt = null;
    t.seenAt = null;
    shifted = r.shifted;
  }
  await t.save();
  return { thought: publicThought(t), shiftedForQuietHours: shifted };
}

async function releaseThought(userId, id, now = new Date()) {
  const t = await ownThought(userId, id);
  t.status = 'released';
  t.releasedAt = now;
  await t.save();
  return publicThought(t);
}

async function deleteThought(userId, id) {
  const r = await ParkedThought.deleteOne({ user: userId, _id: id });
  if (!r.deletedCount) throw new FutureYouError(404, 'Thought not found');
}

// ── Focus sessions ────────────────────────────────────────────────────────────
function publicSession(s) {
  const o = s.toJSON();
  return {
    id: String(o._id),
    goalLabel: o.goalLabel,
    plannedMinutes: o.plannedMinutes,
    startedAt: o.startedAt,
    endsAt: o.endsAt,
    endedAt: o.endedAt,
    status: o.status,
    parkedThought: o.parkedThought ? String(o.parkedThought) : null,
    checkIn: o.checkIn?.outcome ? { outcome: o.checkIn.outcome, note: o.checkIn.note, keepAsWin: o.checkIn.keepAsWin, at: o.checkIn.at } : null,
  };
}

async function closeSession(userId, sess, status, at) {
  sess.status = status;
  sess.endedAt = at;
  await sess.save();
  // Thoughts parked "until this session ends" come back now (respecting quiet hours).
  const settings = await getSettings(userId);
  const linked = await ParkedThought.find({ user: userId, status: 'parked', returnMode: 'after_session', focusSession: sess._id });
  for (const t of linked) {
    const r = shiftOutOfQuiet(at, settings);
    t.returnAt = r.date;
    if (!r.shifted) { t.status = 'returned'; t.returnedAt = at; }
    await t.save();
  }
}

async function startSession(userId, { goalLabel = '', minutes, parkedThoughtId }, now = new Date()) {
  await surfaceDue(userId, now);
  const active = await FocusSession.findOne({ user: userId, status: 'active' });
  if (active) throw new FutureYouError(409, 'A focus session is already running');
  let thought = null;
  if (parkedThoughtId) {
    thought = await ownThought(userId, parkedThoughtId);
    if (thought.status !== 'parked') throw new FutureYouError(409, 'That thought is not parked');
  }
  const sess = await new FocusSession({
    user: userId, goalLabel, plannedMinutes: minutes, startedAt: now, endsAt: new Date(now.getTime() + minutes * 60000),
    parkedThought: thought ? thought._id : null,
  }).save();
  // Link the chosen thought and any "after my next session" thoughts waiting for a session.
  const waiting = await ParkedThought.find({ user: userId, status: 'parked', returnMode: 'after_session', focusSession: null });
  for (const t of waiting) { t.focusSession = sess._id; await t.save(); }
  if (thought && thought.returnMode === 'after_session' && !thought.focusSession) { thought.focusSession = sess._id; await thought.save(); }
  return publicSession(sess);
}

async function activeSession(userId, now = new Date()) {
  await surfaceDue(userId, now);
  const sess = await FocusSession.findOne({ user: userId, status: 'active' });
  if (sess) return { session: publicSession(sess), needsCheckIn: null };
  const recent = (await FocusSession.find({ user: userId, status: { $in: ['completed', 'stopped'] } }).sort({ endedAt: -1 }).limit(5))
    .find((s) => !s.checkIn?.outcome && now - s.endedAt < 2 * DAY);
  return { session: null, needsCheckIn: recent ? publicSession(recent) : null };
}

async function endSession(userId, id, { reason }, now = new Date()) {
  const sess = await FocusSession.findOne({ user: userId, _id: id });
  if (!sess) throw new FutureYouError(404, 'Session not found');
  if (sess.status !== 'active') return publicSession(sess);
  const finished = reason === 'completed' || now.getTime() >= sess.endsAt.getTime() - 30 * 1000;
  await closeSession(userId, sess, finished ? 'completed' : 'stopped', now);
  return publicSession(sess);
}

async function checkIn(userId, id, { outcome, note = '', keepAsWin = false }, now = new Date()) {
  const sess = await FocusSession.findOne({ user: userId, _id: id });
  if (!sess) throw new FutureYouError(404, 'Session not found');
  if (sess.status === 'active') throw new FutureYouError(409, 'End the session before checking in');
  sess.checkIn = { outcome, note, keepAsWin: outcome !== 'not_today' && Boolean(keepAsWin), at: now };
  await sess.save();
  const s = await getSettings(userId);
  const c = COPY[s.tone] || COPY.gentle;
  const minutes = Math.max(1, Math.round(((sess.endedAt || now) - sess.startedAt) / 60000));
  const reply = fill(outcome === 'not_today' ? c.sessionSkipped : c.sessionDone, { minutesText: `${minutes} minute${minutes === 1 ? '' : 's'}` });
  const back = await ParkedThought.find({ user: userId, status: 'returned', focusSession: sess._id });
  return { session: publicSession(sess), reply, returnedThoughts: back.map(publicThought) };
}

// ── Notifications (in-app bell) ───────────────────────────────────────────────
// Never includes the thought's text, so nothing private shows in a glance.
async function notifications(userId, now = new Date()) {
  await surfaceDue(userId, now);
  const s = await getSettings(userId);
  const seen = s.notificationsSeenAt ? s.notificationsSeenAt.getTime() : 0;
  const [back, ended, upcoming] = await Promise.all([
    ParkedThought.find({ user: userId, status: 'returned', seenAt: null }).sort({ returnedAt: -1 }).limit(10),
    FocusSession.find({ user: userId, status: { $in: ['completed', 'stopped'] }, endedAt: { $gte: new Date(now - 2 * DAY) } }).sort({ endedAt: -1 }).limit(5),
    ParkedThought.find({ user: userId, status: 'parked', returnAt: { $gte: now, $lte: new Date(now.getTime() + 12 * 60 * 60 * 1000) } }).sort({ returnAt: 1 }).limit(5),
  ]);
  const items = [
    ...back.map((t) => ({ id: `t:${t._id}`, kind: 'thought_back', title: 'A parked thought is back', sub: "Look at it when you're ready.", href: `/future-you/parked/${t._id}`, at: t.returnedAt, unread: true })),
    ...ended.filter((x) => !x.checkIn?.outcome).map((x) => ({ id: `s:${x._id}`, kind: 'checkin', title: 'Session finished', sub: `${x.plannedMinutes} minutes${x.goalLabel ? ` on ${x.goalLabel}` : ''} · how did it go?`, href: `/future-you/session?checkin=${x._id}`, at: x.endedAt, unread: true })),
    ...upcoming.map((t) => ({ id: `u:${t._id}`, kind: 'upcoming', title: 'A parked thought returns soon', sub: `Scheduled for ${new Intl.DateTimeFormat('en-IN', { timeZone: safeTz(s.timezone), hour: 'numeric', minute: '2-digit' }).format(t.returnAt)}`, href: '/future-you/parked', at: t.returnAt, unread: false })),
  ];
  const unreadCount = items.filter((i) => i.unread && new Date(i.at).getTime() > seen).length;
  return { items, unreadCount, quietHours: `${s.quietStart}–${s.quietEnd}` };
}

async function markNotificationsSeen(userId, now = new Date()) {
  const s = await getSettings(userId);
  s.notificationsSeenAt = now;
  await s.save();
}

// ── Account lifecycle ─────────────────────────────────────────────────────────
async function deleteAllForUser(userId) {
  await Promise.all([
    ParkedThought.deleteMany({ user: userId }),
    FocusSession.deleteMany({ user: userId }),
    FutureYouSettings.deleteMany({ user: userId }),
  ]);
}

async function exportForUser(userId) {
  const [thoughts, sessions, settings] = await Promise.all([
    ParkedThought.find({ user: userId }),
    FocusSession.find({ user: userId }),
    FutureYouSettings.findOne({ user: userId }),
  ]);
  return { parkedThoughts: thoughts.map(publicThought), focusSessions: sessions.map(publicSession), settings: settings ? publicSettings(settings) : null };
}

module.exports = {
  FutureYouError,
  COPY,
  detectDistress,
  shiftOutOfQuiet,
  daysUntil,
  goalKeywords,
  getSettings,
  publicSettings,
  updateSettings,
  getCard,
  recordChoice,
  getProof,
  approvePair,
  hideMemory,
  unhideMemory,
  listHidden,
  parkThought,
  listThoughts,
  getThought,
  updateThought,
  releaseThought,
  deleteThought,
  startSession,
  activeSession,
  endSession,
  checkIn,
  notifications,
  markNotificationsSeen,
  deleteAllForUser,
  exportForUser,
  _internal: { eveningOf, inQuiet, findProofPairs, mongoose },
};
