// tests/unit/memory/memory.test.js
// Memory Intelligence: unified index, temporal engine, Talk-to-Your-Past agent, connections,
// Reflection Studio, Life Chapters, Memory Graph, Life in Numbers — through the real /api/memory router.

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-ci';

jest.mock('../../../utils/geminiHelper', () => ({ getApiKeys: jest.fn(() => ['k']), executeWithFallback: jest.fn() }));
jest.mock('../../../utils/embeddings', () => {
  const actual = jest.requireActual('../../../utils/embeddings');
  const vec = (t) => {
    const s = String(t).toLowerCase();
    if (/program|dsa|coding|leetcode|algorithm/.test(s)) return [1, 0.08, 0.02];
    if (/cook|recipe|biryani|baking/.test(s)) return [0.03, 1, 0.05];
    if (/dance|practice|recital/.test(s)) return [0.02, 0.06, 1];
    return [0.4, 0.4, 0.4];
  };
  return { ...actual, generateEmbedding: jest.fn(async (t) => vec(t)), _vec: vec };
});

const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../../config');
const { installFake } = require('../dayframe/fakeStore');
const { executeWithFallback, getApiKeys } = require('../../../utils/geminiHelper');
const embeddings = require('../../../utils/embeddings');
const memoryService = require('../../../services/memoryService');
const { errorHandler } = require('../../../middleware/errorHandler');

const models = ['MemoryIndex', 'LifeChapter', 'MemoryReflection', 'JournalEntry', 'DayFrameEntry', 'VideoReflection', 'StudioEntry', 'User']
  .map((m) => require(`../../../models/${m}`));
const [MemoryIndex, LifeChapter, MemoryReflection, JournalEntry, DayFrameEntry, VideoReflection, StudioEntry, User] = models;

let stores; let app; let alice; let bob;
const auth = (u) => `Bearer ${jwt.sign({ userId: String(u._id) }, config.jwt.secret)}`;
const d = (iso) => new Date(`${iso}T12:00:00Z`);

async function journal(user, iso, text, extra = {}) {
  return new JournalEntry({ user: user._id, text, date: d(iso), themes: extra.themes || [], mood: extra.mood, embedding: embeddings._vec(text), ...extra }).save();
}

/** Scripted Gemini: each call to generateContent / chat.sendMessage pops the next response. */
function scriptGemini(responses) {
  const queue = [...responses];
  const next = () => {
    const r = queue.shift();
    if (r === undefined) throw new Error('No scripted Gemini response left');
    if (r.calls) return { response: { functionCalls: () => r.calls, text: () => '' } };
    return { response: { functionCalls: () => undefined, text: () => (typeof r === 'string' ? r : JSON.stringify(r)) } };
  };
  executeWithFallback.mockImplementation(async (fn) => fn({
    getGenerativeModel: () => ({
      generateContent: async () => next(),
      startChat: () => ({ sendMessage: async () => next() }),
    }),
  }));
  return queue;
}

beforeAll(() => {
  app = express();
  app.use(express.json());
  app.use('/api/memory', require('../../../routes/memoryRoutes'));
  app.use(errorHandler);
});

beforeEach(async () => {
  jest.clearAllMocks();
  getApiKeys.mockReturnValue(['k']);
  memoryService._resetSyncState();
  require('../../../utils/cache').cache.store.clear();
  stores = models.map(installFake);
  alice = await new User({ name: 'Alice', email: 'a@x.com' }).save();
  bob = await new User({ name: 'Bob', email: 'b@x.com' }).save();

  // The spec's example, mixed with unrelated memories
  await journal(alice, '2026-01-10', 'I want to learn programming this year. My goal is to get comfortable with coding.', { themes: ['academic', 'career_anxiety'], mood: 6 });
  await journal(alice, '2026-02-12', 'Struggling with DSA. Linked lists and recursion are hard; coding practice feels slow.', { themes: ['academic', 'overwhelm'], mood: 4 });
  await journal(alice, '2026-03-20', 'Completed 100 coding problems on leetcode today! Algorithms finally make sense.', { themes: ['academic'], mood: 9 });
  await journal(alice, '2026-02-01', 'Tried a new biryani recipe with mom. Cooking together was lovely.', { themes: ['relationship'], mood: 8 });
  await journal(alice, '2026-03-02', 'Baking bread failed but the cooking class was fun.', { themes: ['relationship'], mood: 7 });
  await new VideoReflection({ user: alice._id, title: 'Dance recital nerves', videoUrl: '/uploads/v.webm', transcript: 'Dance practice before the recital', themes: ['performance'], createdAt: d('2026-03-05') }).save();
  await new StudioEntry({ userId: alice._id, id: 's1', title: 'Dance practice', content: '<p>Long dance practice today, felt proud.</p>', mood: 'happy', createdAt: '2026-03-06T10:00:00.000Z', updatedAt: '2026-03-06T10:00:00.000Z' }).save();
  await new StudioEntry({ userId: alice._id, id: 'demo', title: 'Demo', content: '<p>demo</p>', isDemo: true, createdAt: '2026-03-06T10:00:00.000Z', updatedAt: '2026-03-06T10:00:00.000Z' }).save();
  await journal(bob, '2026-03-21', "Bob's private coding diary", { themes: ['academic'] });
});

afterEach(() => stores.forEach((s) => s.restore()));

const idOf = async (user, textStart) => {
  const j = [...stores[3].values()].find((x) => String(x.user) === String(user._id) && x.text.startsWith(textStart));
  return String(j._id);
};

describe('Unified memory index', () => {
  test('indexes every source once, excludes demo pages and unverified DayFrame drafts', async () => {
    const df = await new DayFrameEntry({ user: alice._id, inputMethod: 'paper', journalDate: d('2026-03-10'), userVerified: false }).save();
    await journal(alice, '2026-03-10', 'draft mirror', { source: 'dayframe', dayFrameEntry: df._id });
    const stats = await memoryService.syncUserMemories(alice._id, { force: true });
    expect(stats.created).toBe(7); // 5 journals + 1 video + 1 studio (demo + unverified draft excluded)
    const types = [...stores[0].values()].map((m) => m.sourceType).sort();
    expect(types).toEqual(['journal', 'journal', 'journal', 'journal', 'journal', 'studio', 'video']);
  });

  test('re-sync is idempotent: unchanged records are not re-processed or re-embedded', async () => {
    await memoryService.syncUserMemories(alice._id, { force: true });
    const embedCalls = embeddings.generateEmbedding.mock.calls.length;
    const stats = await memoryService.syncUserMemories(alice._id, { force: true });
    expect(stats).toMatchObject({ created: 0, updated: 0, unchanged: 7 });
    expect(embeddings.generateEmbedding.mock.calls.length).toBe(embedCalls);
    expect(stores[0].size).toBe(7);
  });

  test('reuses existing journal embeddings and only embeds sources without one', async () => {
    await memoryService.syncUserMemories(alice._id, { force: true });
    // Journal entries already carry vectors and are reused; only the Studio page and the
    // (vector-less) video are embedded.
    const embedded = embeddings.generateEmbedding.mock.calls.map(([t]) => t);
    expect(embedded).toHaveLength(2);
    expect(embedded.some((t) => /Dance practice/.test(t))).toBe(true);
    expect(embedded.some((t) => /coding|biryani/.test(t))).toBe(false);
  });

  test('edits update the index; deleted originals are removed from it', async () => {
    await memoryService.syncUserMemories(alice._id, { force: true });
    const j = [...stores[3].values()].find((x) => x.text.startsWith('Tried a new biryani'));
    j.text = 'Tried a new biryani recipe — it burnt.'; await j.save();
    let stats = await memoryService.syncUserMemories(alice._id, { force: true });
    expect(stats.updated).toBe(1);
    await JournalEntry.deleteOne({ _id: j._id });
    stats = await memoryService.syncUserMemories(alice._id, { force: true });
    expect(stats.removed).toBe(1);
  });

  test('verified DayFrame entries are indexed as "dayframe" and open the original page', async () => {
    const df = await new DayFrameEntry({ user: alice._id, inputMethod: 'tablet', journalDate: d('2026-03-11'), userVerified: true,
      structuredContent: { highlights: 'Mock interview', activities: ['Mock Interview', 'gym'], tomorrowGoals: 'Revise graphs', dayRating: 4 } }).save();
    const mirror = await journal(alice, '2026-03-11', "Today's Highlights:\nMock interview", { source: 'dayframe', dayFrameEntry: df._id });
    await memoryService.syncUserMemories(alice._id, { force: true });
    const res = await request(app).get(`/api/memory/items/dayframe/${mirror._id}`).set('Authorization', auth(alice));
    expect(res.status).toBe(200);
    expect(res.body.memory).toMatchObject({ sourceType: 'dayframe', verification: 'user-verified', openUrl: `/write/daily?entry=${df._id}` });
    expect(res.body.memory.signals).toMatchObject({ hasGoals: true, activities: ['mock interview', 'gym'], selfMood: { scale: 'rating5', value: 4 } });
  });
});

describe('No-AI listing (Past Entries, ?noAi=1)', () => {
  test('lists every source without generating any embedding', async () => {
    const res = await request(app).get('/api/memory/items?noAi=1&limit=50').set('Authorization', auth(alice));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(7);
    expect(embeddings.generateEmbedding).not.toHaveBeenCalled();
    expect(executeWithFallback).not.toHaveBeenCalled();
    // Rows that need a vector are left for the next normal sync.
    const missing = [...stores[0].values()].filter((m) => m.embeddingStatus === 'missing').map((m) => m.sourceType).sort();
    expect(missing).toEqual(['studio', 'video']);
  });

  test('a new entry appears straight away, still with no AI call', async () => {
    await request(app).get('/api/memory/items?noAi=1').set('Authorization', auth(alice));
    await journal(alice, '2026-03-25', 'A brand new entry written just now.');
    const res = await request(app).get('/api/memory/items?noAi=1&limit=50').set('Authorization', auth(alice));
    expect(res.body.items[0].title).toMatch(/brand new entry/);
    expect(embeddings.generateEmbedding).not.toHaveBeenCalled();
  });

  test('a normal sync afterwards fills in the missing embeddings', async () => {
    await request(app).get('/api/memory/items?noAi=1').set('Authorization', auth(alice));
    const stats = await memoryService.syncUserMemories(alice._id);
    expect(stats.embedded).toBe(2); // studio + video
    expect([...stores[0].values()].every((m) => m.embeddingStatus === 'ready')).toBe(true);
  });

  test('no Memory read embeds, with or without noAi; Update memories (POST /sync) does', async () => {
    const reads = ['/api/memory/items', '/api/memory/threads', '/api/memory/graph', '/api/memory/numbers', '/api/memory/reflections?period=month&date=2026-03-15', '/api/memory/chapters'];
    for (const url of reads) expect((await request(app).get(url).set('Authorization', auth(alice))).status).toBe(200);
    expect(embeddings.generateEmbedding).not.toHaveBeenCalled();
    const res = await request(app).post('/api/memory/sync').set('Authorization', auth(alice));
    expect(res.body.stats.embedded).toBe(2);
  });

  test("filters by source and date, and never returns another user's entries", async () => {
    const all = await request(app).get('/api/memory/items?noAi=1&limit=50').set('Authorization', auth(alice));
    expect(JSON.stringify(all.body)).not.toMatch(/Bob/);
    const bobs = await request(app).get('/api/memory/items?noAi=1').set('Authorization', auth(bob));
    expect(bobs.body.total).toBe(1);
    const studio = await request(app).get('/api/memory/items?noAi=1&sourceType=studio').set('Authorization', auth(alice));
    expect(studio.body.items.map((i) => i.sourceType)).toEqual(['studio']);
    expect(studio.body.items[0].signals.selfMood).toEqual({ scale: 'label', value: 'happy' });
    const feb = await request(app).get('/api/memory/items?noAi=1&from=2026-02-01&to=2026-02-28').set('Authorization', auth(alice));
    expect(feb.body.items.map((i) => i.date).sort()).toEqual(['2026-02-01', '2026-02-12']);
  });

  describe('mood filter (only moods the user recorded)', () => {
    const dayframe = async (user, iso, rating, text) => {
      const df = await new DayFrameEntry({ user: user._id, inputMethod: 'tablet', journalDate: d(iso), userVerified: true,
        structuredContent: { highlights: text, dayRating: rating } }).save();
      await journal(user, iso, `Today's Highlights:\n${text}`, { source: 'dayframe', dayFrameEntry: df._id });
    };
    const list = (user, q) => request(app).get(`/api/memory/items?noAi=1&limit=50&${q}`).set('Authorization', auth(user));

    test('rating returns only DayFrame entries with that day rating', async () => {
      await dayframe(alice, '2026-03-11', 4, 'Mock interview');
      await dayframe(alice, '2026-03-12', 2, 'Rough day');
      const res = await list(alice, 'rating=4');
      expect(res.status).toBe(200);
      expect(res.body.items.map((i) => [i.sourceType, i.signals.selfMood])).toEqual([['dayframe', { scale: 'rating5', value: 4 }]]);
    });

    test('mood returns only Journal Studio entries with that mood word', async () => {
      const res = await list(alice, 'mood=happy');
      expect(res.body.items.map((i) => i.title)).toEqual(['Dance practice']);
      expect((await list(alice, 'mood=sad')).body.total).toBe(0);
    });

    test('journal default moods are never matched, and other users stay invisible', async () => {
      await dayframe(bob, '2026-03-11', 4, "Bob's day");
      const res = await list(alice, 'rating=4');
      expect(res.body.total).toBe(0); // Alice's journals carry slider moods (6, 4, 9…), not day ratings
      expect(JSON.stringify(res.body)).not.toMatch(/Bob/);
      expect((await list(bob, 'rating=4')).body.total).toBe(1);
    });

    test('works together with the date and source filters', async () => {
      await dayframe(alice, '2026-03-11', 4, 'Mock interview');
      expect((await list(alice, 'rating=4&from=2026-03-01&to=2026-03-31')).body.total).toBe(1);
      expect((await list(alice, 'rating=4&from=2026-04-01')).body.total).toBe(0);
      expect((await list(alice, 'rating=4&sourceType=video')).body.total).toBe(0);
    });

    test('rejects both filters at once and unknown values', async () => {
      expect((await list(alice, 'rating=4&mood=happy')).status).toBe(400);
      expect((await list(alice, 'rating=6')).status).toBe(400);
      expect((await list(alice, 'rating=0')).status).toBe(400);
      expect((await list(alice, 'mood=ecstatic')).status).toBe(400);
    });
  });

  test('rejects an invalid noAi value', async () => {
    const res = await request(app).get('/api/memory/items?noAi=maybe').set('Authorization', auth(alice));
    expect(res.status).toBe(400);
  });
});

describe('Temporal Memory Engine', () => {
  test('connects the Jan → Feb → Mar programming journey, not unrelated entries', async () => {
    const march = await idOf(alice, 'Completed 100');
    const res = await request(app).get(`/api/memory/items/journal/${march}/connections`).set('Authorization', auth(alice));
    expect(res.status).toBe(200);
    const titles = res.body.connections.map((c) => c.memory.title);
    expect(titles).toEqual(expect.arrayContaining([expect.stringMatching(/learn programming/), expect.stringMatching(/Struggling with DSA/)]));
    expect(titles.join(' ')).not.toMatch(/biryani|Baking|Dance/);
    const jan = res.body.connections.find((c) => /learn programming/.test(c.memory.title));
    expect(jan).toMatchObject({ direction: 'earlier', kind: 'goal-progress', relation: '2 months earlier' });
    expect(jan.reasons.join(' ')).toMatch(/goal/);
    expect(res.body.recurringThemes.map((t) => t.topic)).toContain('academic');
  });

  test('Gemini can veto a weak link and adds grounded explanations', async () => {
    const march = await idOf(alice, 'Completed 100');
    scriptGemini([{ links: [{ n: 1, related: true, type: 'goal-progress', explanation: 'You set out to learn programming; here you report finishing 100 problems.' }, { n: 2, related: false }] }]);
    const res = await request(app).get(`/api/memory/items/journal/${march}/connections?explain=1`).set('Authorization', auth(alice));
    expect(res.body.aiChecked).toBe(true);
    expect(res.body.connections).toHaveLength(1);
    expect(res.body.connections[0].explanation).toMatch(/100 problems/);
  });

  test('threads group a recurring subject chronologically', async () => {
    scriptGemini([{ groups: [{ n: 1, label: 'Learning To Code', summary: 'From wanting to learn to finishing 100 problems.' }] }]);
    const res = await request(app).get('/api/memory/threads').set('Authorization', auth(alice));
    expect(res.status).toBe(200);
    const t = res.body.threads[0];
    expect(t.label).toBe('Learning To Code');
    expect(t.memories.map((m) => m.date)).toEqual(['2026-01-10', '2026-02-12', '2026-03-20']);
    expect(res.body.threads.some((th) => th.memories.some((m) => /biryani/.test(m.title)))).toBe(false); // only 2 cooking entries → no thread
  });

  test("other users' memories are never connected or readable", async () => {
    const bobEntry = await idOf(bob, "Bob's");
    expect((await request(app).get(`/api/memory/items/journal/${bobEntry}`).set('Authorization', auth(alice))).status).toBe(404);
    expect((await request(app).get(`/api/memory/items/journal/${bobEntry}/connections`).set('Authorization', auth(alice))).status).toBe(404);
    const march = await idOf(alice, 'Completed 100');
    const res = await request(app).get(`/api/memory/items/journal/${march}/connections`).set('Authorization', auth(alice));
    expect(JSON.stringify(res.body)).not.toMatch(/Bob/);
  });
});

describe('Talk to Your Past (agent)', () => {
  test('validates input', async () => {
    const res = await request(app).post('/api/memory/ask').set('Authorization', auth(alice)).send({ question: '' });
    expect(res.status).toBe(400);
    expect(res.body.details[0].field).toBe('question');
  });

  test('a user with no memories gets an honest answer and no model call', async () => {
    const carol = await new User({ name: 'C', email: 'c@x.com' }).save();
    const res = await request(app).post('/api/memory/ask').set('Authorization', auth(carol)).send({ question: 'What were my goals last month?' });
    expect(res.body).toMatchObject({ insufficient: true, mode: 'empty', sources: [] });
    expect(executeWithFallback).not.toHaveBeenCalled();
  });

  test('uses tools, cites only returned memories, strips invented citations', async () => {
    scriptGemini([
      { calls: [{ name: 'get_memories_in_period', args: { from: '2026-02-01', to: '2026-02-28' } }] },
      { calls: [{ name: 'search_memories', args: { query: 'coding' } }] },
      { answer: 'In February you struggled with DSA [M2] and cooked biryani [M1]. You also won a hackathon [M99].', insufficient: false },
    ]);
    const res = await request(app).post('/api/memory/ask').set('Authorization', auth(alice)).send({ question: 'What did I write about in February?', timezone: 'UTC' });
    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('agent');
    expect(res.body.steps.map((s) => s.tool)).toEqual(['get_memories_in_period', 'search_memories']);
    expect(res.body.answer).not.toMatch(/M99/);
    expect(res.body.citations.sort()).toEqual(['M1', 'M2']);
    expect(res.body.sources.map((s) => s.date).sort()).toEqual(['2026-02-01', '2026-02-12']);
    expect(res.body.sources[0]).toHaveProperty('openUrl');
    expect(JSON.stringify(res.body)).not.toMatch(/Bob/);
  });

  test('an uncited answer is replaced by an explicit "not enough information" reply', async () => {
    scriptGemini([
      { calls: [{ name: 'search_memories', args: { query: 'marathon' } }] },
      { answer: 'You ran a marathon in April.', insufficient: false },
    ]);
    const res = await request(app).post('/api/memory/ask').set('Authorization', auth(alice)).send({ question: 'Did I run a marathon?' });
    expect(res.body.insufficient).toBe(true);
    expect(res.body.answer).not.toMatch(/marathon in April/);
  });

  test('open_memory only opens refs the tools returned', async () => {
    scriptGemini([
      { calls: [{ name: 'open_memory', args: { ref: 'M5' } }] },
      { answer: 'Nothing found.', insufficient: true },
    ]);
    const res = await request(app).post('/api/memory/ask').set('Authorization', auth(alice)).send({ question: 'Open my memory' });
    expect(res.body.steps[0]).toMatchObject({ tool: 'open_memory', resultCount: 0 });
    expect(res.body.insufficient).toBe(true);
  });

  test('without AI it returns matching entries, never a generated answer', async () => {
    getApiKeys.mockReturnValue([]);
    const res = await request(app).post('/api/memory/ask').set('Authorization', auth(alice)).send({ question: 'coding practice' });
    expect(res.body.mode).toBe('retrieval-only');
    expect(res.body.insufficient).toBe(true);
    expect(res.body.retrieved.length).toBeGreaterThan(0);
    expect(executeWithFallback).not.toHaveBeenCalled();
  });
});

describe('Reflection Studio', () => {
  test('facts come from stored data; self-reported mood only', async () => {
    const res = await request(app).get('/api/memory/reflections?period=month&date=2026-03-15').set('Authorization', auth(alice));
    expect(res.status).toBe(200);
    expect(res.body.range).toEqual({ from: '2026-03-01', to: '2026-03-31' });
    expect(res.body.counts.memories).toBe(4); // 2 journals, video, studio
    expect(res.body.selfReported.moodSlider).toEqual({ count: 2, average: 8 });
    expect(res.body.selfReported.studioMoods).toEqual([{ label: 'happy', count: 1 }]);
    expect(res.body.narrativeStatus).toBe('none');
    expect(executeWithFallback).not.toHaveBeenCalled();
  });

  test('Insights read (?noAi=1): same facts, no embedding and no text generation', async () => {
    const res = await request(app).get('/api/memory/reflections?period=month&date=2026-03-15&noAi=1').set('Authorization', auth(alice));
    expect(res.status).toBe(200);
    expect(res.body.counts.memories).toBe(4);
    expect(res.body.narrativeStatus).toBe('none');
    expect(embeddings.generateEmbedding).not.toHaveBeenCalled();
    expect(executeWithFallback).not.toHaveBeenCalled();
  });

  test('a reflection read never calls AI, with or without noAi', async () => {
    await request(app).get('/api/memory/reflections?period=month&date=2026-03-15').set('Authorization', auth(alice));
    expect(embeddings.generateEmbedding).not.toHaveBeenCalled();
    expect(executeWithFallback).not.toHaveBeenCalled();
  });

  test("Insights read never shows another user's entries", async () => {
    const res = await request(app).get('/api/memory/reflections?period=month&date=2026-03-15&noAi=1').set('Authorization', auth(bob));
    expect(res.body.counts.memories).toBe(1);
    expect(JSON.stringify(res.body)).not.toMatch(/leetcode|biryani|Dance/i);
  });

  test('generated items must cite entries; uncited ones are dropped; result cached', async () => {
    scriptGemini([{
      highlights: [{ text: 'You completed 100 coding problems.', refs: [4] }, { text: 'You climbed Everest.', refs: [] }],
      recurringTopics: [{ text: 'Coding', refs: [99] }],
      activities: [], achievements: [{ text: 'Finished 100 problems', refs: [4] }], personalReflections: [],
      emotionalPatternChanges: '', overview: 'A month of practice.',
    }]);
    const res = await request(app).post('/api/memory/reflections/generate').set('Authorization', auth(alice)).send({ period: 'month', date: '2026-03-15' });
    expect(res.body.narrativeStatus).toBe('current');
    expect(res.body.narrative.sections.highlights.items).toHaveLength(1);
    expect(res.body.narrative.sections.recurringTopics.items).toHaveLength(0);
    expect(res.body.narrative.droppedUncitedItems).toBe(2);
    expect(res.body.narrative.sections.highlights.items[0].sources[0].date).toBe('2026-03-20');

    const again = await request(app).post('/api/memory/reflections/generate').set('Authorization', auth(alice)).send({ period: 'month', date: '2026-03-15' });
    expect(again.body.narrativeStatus).toBe('current');
    expect(executeWithFallback).toHaveBeenCalledTimes(1); // no duplicate processing
  });

  test('editing an entry marks the cached reflection stale', async () => {
    scriptGemini([{ highlights: [], recurringTopics: [], activities: [], achievements: [], personalReflections: [], overview: '' }]);
    await request(app).post('/api/memory/reflections/generate').set('Authorization', auth(alice)).send({ period: 'month', date: '2026-03-15' });
    const j = [...stores[3].values()].find((x) => x.text.startsWith('Baking'));
    j.text = 'Baking bread worked this time!'; await j.save();
    memoryService._resetSyncState();
    const res = await request(app).get('/api/memory/reflections?period=month&date=2026-03-15').set('Authorization', auth(alice));
    expect(res.body.narrativeStatus).toBe('stale');
  });
});

describe('Life Chapters', () => {
  test('create, rename, add/remove, list chronologically, delete — owner only', async () => {
    await memoryService.syncUserMemories(alice._id, { force: true });
    await memoryService.syncUserMemories(bob._id, { force: true });
    const ids = { mar: await idOf(alice, 'Completed 100'), jan: await idOf(alice, 'I want to learn'), bob: await idOf(bob, "Bob's") };
    const created = await request(app).post('/api/memory/chapters').set('Authorization', auth(alice)).send({
      title: 'Learning and Growth',
      memories: [{ sourceType: 'journal', sourceId: ids.mar }, { sourceType: 'journal', sourceId: ids.jan }, { sourceType: 'journal', sourceId: ids.bob }],
    });
    expect(created.status).toBe(201);
    expect(created.body.chapter.memoryCount).toBe(2); // Bob's memory rejected
    const cid = created.body.chapter._id;

    const view = await request(app).get(`/api/memory/chapters/${cid}`).set('Authorization', auth(alice));
    expect(view.body.memories.map((m) => m.date)).toEqual(['2026-01-10', '2026-03-20']);

    expect((await request(app).put(`/api/memory/chapters/${cid}`).set('Authorization', auth(alice)).send({ title: 'College Journey' })).body.chapter.title).toBe('College Journey');
    expect((await request(app).post(`/api/memory/chapters/${cid}/memories`).set('Authorization', auth(alice)).send({ remove: [{ sourceType: 'journal', sourceId: ids.jan }] })).body.chapter.memoryCount).toBe(1);

    for (const call of [
      request(app).get(`/api/memory/chapters/${cid}`), request(app).put(`/api/memory/chapters/${cid}`).send({ title: 'x' }),
      request(app).delete(`/api/memory/chapters/${cid}`),
    ]) expect((await call.set('Authorization', auth(bob))).status).toBe(404);

    expect((await request(app).delete(`/api/memory/chapters/${cid}`).set('Authorization', auth(alice))).status).toBe(200);
    expect(stores[1].size).toBe(0);
    expect(stores[3].size).toBe(6); // journals untouched
  });

  test('suggests editable chapters from recurring subjects', async () => {
    scriptGemini([{ groups: [{ n: 1, label: 'Learning To Code', summary: 'Your path into programming.' }] }]);
    const res = await request(app).get('/api/memory/chapters/suggestions').set('Authorization', auth(alice));
    expect(res.status).toBe(200);
    const s = res.body.suggestions.find((x) => x.title === 'Learning To Code');
    expect(s.memories).toHaveLength(3);
    expect(stores[1].size).toBe(0); // nothing saved until accepted
  });

  test('rejects invalid input', async () => {
    const res = await request(app).post('/api/memory/chapters').set('Authorization', auth(alice)).send({ title: '', color: 'red' });
    expect(res.status).toBe(400);
  });
});

describe('Memory Graph & Life in Numbers', () => {
  test('graph: meaningful nodes only, no duplicate edges, filters work', async () => {
    const res = await request(app).get('/api/memory/graph').set('Authorization', auth(alice));
    expect(res.status).toBe(200);
    const topics = res.body.nodes.filter((n) => n.type === 'topic').map((n) => n.label);
    expect(topics).toEqual(expect.arrayContaining(['academic', 'relationship']));
    expect(topics).not.toContain('performance'); // single-use tag → no node
    expect(res.body.nodes.find((n) => n.type === 'memory' && /Completed 100/.test(n.label)).kind).toBe('milestone');
    const ids = res.body.edges.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(res.body.edges.filter((e) => e.kind === 'similar').every((e) => e.similarity >= 0.8)).toBe(true);

    const filtered = await request(app).get('/api/memory/graph?category=relationship').set('Authorization', auth(alice));
    expect(filtered.body.nodes.filter((n) => n.type === 'memory')).toHaveLength(2);
  });

  test('numbers are counted from records; AI scores excluded from mood', async () => {
    await JournalEntry.updateOne({ text: { $ne: '' }, user: alice._id }, { $set: { mood_score: 10 } });
    const res = await request(app).get('/api/memory/numbers?timezone=UTC').set('Authorization', auth(alice));
    expect(res.status).toBe(200);
    expect(res.body.totals).toMatchObject({ journalEntries: 5, videoReflections: 1, studioPages: 1, allMemories: 7 });
    expect(res.body.frequency.activeDays).toBe(7);
    expect(res.body.selfReportedMood.journalMoodSlider.find((b) => b.value === 9).count).toBe(1);
    expect(res.body.selfReportedMood.journalMoodSlider.find((b) => b.value === 10).count).toBe(0);
    expect(res.body.topTopics[0]).toEqual({ label: 'academic', count: 3 });
    expect(res.body.goals.entriesMentioningGoals).toBeGreaterThanOrEqual(1);
  });

  test('streaks', () => {
    const { streaks } = require('../../../services/memoryInsightsService')._internal;
    expect(streaks(new Set(['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-10', '2026-03-11']), '2026-03-12')).toEqual({ current: 2, longest: 3 });
  });
});
