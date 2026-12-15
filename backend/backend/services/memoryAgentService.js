// services/memoryAgentService.js
// "Talk to Your Past" — a bounded, tool-using agent over the user's own memories.
//
// Loop (max MAX_STEPS tool rounds), Gemini function calling:
//   question ─► Gemini decides ─► search_memories / get_memories_in_period / open_memory /
//              list_recurring_topics / list_chapters ─► results back to Gemini ─► … ─► answer
//
// Grounding guarantees (enforced in code, not just in the prompt):
//   • the model only ever sees memories the tools returned; each gets a ref (M1, M2…);
//   • citations in the answer are validated against refs actually returned — others are stripped;
//   • an answer with no valid citation is replaced by an explicit "not enough information" reply;
//   • if the user has no memories in scope, no model call is made at all.

const { SchemaType } = require('@google/generative-ai');
const { executeWithFallback, getApiKeys } = require('../utils/geminiHelper');
const { generateEmbedding, cosineSimilarity } = require('../utils/embeddings');
const { parseDateRange, todayInTimezone } = require('../utils/dayframeQuery');
const LifeChapter = require('../models/LifeChapter');
const memoryService = require('./memoryService');
const { recurringTopics } = require('./temporalMemoryService');
const config = require('../config');

const MODEL = process.env.GEMINI_MODEL || config.gemini.model || 'gemini-2.0-flash';
const MAX_STEPS = 4;
const MAX_REFS = 30;

const STOP = new Set('a an the and or of to in on at for from with about my me i was were is are be been did do does what which who when where how have has had this that these those it its any ever before write wrote written mention mentioned'.split(' '));
const termsOf = (q) => String(q || '').toLowerCase().replace(/[^a-z0-9\s'-]/g, ' ').split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t));

const FOCUS_RE = {
  goals: memoryService.GOAL_RE,
  achievements: memoryService.ACHIEVEMENT_RE,
  challenges: /\b(difficult|hard|struggl\w*|challeng\w*|stress\w*|worr\w*|problem\w*|tough|anxious|overwhelm\w*)\b/i,
  activities: /\b(went|did|played|studied|worked|practi[cs]ed|watched|read|cooked|walked|gym|class|meeting|project)\b/i,
  positive: /\b(happy|enjoy\w*|grateful|fun|loved|proud|excited|good day|great)\b/i,
};

// ─── Retrieval primitives (also used without the agent) ───────────────────────

async function searchMemories(userId, { query, from, to, sourceTypes, limit = 8, user }) {
  let pool = await memoryService.listMemories(userId, { from, to, withEmbedding: true, limit: 400 });
  if (sourceTypes?.length) pool = pool.filter((m) => sourceTypes.includes(m.sourceType));
  pool = pool.filter((m) => memoryService.aiAllowed(m, user));
  if (!pool.length) return [];
  const hydrated = await memoryService.hydrate(userId, pool);
  const byId = new Map(hydrated.map((h) => [h.id, h]));

  let qVec = null;
  if (query && getApiKeys().length) { try { qVec = await generateEmbedding(query); } catch { qVec = null; } }
  const terms = termsOf(query);

  const scored = pool.map((m) => {
    const h = byId.get(String(m._id));
    const text = `${h.title}\n${h.text || ''}\n${(m.topics || []).join(' ')}`.toLowerCase();
    const kw = terms.length ? terms.filter((t) => text.includes(t)).length / terms.length : 0;
    const sem = qVec && Array.isArray(m.embedding) && m.embedding.length === qVec.length ? Math.max(0, cosineSimilarity(qVec, m.embedding)) : null;
    const score = sem != null ? sem * 0.65 + kw * 0.35 : kw;
    return { h, score, sem, kw };
  });
  const keep = scored.filter((s) => (s.sem != null ? s.sem >= 0.55 || s.kw > 0 : s.kw > 0) || !terms.length && !qVec);
  return keep.sort((a, b) => b.score - a.score).slice(0, Math.min(limit, 15)).map((s) => s.h);
}

async function memoriesInPeriod(userId, { from, to, focus, limit = 25, user }) {
  let pool = await memoryService.listMemories(userId, { from, to, limit: 500 });
  pool = pool.filter((m) => memoryService.aiAllowed(m, user));
  let hydrated = await memoryService.hydrate(userId, pool);
  if (focus && FOCUS_RE[focus]) {
    hydrated = hydrated.filter((h) => FOCUS_RE[focus].test(h.text || '') || (focus === 'goals' && h.signals?.hasGoals) || (focus === 'achievements' && h.signals?.hasAchievement) || (focus === 'activities' && h.signals?.activities?.length));
  }
  hydrated.sort((a, b) => a.date.localeCompare(b.date));
  if (hydrated.length <= limit) return hydrated;
  // evenly sample across the period so long ranges stay representative
  const step = hydrated.length / limit;
  return Array.from({ length: limit }, (_, i) => hydrated[Math.floor(i * step)]);
}

// ─── Agent ────────────────────────────────────────────────────────────────────

const isoArg = { type: SchemaType.STRING, description: 'Calendar date YYYY-MM-DD' };
const TOOL_DECLARATIONS = [
  {
    name: 'search_memories',
    description: "Semantic + keyword search over the user's journal memories. Use for topics, people, events, feelings, 'have I written about X'.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        query: { type: SchemaType.STRING, description: 'What to look for, in plain words' },
        from: isoArg, to: isoArg,
        limit: { type: SchemaType.INTEGER, description: 'Max results (≤15)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_memories_in_period',
    description: 'All memories between two dates in chronological order (sampled if many). Use for "what did I write in November", "last month", "this year". Optional focus narrows to entries mentioning goals, achievements, challenges, activities or positive moments.',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        from: isoArg, to: isoArg,
        focus: { type: SchemaType.STRING, format: 'enum', enum: ['goals', 'achievements', 'challenges', 'activities', 'positive'] },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'open_memory',
    description: 'Read the full text of one memory previously returned (by its ref, e.g. "M3").',
    parameters: { type: SchemaType.OBJECT, properties: { ref: { type: SchemaType.STRING } }, required: ['ref'] },
  },
  {
    name: 'list_recurring_topics',
    description: 'Topics that appear on several different days, optionally within a date range.',
    parameters: { type: SchemaType.OBJECT, properties: { from: isoArg, to: isoArg } },
  },
  {
    name: 'list_chapters',
    description: "The user's Life Chapters (named groups of memories) with their sizes.",
    parameters: { type: SchemaType.OBJECT, properties: {} },
  },
];

function systemPrompt({ today, timezone, hint }) {
  return `You are "Talk to Your Past" inside MindMirror, a private journaling app. You answer questions about the user's OWN past journal entries.
Today is ${today} (${timezone}).${hint ? ` The question appears to refer to ${hint.label}: ${hint.from} to ${hint.to}.` : ''}

How to work:
- ALWAYS call tools to find entries before answering. Prefer get_memories_in_period for date questions and search_memories for topics. You may call several tools.
- Each memory you receive has a ref like M3. Cite every claim with refs in square brackets, e.g. "You started running in March [M3][M7]."
- Use ONLY what the returned entries say. Never invent events, dates, goals, feelings or achievements. Do not guess what happened between entries.
- If the entries do not answer the question, say so plainly and set insufficient=true.
- Be warm, concise (≤ 170 words), speak to the user as "you". Never diagnose or use clinical labels.

Final reply format — ONLY this JSON, no markdown:
{"answer":"... with [M1] citations ...","insufficient":false}`;
}

function compact(h, ref) {
  return { ref, date: h.date, source: h.sourceLabel, title: h.title, excerpt: memoryService.excerpt(h.text, 420), topics: h.topics.slice(0, 6) };
}

/**
 * @returns {Promise<{answer, insufficient, citations, sources, retrieved, steps, mode}>}
 */
async function askPast(userId, { question, timezone = 'UTC', history = [], user, now = new Date() }) {
  const today = todayInTimezone(timezone, now);
  const hint = parseDateRange(question, { timezone, now });
  const refs = new Map();           // ref → hydrated memory
  const refByMemory = new Map();
  const steps = [];

  const register = (h) => {
    if (refByMemory.has(h.id)) return refByMemory.get(h.id);
    if (refs.size >= MAX_REFS) return null;
    const ref = `M${refs.size + 1}`;
    refs.set(ref, h);
    refByMemory.set(h.id, ref);
    return ref;
  };

  const total = await memoryService.listMemories(userId, { limit: 1 });
  if (!total.length) {
    return { answer: "You haven't saved any journal entries yet, so there's nothing in your past to look back on.", insufficient: true, citations: [], sources: [], retrieved: [], steps, mode: 'empty' };
  }

  const tools = {
    search_memories: async (a) => {
      const res = await searchMemories(userId, { query: a.query || question, from: a.from, to: a.to, limit: a.limit || 8, user });
      return { results: res.map((h) => { const r = register(h); return r ? compact(h, r) : null; }).filter(Boolean) };
    },
    get_memories_in_period: async (a) => {
      const res = await memoriesInPeriod(userId, { from: a.from, to: a.to, focus: a.focus, user });
      return { from: a.from, to: a.to, count: res.length, results: res.map((h) => { const r = register(h); return r ? compact(h, r) : null; }).filter(Boolean) };
    },
    open_memory: async (a) => {
      const h = refs.get(String(a.ref || '').toUpperCase());
      if (!h) return { error: `Unknown ref ${a.ref}. Only refs returned by other tools can be opened.` };
      return { ref: a.ref, date: h.date, source: h.sourceLabel, text: String(h.text || '').slice(0, 3500) };
    },
    list_recurring_topics: async (a) => {
      const pool = await memoryService.listMemories(userId, { from: a.from, to: a.to, limit: 1000 });
      return { topics: recurringTopics(pool, { minDays: 2, limit: 15 }).map((t) => ({ topic: t.topic, days: t.days, first: t.first, last: t.last })) };
    },
    list_chapters: async () => {
      const chapters = await LifeChapter.find({ user: userId }).sort({ updatedAt: -1 }).limit(30);
      return { chapters: chapters.map((c) => ({ title: c.title, memories: c.memories.length })) };
    },
  };

  // ── No AI available → deterministic retrieval only (never a made-up answer) ──
  if (!getApiKeys().length) return deterministicFallback();

  let finalText = '';
  try {
    finalText = await executeWithFallback(async (genAI) => {
      refs.clear(); refByMemory.clear(); steps.length = 0; // a key rotation restarts the loop cleanly
      const model = genAI.getGenerativeModel({
        model: MODEL,
        systemInstruction: systemPrompt({ today, timezone, hint }),
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
        generationConfig: { temperature: 0.2 },
      });
      let past = history.slice(-6).map((h) => ({ role: h.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(h.text || '').slice(0, 1500) }] }));
      while (past.length && past[0].role !== 'user') past = past.slice(1); // Gemini history must start with a user turn
      const chat = model.startChat({ history: past });
      let result = await chat.sendMessage(question);
      for (let step = 0; step < MAX_STEPS; step++) {
        const calls = result.response.functionCalls?.() || [];
        if (!calls.length) break;
        const responses = [];
        for (const call of calls.slice(0, 3)) {
          const fn = tools[call.name];
          let output;
          try { output = fn ? await fn(call.args || {}) : { error: 'Unknown tool' }; } catch (e) { output = { error: e.message }; }
          steps.push({ tool: call.name, args: call.args || {}, resultCount: Array.isArray(output.results) ? output.results.length : Array.isArray(output.topics) ? output.topics.length : Array.isArray(output.chapters) ? output.chapters.length : output.text ? 1 : 0 });
          responses.push({ functionResponse: { name: call.name, response: output } });
        }
        result = await chat.sendMessage(responses);
      }
      if ((result.response.functionCalls?.() || []).length) {
        result = await chat.sendMessage('Stop calling tools now and give your final JSON answer using only the entries you have.');
      }
      return result.response.text();
    });
  } catch {
    return deterministicFallback('The AI could not answer right now.');
  }

  return finalize(finalText);

  // ── helpers (closures over refs/steps) ──
  function finalize(raw) {
    let parsed;
    try { parsed = JSON.parse(String(raw).replace(/```json|```/g, '').trim()); } catch {
      const s = String(raw); const i = s.indexOf('{'); const j = s.lastIndexOf('}');
      try { parsed = i >= 0 && j > i ? JSON.parse(s.slice(i, j + 1)) : { answer: s }; } catch { parsed = { answer: s }; }
    }
    let answer = String(parsed.answer || '').trim();
    const cited = [...new Set((answer.match(/\[M\d+\]/g) || []).map((c) => c.slice(1, -1)))];
    const valid = cited.filter((r) => refs.has(r));
    // strip citations to refs the tools never returned
    answer = answer.replace(/\[M\d+\]/g, (c) => (refs.has(c.slice(1, -1)) ? c : ''));
    let insufficient = Boolean(parsed.insufficient);
    if (!valid.length && !insufficient) {
      insufficient = true;
      answer = refs.size
        ? "I found some entries that might be related, but they don't clearly answer this question. You can look through them below."
        : "I couldn't find anything in your journal entries that answers this. You may not have written about it yet.";
    }
    const sources = valid.map((r) => ({ ref: r, ...refs.get(r), text: undefined, excerpt: memoryService.excerpt(refs.get(r).text, 320) }));
    const retrieved = [...refs.entries()].filter(([r]) => !valid.includes(r)).slice(0, 8)
      .map(([r, h]) => ({ ref: r, ...h, text: undefined, excerpt: memoryService.excerpt(h.text, 200) }));
    return { answer, insufficient, citations: valid, sources, retrieved, steps, mode: 'agent' };
  }

  async function deterministicFallback(reason) {
    const res = hint
      ? await memoriesInPeriod(userId, { from: hint.from, to: hint.to, user, limit: 12 })
      : await searchMemories(userId, { query: question, user, limit: 8 });
    res.forEach(register);
    steps.push({ tool: hint ? 'get_memories_in_period' : 'search_memories', args: hint ? { from: hint.from, to: hint.to } : { query: question }, resultCount: res.length });
    return {
      answer: res.length
        ? `${reason ? `${reason} ` : 'AI answers are unavailable right now. '}Here are the entries that match your question — open any of them to read it in full.`
        : "I couldn't find entries that match this question.",
      insufficient: true,
      citations: [],
      sources: [],
      retrieved: [...refs.entries()].map(([r, h]) => ({ ref: r, ...h, text: undefined, excerpt: memoryService.excerpt(h.text, 260) })),
      steps,
      mode: 'retrieval-only',
    };
  }
}

module.exports = { askPast, searchMemories, memoriesInPeriod, TOOL_DECLARATIONS, MAX_STEPS };
