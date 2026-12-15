// tests/unit/dayframe/routes.test.js
// End-to-end API tests for /api/dayframe using the real router, controller, models
// (with encryption getters/setters) and analysis service — only external services
// (GridFS, Gemini, DistilBERT) are replaced with fakes.

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-ci';

const mockPageStore = new Map();
jest.mock('../../../services/dayframeStorageService', () => {
  const actual = jest.requireActual('../../../services/dayframeStorageService');
  const mongoose = jest.requireActual('mongoose');
  return {
    ...actual,
    savePage: jest.fn(async (buffer, { userId }) => {
      const id = new mongoose.Types.ObjectId();
      mockPageStore.set(String(id), { buffer, userId: String(userId) });
      return id;
    }),
    readPage: jest.fn(async (fileId, userId) => {
      const p = mockPageStore.get(String(fileId));
      if (!p || p.userId !== String(userId)) throw Object.assign(new Error('Page not found'), { status: 404 });
      return p.buffer;
    }),
    deletePages: jest.fn(async (pages) => pages.forEach((p) => mockPageStore.delete(String(p.fileId)))),
  };
});
jest.mock('../../../services/dayframeExtractionService', () => ({ extractHandwriting: jest.fn() }));
jest.mock('../../../services/mlService', () => ({ classifyJournal: jest.fn() }));
jest.mock('../../../utils/aiAnalysis', () => ({ analyzeJournalEntry: jest.fn() }));
jest.mock('../../../utils/actionExtractor', () => ({ extractAndSaveActions: jest.fn() }));
jest.mock('../../../utils/embeddings', () => ({
  ...jest.requireActual('../../../utils/embeddings'),
  generateEmbedding: jest.fn(async (text) => (/difficult|exam|stress/i.test(text) ? [1, 0, 0] : [0, 1, 0])),
}));
jest.mock('../../../utils/geminiHelper', () => ({
  getApiKeys: jest.fn(() => ['test-key']),
  executeWithFallback: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../../config');
const { installFake } = require('./fakeStore');

const DayFrameEntry = require('../../../models/DayFrameEntry');
const JournalEntry = require('../../../models/JournalEntry');
const User = require('../../../models/User');
const ActionMemory = require('../../../models/ActionMemory');
const FutureSelfMessage = require('../../../models/FutureSelfMessage');

const { extractHandwriting } = require('../../../services/dayframeExtractionService');
const { classifyJournal } = require('../../../services/mlService');
const { analyzeJournalEntry } = require('../../../utils/aiAnalysis');
const { executeWithFallback, getApiKeys } = require('../../../utils/geminiHelper');
const { normalizeExtraction } = require('../../../utils/dayframeTemplate');
const { errorHandler } = require('../../../middleware/errorHandler');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const today = new Date().toISOString().slice(0, 10);

let stores;
let app;
let alice;
let bob;
const token = (u) => `Bearer ${jwt.sign({ userId: String(u._id) }, config.jwt.secret)}`;

function buildApp() {
  const a = express();
  a.use(express.json());
  a.use('/api/dayframe', require('../../../routes/dayframeRoutes'));
  a.use(errorHandler);
  return a;
}

function geminiDaily() {
  return JSON.stringify({
    dailySummary: 'You presented your project and found the exam stressful.',
    themes: ['study'], importantActivities: ['presentation'], positiveExperiences: ['coffee with Riya'],
    challenges: ['exam stress'], personalReflections: [], possibleRecurringConcerns: [], categories: ['study'],
    gentleReflection: 'You showed up for yourself today.',
  });
}

function extraction() {
  return {
    ...normalizeExtraction({
      date: { asWritten: '14/12/2026', iso: '2026-12-14' },
      sections: {
        highlights: { text: 'Presented my project', confidence: 'high' },
        activities: { items: ['study', 'presentation'], confidence: 'high' },
        emotionalCheckIn: { morning: 'nervous', overall: 'relieved', confidence: 'high' },
        positiveMoments: { text: 'Coffee with [unreadable]', confidence: 'medium' },
        challenges: { text: 'The exam felt difficult', confidence: 'high' },
      },
      fullTranscription: 'Presented my project ...',
      uncertain: [{ section: 'positiveMoments', text: '[unreadable]', reason: 'smudged name' }],
    }),
    model: 'gemini-test',
  };
}

async function upload(user, method = 'paper') {
  const res = await request(app)
    .post('/api/dayframe/upload')
    .set('Authorization', token(user))
    .field('inputMethod', method)
    .field('journalDate', today)
    .attach('pages', PNG, { filename: 'page1.png', contentType: 'image/png' });
  expect(res.status).toBe(201);
  return res.body.entry;
}

beforeAll(() => { app = buildApp(); });

beforeEach(async () => {
  jest.clearAllMocks();
  mockPageStore.clear();
  getApiKeys.mockReturnValue(['test-key']);
  stores = [DayFrameEntry, JournalEntry, User, ActionMemory, FutureSelfMessage].map(installFake);
  alice = await new User({ name: 'Alice', email: 'alice@example.com' }).save();
  bob = await new User({ name: 'Bob', email: 'bob@example.com' }).save();
  extractHandwriting.mockResolvedValue(extraction());
  classifyJournal.mockResolvedValue({ available: true, label: 'normal', confidence: 0.91, scores: { normal: 0.91 } });
  analyzeJournalEntry.mockResolvedValue({
    themes: ['academic'], triggers: ['academics'], sentiment: 'mixed', mood_score: 5, summary: 'A mixed day.',
    coping_suggestions: [], trend: 'stable', related_memories: [], risk_level: 'none', needs_support: false,
    emotions: [], stress_level: 6, anxiety_level: 4, burnout_signal: false, distortions: [], growth_suggestion: '', affirmation: '',
  });
  executeWithFallback.mockImplementation(async () => geminiDaily());
});

afterEach(() => stores.forEach((s) => s.restore()));

describe('auth & ownership', () => {
  test('every route requires a token', async () => {
    const res = await request(app).get('/api/dayframe/entries');
    expect(res.status).toBe(401);
  });

  test("a user can never read, change, stream or delete someone else's entry", async () => {
    const entry = await upload(alice);
    const asBob = (r) => r.set('Authorization', token(bob));
    expect((await asBob(request(app).get(`/api/dayframe/entries/${entry._id}`))).status).toBe(404);
    expect((await asBob(request(app).get(`/api/dayframe/entries/${entry._id}/pages/0`))).status).toBe(404);
    expect((await asBob(request(app).put(`/api/dayframe/entries/${entry._id}`).send({ verify: true }))).status).toBe(404);
    expect((await asBob(request(app).post('/api/dayframe/extract').send({ entryId: entry._id, acknowledgeAiProcessing: true }))).status).toBe(404);
    expect((await asBob(request(app).delete(`/api/dayframe/entries/${entry._id}`))).status).toBe(404);
    const list = await asBob(request(app).get('/api/dayframe/entries'));
    expect(list.body.entries).toHaveLength(0);
    expect(mockPageStore.size).toBe(1); // still there
  });

  test('invalid ids are 404, not 500', async () => {
    const res = await request(app).get('/api/dayframe/entries/not-an-id').set('Authorization', token(alice));
    expect(res.status).toBe(404);
  });
});

describe('upload', () => {
  test('stores pages privately and exposes only authenticated API paths', async () => {
    const entry = await upload(alice, 'tablet');
    expect(entry.status).toBe('uploaded');
    expect(entry.inputMethod).toBe('tablet');
    expect(entry.originalImageUrl).toBe(`/api/dayframe/entries/${entry._id}/pages/0`);
    expect(entry.pages[0]).not.toHaveProperty('fileId');
    expect(entry.userVerified).toBe(false);

    const img = await request(app).get(entry.originalImageUrl).set('Authorization', token(alice));
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['cache-control']).toMatch(/no-store/);
    expect(Buffer.from(img.body).equals(PNG)).toBe(true);
  });

  test('rejects disguised files and saves nothing', async () => {
    const res = await request(app).post('/api/dayframe/upload').set('Authorization', token(alice))
      .field('inputMethod', 'paper')
      .attach('pages', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(40)]), { filename: 'x.png', contentType: 'image/png' });
    expect(res.status).toBe(400);
    expect(mockPageStore.size).toBe(0);
    expect(stores[0].size).toBe(0);
  });

  test('rejects disallowed types at the multer layer', async () => {
    const res = await request(app).post('/api/dayframe/upload').set('Authorization', token(alice))
      .field('inputMethod', 'paper')
      .attach('pages', Buffer.from('GIF89a........'), { filename: 'x.gif', contentType: 'image/gif' });
    expect(res.status).toBe(400);
  });

  test('requires a valid input method', async () => {
    const res = await request(app).post('/api/dayframe/upload').set('Authorization', token(alice))
      .attach('pages', PNG, { filename: 'p.png', contentType: 'image/png' });
    expect(res.status).toBe(400);
    expect(mockPageStore.size).toBe(0);
  });

  test('accepts multiple pages in order', async () => {
    const res = await request(app).post('/api/dayframe/upload').set('Authorization', token(alice))
      .field('inputMethod', 'paper')
      .attach('pages', PNG, { filename: 'p1.png', contentType: 'image/png' })
      .attach('pages', PNG, { filename: 'p2.png', contentType: 'image/png' });
    expect(res.status).toBe(201);
    expect(res.body.entry.pages.map((p) => p.index)).toEqual([0, 1]);
  });
});

describe('extraction', () => {
  test('requires explicit AI-processing consent', async () => {
    const entry = await upload(alice);
    const res = await request(app).post('/api/dayframe/extract').set('Authorization', token(alice)).send({ entryId: entry._id });
    expect(res.status).toBe(428);
    expect(res.body.code).toBe('AI_CONSENT_REQUIRED');
    expect(extractHandwriting).not.toHaveBeenCalled();
  });

  test('extracts, flags uncertainty, detects date — and runs NO analysis before verification', async () => {
    const entry = await upload(alice);
    const res = await request(app).post('/api/dayframe/extract').set('Authorization', token(alice))
      .send({ entryId: entry._id, acknowledgeAiProcessing: true });
    expect(res.status).toBe(200);
    const e = res.body.entry;
    expect(e.status).toBe('extracted');
    expect(e.journalDate).toBe('2026-12-14');
    expect(e.journalDateSource).toBe('detected');
    expect(e.structuredContent.challenges).toBe('The exam felt difficult');
    expect(e.uncertainCount).toBe(1);
    expect(e.uncertainSegments).toHaveLength(1);
    expect(e.extractionConfidence.sections.positiveMoments).toBe('medium');
    expect(e.userVerified).toBe(false);

    expect(classifyJournal).not.toHaveBeenCalled();
    expect(analyzeJournalEntry).not.toHaveBeenCalled();
    expect(stores[1].size).toBe(0); // no JournalEntry yet

    const saved = await User.findById(alice._id);
    expect(saved.aiConsent.dayFrameExtraction).toBe(true);
  });

  test('a user-chosen date is not overridden by the detected one', async () => {
    const res0 = await request(app).post('/api/dayframe/upload').set('Authorization', token(alice))
      .field('inputMethod', 'paper').field('journalDate', '2026-12-10').field('journalDateSource', 'user')
      .attach('pages', PNG, { filename: 'p.png', contentType: 'image/png' });
    const res = await request(app).post('/api/dayframe/extract').set('Authorization', token(alice))
      .send({ entryId: res0.body.entry._id, acknowledgeAiProcessing: true });
    expect(res.body.entry.journalDate).toBe('2026-12-10');
  });

  test('failure is graceful and the user can transcribe manually', async () => {
    extractHandwriting.mockRejectedValueOnce(new Error('Gemini 503'));
    const entry = await upload(alice);
    const res = await request(app).post('/api/dayframe/extract').set('Authorization', token(alice))
      .send({ entryId: entry._id, acknowledgeAiProcessing: true });
    expect(res.status).toBe(502);
    expect(res.body.entry.status).toBe('extraction_failed');

    const manual = await request(app).put(`/api/dayframe/entries/${entry._id}`).set('Authorization', token(alice))
      .send({ structuredContent: { highlights: 'Typed myself' }, verify: true });
    expect(manual.status).toBe(200);
    expect(manual.body.entry.userVerified).toBe(true);
    expect(manual.body.entry.extractionMethod).toBe('manual');
  });
});

describe('verification & integration', () => {
  async function extracted() {
    const entry = await upload(alice);
    await request(app).post('/api/dayframe/extract').set('Authorization', token(alice)).send({ entryId: entry._id, acknowledgeAiProcessing: true });
    return entry;
  }

  test('cannot verify an empty entry', async () => {
    const entry = await upload(alice);
    const res = await request(app).put(`/api/dayframe/entries/${entry._id}`).set('Authorization', token(alice)).send({ verify: true });
    expect(res.status).toBe(400);
    expect(classifyJournal).not.toHaveBeenCalled();
  });

  test('saving corrections without verifying keeps the entry a draft', async () => {
    const entry = await extracted();
    const res = await request(app).put(`/api/dayframe/entries/${entry._id}`).set('Authorization', token(alice))
      .send({ structuredContent: { highlights: 'draft edit' } });
    expect(res.body.entry.userVerified).toBe(false);
    expect(classifyJournal).not.toHaveBeenCalled();
  });

  test('verified corrected text — not raw OCR — feeds DistilBERT, Gemini, embeddings and the journal', async () => {
    const entry = await extracted();
    const corrected = {
      ...extraction().structuredContent,
      positiveMoments: 'Coffee with Riya',
    };
    const res = await request(app).put(`/api/dayframe/entries/${entry._id}`).set('Authorization', token(alice))
      .send({ structuredContent: corrected, verify: true });
    expect(res.status).toBe(200);
    const e = res.body.entry;

    expect(e.userVerified).toBe(true);
    expect(e.status).toBe('verified');
    expect(e.aiAnalysisStatus).toBe('complete');

    const sentText = classifyJournal.mock.calls[0][0];
    expect(sentText).toContain('Coffee with Riya');
    expect(sentText).not.toContain('[unreadable]');
    expect(analyzeJournalEntry.mock.calls[0][0]).toBe(sentText);

    // Original extraction preserved separately from corrections
    const full = await request(app).get(`/api/dayframe/entries/${entry._id}`).set('Authorization', token(alice));
    expect(full.body.entry.originalExtraction.positiveMoments).toBe('Coffee with [unreadable]');
    expect(full.body.entry.structuredContent.positiveMoments).toBe('Coffee with Riya');

    // AI interpretations kept apart from the user's words; self-report straight from their words
    expect(e.aiAnalysis.daily.dailySummary).toMatch(/presented/i);
    expect(e.aiAnalysis.selfReported.periods.morning).toEqual({ text: 'nervous', feelings: ['nervous'] });
    expect(e.aiAnalysis.selfReported.periods.afternoon.text).toBe('');
    expect(e.aiAnalysis.modelPrediction.disclaimer).toMatch(/not a clinical/i);

    // Mirrored into the existing journal system
    const linked = [...stores[1].values()][0];
    expect(linked.source).toBe('dayframe');
    expect(String(linked.dayFrameEntry)).toBe(String(entry._id));
    expect(linked.text).toBe(sentText);
    expect(linked.ml_analysis.label).toBe('normal');
    expect(linked.mood).toBeUndefined(); // no mood invented
    expect(linked.date.toISOString()).toBe('2026-12-14T12:00:00.000Z');
  });

  test('respects the AI-analysis consent setting', async () => {
    await request(app).put('/api/dayframe/settings').set('Authorization', token(alice)).send({ dayFrameAnalysis: false });
    const entry = await upload(alice);
    const res = await request(app).put(`/api/dayframe/entries/${entry._id}`).set('Authorization', token(alice))
      .send({ structuredContent: { highlights: 'Quiet day' }, verify: true });
    expect(res.body.entry.aiAnalysisStatus).toBe('skipped_no_consent');
    expect(classifyJournal).not.toHaveBeenCalled();
    expect(analyzeJournalEntry).not.toHaveBeenCalled();
    expect(executeWithFallback).not.toHaveBeenCalled();
    expect(stores[1].size).toBe(1); // still appears in journal / calendar
  });

  test('AI failure never loses the verified entry', async () => {
    analyzeJournalEntry.mockRejectedValueOnce(new Error('quota'));
    executeWithFallback.mockRejectedValue(new Error('quota'));
    const entry = await upload(alice);
    const res = await request(app).put(`/api/dayframe/entries/${entry._id}`).set('Authorization', token(alice))
      .send({ structuredContent: { highlights: 'Saved anyway' }, verify: true });
    expect(res.status).toBe(200);
    expect(res.body.entry.userVerified).toBe(true);
    expect(res.body.entry.aiAnalysisStatus).toBe('partial');
    expect(res.body.aiError).toMatch(/safely saved/);
  });

  test('surfaces existing safety support when risk is detected', async () => {
    analyzeJournalEntry.mockResolvedValueOnce({ risk_level: 'high', themes: [], emotions: [] });
    const entry = await upload(alice);
    const res = await request(app).put(`/api/dayframe/entries/${entry._id}`).set('Authorization', token(alice))
      .send({ structuredContent: { challenges: 'A very hard day' }, verify: true });
    expect(res.body.support.isSafetyMode).toBe(true);
  });

  test("the user's Future Self grounding message is shown decrypted in Safety Mode", async () => {
    await new FutureSelfMessage({ user: alice._id, messageType: 'text', text: 'You have survived every hard day so far.' }).save();
    analyzeJournalEntry.mockResolvedValueOnce({ risk_level: 'high', themes: [], emotions: [] });
    const entry = await upload(alice);
    const res = await request(app).put(`/api/dayframe/entries/${entry._id}`).set('Authorization', token(alice))
      .send({ structuredContent: { challenges: 'A very hard day' }, verify: true });
    expect(res.body.support.groundingMessage.text).toBe('You have survived every hard day so far.');
  });

  test('editing a verified entry re-syncs the linked journal entry without duplicating it', async () => {
    const entry = await upload(alice);
    await request(app).put(`/api/dayframe/entries/${entry._id}`).set('Authorization', token(alice))
      .send({ structuredContent: { highlights: 'First' }, verify: true });
    await request(app).put(`/api/dayframe/entries/${entry._id}`).set('Authorization', token(alice))
      .send({ structuredContent: { highlights: 'Second' } });
    expect(stores[1].size).toBe(1);
    expect([...stores[1].values()][0].text).toContain('Second');
  });
});

describe('calendar, analytics, search, deletion', () => {
  async function verifiedEntry(content, date) {
    const entry = await upload(alice);
    const res = await request(app).put(`/api/dayframe/entries/${entry._id}`).set('Authorization', token(alice))
      .send({ structuredContent: content, journalDate: date, verify: true });
    expect(res.status).toBe(200);
    return res.body.entry;
  }

  test('calendar groups entries by journal date', async () => {
    await verifiedEntry({ highlights: 'Day one', dayRating: 4 }, '2026-11-03');
    const res = await request(app).get('/api/dayframe/calendar?year=2026&month=11').set('Authorization', token(alice));
    expect(res.body.days['2026-11-03'].entries[0]).toMatchObject({ dayRating: 4, userVerified: true });
  });

  test('analytics only uses self-reported emotions and never counts missing check-ins as negative', async () => {
    await verifiedEntry({ highlights: 'A', emotionalCheckIn: { morning: 'tired', evening: 'not happy' }, activities: ['Gym', 'study'] }, '2026-11-02');
    await verifiedEntry({ highlights: 'B', activities: ['gym'], dayRating: 5 }, '2026-11-04');
    const res = await request(app).get('/api/dayframe/analytics?period=month&date=2026-11-10').set('Authorization', token(alice));
    expect(res.status).toBe(200);
    expect(res.body.totals).toMatchObject({ entries: 2, checkInsReported: 2, checkInsNotReported: 0 });
    expect(res.body.selfReported.topFeelings.map((f) => f.label)).toEqual(['not happy', 'tired']);
    expect(res.body.topActivities[0]).toEqual({ label: 'gym', count: 2 });
    expect(res.body.timeline.find((t) => t.date === '2026-11-04').feelings).toEqual([]);
  });

  test('section-aware natural-language search', async () => {
    await verifiedEntry({ highlights: 'Normal day', challenges: 'Exam stress was difficult' }, today);
    await verifiedEntry({ highlights: 'Fun day', positiveMoments: 'Beach' }, today);
    const res = await request(app).post('/api/dayframe/search').set('Authorization', token(alice))
      .send({ query: 'What were the difficult things I mentioned this week?', timezone: 'UTC' });
    expect(res.status).toBe(200);
    expect(res.body.interpretation.sections).toEqual(['Something That Was Difficult']);
    expect(res.body.results).toHaveLength(1);
    expect(res.body.results[0].matches[0]).toMatchObject({ section: 'challenges', text: 'Exam stress was difficult' });
  });

  test('search never returns unverified drafts', async () => {
    const entry = await upload(alice);
    await request(app).put(`/api/dayframe/entries/${entry._id}`).set('Authorization', token(alice))
      .send({ structuredContent: { highlights: 'secret draft about exams' } });
    const res = await request(app).post('/api/dayframe/search').set('Authorization', token(alice)).send({ query: 'exams' });
    expect(res.body.results).toHaveLength(0);
  });

  test('delete removes the entry, its images and its mirrored journal entry', async () => {
    const e = await verifiedEntry({ highlights: 'To delete' }, '2026-11-05');
    expect(mockPageStore.size).toBe(1);
    expect(stores[1].size).toBe(1);
    const res = await request(app).delete(`/api/dayframe/entries/${e._id}`).set('Authorization', token(alice));
    expect(res.status).toBe(200);
    expect(mockPageStore.size).toBe(0);
    expect(stores[1].size).toBe(0);
    expect(stores[0].size).toBe(0);
  });
});
