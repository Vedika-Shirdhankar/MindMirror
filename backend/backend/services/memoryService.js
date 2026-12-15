// services/memoryService.js
// Unified Memory Integration — one retrieval interface over every memory source.
//
//   source                      model            sourceType   notes
//   text journal / voice journal JournalEntry     journal      voice dictation is saved as a journal entry
//   DayFrame (verified only)     JournalEntry*    dayframe     *the mirrored entry; refId → DayFrameEntry
//   video reflection             VideoReflection  video        transcript is AI-transcribed
//   Journal Studio page          StudioEntry      studio       demo pages excluded
//   Mind Dump                    —                —            does not exist in this codebase
//
// MemoryIndex rows hold references + metadata + embeddings; text is read from the source
// on demand (hydrate), so originals are never duplicated. Reuses existing embeddings
// (JournalEntry.embedding, VideoReflection.embedding) and utils/embeddings for the rest.

const crypto = require('crypto');
const mongoose = require('mongoose');
const MemoryIndex = require('../models/MemoryIndex');
const JournalEntry = require('../models/JournalEntry');
const VideoReflection = require('../models/VideoReflection');
const StudioEntry = require('../models/StudioEntry');
const DayFrameEntry = require('../models/DayFrameEntry');
const { generateEmbedding, EMBEDDING_DIMENSIONS } = require('../utils/embeddings');
const { getApiKeys } = require('../utils/geminiHelper');
const logger = require('../utils/logger');

const MAX_TEXT = 6000;
const MAX_NEW_EMBEDDINGS_PER_SYNC = 12;
const SYNC_MIN_INTERVAL_MS = 30 * 1000;

const GOAL_RE = /\b(goals?|plan(?:ning)? to|want to|aim(?:ing)? to|hope to|going to start|resolution|target|tomorrow'?s goals?|i will (?:try|start|finish))\b/i;
const ACHIEVEMENT_RE = /\b(completed|finished|achieved|accomplished|passed|cleared|won|got (?:selected|placed|an offer|the job|accepted)|solved \d+|reached|milestone|finally (?:did|managed|got)|proud of (?:myself|completing))\b/i;

const normTopic = (t) => String(t || '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
const normActivity = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40);
const stripHtml = (h) => String(h || '').replace(/<\s*(br|\/p|\/li|\/h\d)\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
const titleFrom = (text) => {
  const first = String(text || '').replace(/^[^:\n]{0,40}:\n/, '').split('\n').find((l) => l.trim()) || '';
  return first.trim().slice(0, 90);
};
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 32);

// ─── Source adapters ──────────────────────────────────────────────────────────
// Each returns plain "memory candidates" built from DECRYPTED documents (no .lean()).

async function loadJournalCandidates(userId) {
  const docs = await JournalEntry.find({ user: userId }).select('+embedding');
  const dfIds = docs.filter((d) => d.source === 'dayframe' && d.dayFrameEntry).map((d) => d.dayFrameEntry);
  const dayframes = dfIds.length
    ? await DayFrameEntry.find({ user: userId, _id: { $in: dfIds } })
    : [];
  const dfMap = new Map(dayframes.map((d) => [String(d._id), d]));

  return docs.map((d) => {
    const o = d.toObject({ getters: true });
    const isDayFrame = o.source === 'dayframe' && o.dayFrameEntry;
    const df = isDayFrame ? dfMap.get(String(o.dayFrameEntry)) : null;
    const content = df ? (df.structuredContent || {}) : null;
    if (isDayFrame && (!df || !df.userVerified)) return null; // only verified handwriting counts as memory
    const text = String(o.text || '');
    return {
      sourceType: isDayFrame ? 'dayframe' : 'journal',
      sourceId: o._id,
      refId: isDayFrame ? o.dayFrameEntry : null,
      date: o.date || o.createdAt,
      text,
      title: titleFrom(content?.highlights || text),
      categories: [...(o.themes || []), ...(df?.categories || [])],
      activities: (content?.activities || []).map(normActivity).filter(Boolean),
      hasGoals: Boolean((content?.tomorrowGoals || '').trim()) || GOAL_RE.test(text),
      selfMood: content?.dayRating
        ? { scale: 'rating5', value: content.dayRating }
        : (!isDayFrame && Number.isFinite(o.mood) ? { scale: 'slider10', value: o.mood } : { scale: '', value: null }),
      verification: isDayFrame ? 'user-verified' : 'user-written',
      embedding: Array.isArray(o.embedding) && o.embedding.length ? o.embedding : null,
      sourceCreatedAt: o.createdAt,
    };
  }).filter(Boolean);
}

async function loadVideoCandidates(userId) {
  const docs = await VideoReflection.find({ user: userId }).select('+embedding');
  return docs.map((d) => {
    const o = d.toObject({ getters: true });
    const text = [o.title, o.note, o.transcript].filter(Boolean).join('\n\n');
    if (!text.trim()) return null;
    return {
      sourceType: 'video',
      sourceId: o._id,
      refId: null,
      date: o.createdAt,
      text,
      title: String(o.title || '').slice(0, 90),
      categories: o.themes || [],
      activities: [],
      hasGoals: GOAL_RE.test(text) || (o.actionable_next_steps || []).length > 0,
      selfMood: { scale: '', value: null },
      verification: 'ai-transcribed',
      embedding: Array.isArray(o.embedding) && o.embedding.length ? o.embedding : null,
      sourceCreatedAt: o.createdAt,
    };
  }).filter(Boolean);
}

async function loadStudioCandidates(userId) {
  const docs = await StudioEntry.find({ userId, isDemo: { $ne: true } });
  return docs.map((d) => {
    const o = d.toObject({ getters: true });
    const body = stripHtml(o.content);
    const text = [o.title, body].filter(Boolean).join('\n\n');
    if (!text.trim()) return null;
    return {
      sourceType: 'studio',
      sourceId: o._id,
      refId: null,
      date: new Date(o.createdAt),
      text,
      title: (o.title || titleFrom(body)).slice(0, 90),
      categories: [],
      activities: [],
      hasGoals: GOAL_RE.test(text),
      selfMood: o.mood ? { scale: 'label', value: o.mood } : { scale: '', value: null },
      verification: 'user-written',
      embedding: null,
      sourceCreatedAt: new Date(o.createdAt),
    };
  }).filter(Boolean);
}

async function loadAllCandidates(userId) {
  const [j, v, s] = await Promise.all([loadJournalCandidates(userId), loadVideoCandidates(userId), loadStudioCandidates(userId)]);
  return [...j, ...v, ...s];
}

// ─── Sync ─────────────────────────────────────────────────────────────────────

const inflight = new Map();
const lastSync = new Map();
const lastLightSync = new Map(); // no-AI syncs (embed: false)

function contentHashOf(c) {
  return hash(JSON.stringify([c.text.slice(0, MAX_TEXT), new Date(c.date).toISOString().slice(0, 10), [...c.categories].sort(), c.activities, c.selfMood, c.verification]));
}

/**
 * Brings the user's MemoryIndex in line with their sources. Idempotent:
 * unchanged records (same contentHash) are skipped, so nothing is re-processed twice.
 * Concurrent calls for the same user share one run.
 */
/**
 * embed: false — update the index without any AI call (no embeddings are generated).
 * Rows that still need a vector are marked 'missing'; the next normal sync fills them in.
 * Used by pages that only list entries (Past Entries), so opening them never calls Gemini.
 */
async function syncUserMemories(userId, { force = false, now = Date.now(), embed = true } = {}) {
  const key = String(userId);
  if (inflight.has(key)) {
    const running = inflight.get(key);
    // A no-AI run can't stand in for a full one: wait for it, then run the full sync.
    if (embed && running.noAi) {
      await running.catch(() => {});
      return syncUserMemories(userId, { force, now, embed });
    }
    return running;
  }
  const last = embed ? lastSync.get(key) : Math.max(lastSync.get(key) || 0, lastLightSync.get(key) || 0);
  if (!force && last && now - last < SYNC_MIN_INTERVAL_MS) {
    return { skipped: true, reason: 'recently-synced' };
  }
  const run = (async () => {
    const stats = { created: 0, updated: 0, unchanged: 0, removed: 0, embedded: 0, embeddingFailed: 0 };
    const candidates = await loadAllCandidates(userId);
    const existing = await MemoryIndex.find({ user: userId }).select('+embedding');
    const byKey = new Map(existing.map((m) => [`${m.sourceType}:${m.sourceId}`, m]));
    const seen = new Set();
    let embedBudget = embed && getApiKeys().length ? MAX_NEW_EMBEDDINGS_PER_SYNC : 0;

    for (const c of candidates) {
      const k = `${c.sourceType}:${c.sourceId}`;
      seen.add(k);
      const h = contentHashOf(c);
      let doc = byKey.get(k);
      const embeddingOk = doc && doc.embeddingStatus === 'ready';
      if (doc && doc.contentHash === h && (embeddingOk || (!c.embedding && embedBudget === 0))) { stats.unchanged++; continue; }

      const isNew = !doc;
      if (!doc) doc = new MemoryIndex({ user: userId, sourceType: c.sourceType, sourceId: c.sourceId });
      const textChanged = doc.contentHash !== h;
      doc.refId = c.refId;
      doc.date = c.date;
      doc.title = c.title || '(untitled)';
      doc.categories = [...new Set(c.categories.map(normTopic).filter(Boolean))].slice(0, 12);
      doc.topics = [...new Set([...doc.categories, ...c.activities])].slice(0, 20);
      doc.signals = {
        hasGoals: c.hasGoals,
        hasAchievement: ACHIEVEMENT_RE.test(c.text),
        activities: [...new Set(c.activities)].slice(0, 15),
        selfMood: c.selfMood,
      };
      doc.verification = c.verification;
      doc.wordCount = c.text.split(/\s+/).filter(Boolean).length;
      doc.sourceCreatedAt = c.sourceCreatedAt;
      doc.contentHash = h;
      doc.syncedAt = new Date(now);

      // Embeddings: reuse the source's own vector when it has one; otherwise generate (budgeted).
      if (c.embedding && c.embedding.length === EMBEDDING_DIMENSIONS) {
        doc.embedding = c.embedding;
        doc.embeddingStatus = 'ready';
      } else if (c.embedding && c.embedding.length) {
        doc.embedding = c.embedding; // non-standard length (tests / legacy) — still usable for same-length comparisons
        doc.embeddingStatus = 'ready';
      } else if ((textChanged || !embeddingOk) && embedBudget > 0) {
        embedBudget--;
        try {
          doc.embedding = await generateEmbedding(c.text.slice(0, MAX_TEXT));
          doc.embeddingStatus = 'ready';
          stats.embedded++;
        } catch (e) {
          doc.embeddingStatus = 'failed';
          stats.embeddingFailed++;
          logger.warn({ message: 'Memory embedding failed', sourceType: c.sourceType, error: e.message });
        }
      } else if (!embeddingOk) {
        doc.embeddingStatus = 'missing';
      }
      await doc.save();
      if (isNew) stats.created++; else stats.updated++;
    }

    const stale = existing.filter((m) => !seen.has(`${m.sourceType}:${m.sourceId}`));
    if (stale.length) {
      await MemoryIndex.deleteMany({ user: userId, _id: { $in: stale.map((m) => m._id) } });
      stats.removed = stale.length;
    }
    // Only a full sync counts for the full-sync throttle, so embeddings aren't delayed.
    (embed ? lastSync : lastLightSync).set(key, now);
    return stats;
  })().finally(() => inflight.delete(key));
  run.noAi = !embed;
  inflight.set(key, run);
  return run;
}

// ─── Hydration (read original content on demand) ──────────────────────────────

const OPEN_URL = {
  journal: () => '/write/journal',
  dayframe: (m) => (m.refId ? `/write/daily?entry=${m.refId}` : '/write/daily'),
  video: () => '/write/record',
  studio: () => '/write/journal?mode=styled',
};
const SOURCE_LABEL = { journal: 'Journal', dayframe: 'DayFrame (handwritten)', video: 'Video reflection', studio: 'Journal Studio' };

/** Adds `text` (decrypted original) to index rows, batching one query per source collection. */
async function hydrate(userId, memories) {
  const ids = { journal: [], video: [], studio: [] };
  for (const m of memories) ids[m.sourceType === 'dayframe' ? 'journal' : m.sourceType].push(m.sourceId);
  const [j, v, s] = await Promise.all([
    ids.journal.length ? JournalEntry.find({ user: userId, _id: { $in: ids.journal } }) : [],
    ids.video.length ? VideoReflection.find({ user: userId, _id: { $in: ids.video } }) : [],
    ids.studio.length ? StudioEntry.find({ userId, _id: { $in: ids.studio } }) : [],
  ]);
  const text = new Map();
  j.forEach((d) => text.set(String(d._id), String(d.text || '')));
  v.forEach((d) => text.set(String(d._id), [d.title, d.note, d.transcript].filter(Boolean).join('\n\n')));
  s.forEach((d) => text.set(String(d._id), [d.title, stripHtml(d.content)].filter(Boolean).join('\n\n')));
  return memories.map((m) => ({ ...toPublic(m), text: text.get(String(m.sourceId)) ?? null }));
}

/** Client-safe shape of an index row. */
function toPublic(m) {
  const o = typeof m.toJSON === 'function' ? m.toJSON() : { ...m };
  return {
    id: String(o._id),
    sourceType: o.sourceType,
    sourceId: String(o.sourceId),
    refId: o.refId ? String(o.refId) : null,
    sourceLabel: SOURCE_LABEL[o.sourceType],
    date: new Date(o.date).toISOString().slice(0, 10),
    title: o.title || '',
    categories: o.categories || [],
    topics: o.topics || [],
    signals: o.signals || {},
    verification: o.verification,
    openUrl: OPEN_URL[o.sourceType](o),
    createdAt: o.createdAt,
  };
}

function excerpt(text, max = 280) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Index rows for a user, optionally date-bounded (YYYY-MM-DD inclusive), newest first. */
// selfMood: { scale, value } — only moods the user set (DayFrame rating5, Studio label).
async function listMemories(userId, { from, to, sourceType, selfMood, withEmbedding = false, limit } = {}) {
  const filter = { user: userId };
  if (from || to) {
    filter.date = {};
    if (from) filter.date.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) filter.date.$lte = new Date(`${to}T23:59:59.999Z`);
  }
  if (sourceType) filter.sourceType = sourceType;
  if (selfMood) {
    filter['signals.selfMood.scale'] = selfMood.scale;
    filter['signals.selfMood.value'] = selfMood.value;
  }
  const q = MemoryIndex.find(filter).sort({ date: -1 });
  if (withEmbedding) q.select('+embedding');
  if (limit) q.limit(limit);
  return q;
}

async function findMemory(userId, sourceType, sourceId) {
  if (!mongoose.isValidObjectId(sourceId)) return null;
  return MemoryIndex.findOne({ user: userId, sourceType, sourceId }).select('+embedding');
}

/** True when a memory may be included in Gemini prompts (respects DayFrame AI consent). */
function aiAllowed(memory, user) {
  if (memory.sourceType === 'dayframe' && user?.aiConsent?.dayFrameAnalysis === false) return false;
  return true;
}

function _resetSyncState() { inflight.clear(); lastSync.clear(); lastLightSync.clear(); }

module.exports = {
  syncUserMemories,
  hydrate,
  listMemories,
  findMemory,
  toPublic,
  excerpt,
  aiAllowed,
  normTopic,
  stripHtml,
  GOAL_RE,
  ACHIEVEMENT_RE,
  SOURCE_LABEL,
  _resetSyncState,
  _internal: { loadAllCandidates, contentHashOf },
};
