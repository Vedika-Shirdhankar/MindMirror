// controllers/memoryController.js — Memory Intelligence API (/api/memory). Every query is scoped to req.userId.

const mongoose = require('mongoose');
const User = require('../models/User');
const LifeChapter = require('../models/LifeChapter');
const MemoryIndex = require('../models/MemoryIndex');
const memoryService = require('../services/memoryService');
const temporal = require('../services/temporalMemoryService');
const agent = require('../services/memoryAgentService');
const reflections = require('../services/reflectionStudioService');
const insights = require('../services/memoryInsightsService');
const { todayInTimezone } = require('../utils/dayframeQuery');

const httpError = (status, message) => Object.assign(new Error(message), { status });
const loadUser = (id) => User.findById(id).select('aiConsent language');

/**
 * Keeps the index fresh before reads (throttled + deduplicated inside the service).
 * Default: no AI (embed: false) — opening any Memory view never calls Gemini.
 * Embeddings are made only when the user acts: POST /sync (Update memories), Ask,
 * Create reflection — those pass { embed: true }.
 */
async function ensureSynced(userId, opts = { embed: false }) {
  try { await memoryService.syncUserMemories(userId, opts); } catch (e) { /* reads still work on the last good index */ }
}

// POST /api/memory/sync
async function sync(req, res, next) {
  try { res.json({ stats: await memoryService.syncUserMemories(req.userId, { force: true }) }); } catch (err) { next(err); }
}

// GET /api/memory/items?from&to&sourceType&page&limit&noAi&rating&mood
// noAi=1: bring the index up to date without any AI call (used by Past Entries).
async function listItems(req, res, next) {
  try {
    // First page always re-checks sources so a just-written entry shows up; Load more reuses it.
    await ensureSynced(req.userId, { embed: false, force: req.query.page === 1 });
    const { from, to, sourceType, page, limit, rating, mood } = req.query;
    const selfMood = rating ? { scale: 'rating5', value: rating } : mood ? { scale: 'label', value: mood } : undefined;
    const all = await memoryService.listMemories(req.userId, { from, to, sourceType, selfMood });
    const start = (page - 1) * limit;
    const slice = all.slice(start, start + limit);
    const hydrated = await memoryService.hydrate(req.userId, slice);
    res.json({
      items: hydrated.map((h) => ({ ...h, text: undefined, excerpt: memoryService.excerpt(h.text, 240) })),
      total: all.length, page, limit, hasMore: start + limit < all.length,
    });
  } catch (err) { next(err); }
}

// GET /api/memory/items/:sourceType/:sourceId — the original memory
async function getItem(req, res, next) {
  try {
    await ensureSynced(req.userId);
    const m = await memoryService.findMemory(req.userId, req.params.sourceType, req.params.sourceId);
    if (!m) throw httpError(404, 'Memory not found.');
    const [h] = await memoryService.hydrate(req.userId, [m]);
    res.json({ memory: h });
  } catch (err) { next(err); }
}

// GET /api/memory/items/:sourceType/:sourceId/connections?explain=1
async function getConnections(req, res, next) {
  try {
    await ensureSynced(req.userId);
    const m = await memoryService.findMemory(req.userId, req.params.sourceType, req.params.sourceId);
    if (!m) throw httpError(404, 'Memory not found.');
    const pool = await memoryService.listMemories(req.userId, { withEmbedding: true, limit: 2000 });
    const base = temporal.findConnections(m, pool, { limit: 6 });

    const [self] = await memoryService.hydrate(req.userId, [m]);
    const hydrated = await memoryService.hydrate(req.userId, base.map((c) => c.memory));
    const withText = base.map((c, i) => ({ ...c, memory: { ...c.memory.toObject({ getters: true }), text: hydrated[i].text } }));
    let result = { candidates: withText, aiChecked: false };
    if (req.query.explain) {
      const user = await loadUser(req.userId);
      result = await temporal.explainConnections({ ...m.toObject({ getters: true }), text: self.text }, withText, { user });
    }

    const pub = new Map(hydrated.map((h) => [h.id, h]));
    const rt = temporal.recurringTopics(pool, { minDays: 2, limit: 50 });
    res.json({
      memory: { ...self, text: undefined },
      connections: result.candidates.map((c) => {
        const h = pub.get(String(c.memory._id));
        return {
          memory: { ...h, text: undefined, excerpt: memoryService.excerpt(h.text, 220) },
          relation: c.relation, direction: c.direction, daysApart: c.daysApart, kind: c.kind,
          similarity: c.similarity, sharedTopics: c.sharedTopics, reasons: c.reasons, explanation: c.explanation || null,
        };
      }),
      recurringThemes: rt.filter((t) => (m.topics || []).includes(t.topic)).map((t) => ({ topic: t.topic, days: t.days, first: t.first, last: t.last })),
      goalSignals: { hasGoals: Boolean(m.signals?.hasGoals), hasAchievement: Boolean(m.signals?.hasAchievement) },
      aiChecked: result.aiChecked,
    });
  } catch (err) { next(err); }
}

// GET /api/memory/threads?from&to
async function getThreads(req, res, next) {
  try {
    await ensureSynced(req.userId);
    const pool = await memoryService.listMemories(req.userId, { from: req.query.from, to: req.query.to, withEmbedding: true, limit: 1500 });
    const threads = temporal.buildThreads(pool, { minSize: 3 }).slice(0, 12);
    const hydrated = await memoryService.hydrate(req.userId, threads.flatMap((t) => t.memories));
    const byId = new Map(hydrated.map((h) => [h.id, h]));
    const user = await loadUser(req.userId);
    const labelled = await temporal.labelThreads(threads, new Map(hydrated.map((h) => [h.id, h.text])), { user });
    res.json({
      threads: labelled.map((t) => ({
        id: t.id, label: t.label, summary: t.summary, aiLabelled: t.aiLabelled, from: t.from, to: t.to, spanDays: t.spanDays, sharedTopics: t.sharedTopics,
        memories: t.memories.map((m) => { const h = byId.get(String(m._id)); return { ...h, text: undefined, excerpt: memoryService.excerpt(h.text, 160) }; }),
      })),
      recurringTopics: temporal.recurringTopics(pool, { minDays: 2, limit: 20 }).map(({ memoryIds, ...t }) => t),
      totalMemories: pool.length,
    });
  } catch (err) { next(err); }
}

// POST /api/memory/ask  { question, timezone, history }
async function ask(req, res, next) {
  try {
    await ensureSynced(req.userId, { embed: true }); // the user asked a question
    const user = await loadUser(req.userId);
    const result = await agent.askPast(req.userId, { ...req.body, user });
    res.json(result);
  } catch (err) { next(err); }
}

// GET /api/memory/reflections?period&date&timezone   ·   POST /api/memory/reflections/generate
// GET: facts only, index synced without AI. POST: the user clicked Create reflection.
async function getReflection(req, res, next) {
  try {
    await ensureSynced(req.userId, { embed: req.method === 'POST' }); // POST = Create reflection
    const src = req.method === 'POST' ? req.body : req.query;
    const user = await loadUser(req.userId);
    res.json(await reflections.getReflection(req.userId, { ...src, generate: req.method === 'POST', user }));
  } catch (err) { next(err); }
}

// ─── Life Chapters ────────────────────────────────────────────────────────────

async function ownedChapter(req) {
  if (!mongoose.isValidObjectId(req.params.id)) throw httpError(404, 'Chapter not found.');
  const c = await LifeChapter.findOne({ _id: req.params.id, user: req.userId });
  if (!c) throw httpError(404, 'Chapter not found.');
  return c;
}

/** Only memories that exist in the user's own index may be attached. */
async function validRefs(userId, refs = []) {
  const out = [];
  for (const r of refs.slice(0, 200)) {
    if (!mongoose.isValidObjectId(r.sourceId)) continue;
    const m = await MemoryIndex.findOne({ user: userId, sourceType: r.sourceType, sourceId: r.sourceId });
    if (m) out.push({ sourceType: m.sourceType, sourceId: m.sourceId });
  }
  return out;
}

async function chapterSummary(c) {
  const json = c.toJSON();
  return { _id: json._id, title: json.title, description: json.description, color: json.color, origin: json.origin, memoryCount: json.memories.length, createdAt: json.createdAt, updatedAt: json.updatedAt };
}

async function listChapters(req, res, next) {
  try {
    const chapters = await LifeChapter.find({ user: req.userId }).sort({ updatedAt: -1 });
    res.json({ chapters: await Promise.all(chapters.map(chapterSummary)) });
  } catch (err) { next(err); }
}

async function createChapter(req, res, next) {
  try {
    await ensureSynced(req.userId);
    const { title, description, color, memories, origin } = req.body;
    const refs = await validRefs(req.userId, memories);
    const c = await new LifeChapter({
      user: req.userId, title, description, color, origin: origin === 'suggested' ? 'suggested' : 'manual',
      memories: refs.map((r) => ({ ...r, addedBy: origin === 'suggested' ? 'suggestion' : 'user' })),
    }).save();
    res.status(201).json({ chapter: await chapterSummary(c) });
  } catch (err) { next(err); }
}

async function getChapter(req, res, next) {
  try {
    const c = await ownedChapter(req);
    const { page, limit } = req.query;
    const rows = [];
    for (const r of c.memories) {
      const m = await MemoryIndex.findOne({ user: req.userId, sourceType: r.sourceType, sourceId: r.sourceId });
      if (m) rows.push(m);
    }
    rows.sort((a, b) => a.date - b.date); // chronological
    const start = (page - 1) * limit;
    const hydrated = await memoryService.hydrate(req.userId, rows.slice(start, start + limit));
    res.json({
      chapter: await chapterSummary(c),
      memories: hydrated.map((h) => ({ ...h, text: undefined, excerpt: memoryService.excerpt(h.text, 260) })),
      total: rows.length, page, limit, hasMore: start + limit < rows.length,
      missing: c.memories.length - rows.length, // originals deleted since they were added
    });
  } catch (err) { next(err); }
}

async function updateChapter(req, res, next) {
  try {
    const c = await ownedChapter(req);
    const { title, description, color } = req.body;
    if (title !== undefined) c.title = title;
    if (description !== undefined) c.description = description;
    if (color !== undefined) c.color = color;
    await c.save();
    res.json({ chapter: await chapterSummary(c) });
  } catch (err) { next(err); }
}

async function updateChapterMemories(req, res, next) {
  try {
    const c = await ownedChapter(req);
    const add = await validRefs(req.userId, req.body.add || []);
    const remove = new Set((req.body.remove || []).map((r) => `${r.sourceType}:${r.sourceId}`));
    const have = new Set(c.memories.map((m) => `${m.sourceType}:${m.sourceId}`));
    c.memories = c.memories.filter((m) => !remove.has(`${m.sourceType}:${m.sourceId}`));
    add.forEach((r) => { if (!have.has(`${r.sourceType}:${r.sourceId}`)) c.memories.push({ ...r, addedBy: 'user' }); });
    await c.save();
    res.json({ chapter: await chapterSummary(c) });
  } catch (err) { next(err); }
}

async function deleteChapter(req, res, next) {
  try {
    const c = await ownedChapter(req);
    await LifeChapter.deleteOne({ _id: c._id, user: req.userId }); // memories themselves are untouched
    res.json({ success: true });
  } catch (err) { next(err); }
}

async function chapterSuggestions(req, res, next) {
  try {
    await ensureSynced(req.userId);
    const user = await loadUser(req.userId);
    res.json({ suggestions: await insights.suggestChapters(req.userId, { user }) });
  } catch (err) { next(err); }
}

// GET /api/memory/graph   ·   GET /api/memory/numbers
async function getGraph(req, res, next) {
  try {
    await ensureSynced(req.userId);
    res.json(await insights.buildGraph(req.userId, req.query));
  } catch (err) { next(err); }
}

async function getNumbers(req, res, next) {
  try {
    await ensureSynced(req.userId);
    res.json(await insights.lifeInNumbers(req.userId, { today: todayInTimezone(req.query.timezone) }));
  } catch (err) { next(err); }
}

module.exports = {
  sync, listItems, getItem, getConnections, getThreads, ask, getReflection,
  listChapters, createChapter, getChapter, updateChapter, updateChapterMemories, deleteChapter, chapterSuggestions,
  getGraph, getNumbers,
};
