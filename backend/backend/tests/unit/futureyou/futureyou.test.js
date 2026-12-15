// tests/unit/futureyou/futureyou.test.js
// Future You & Thought Parking through the real /api/future-you router (fake persistence,
// real Mongoose models so encryption getters/setters run).

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-ci';

jest.mock('../../../utils/geminiHelper', () => ({ getApiKeys: jest.fn(() => []), executeWithFallback: jest.fn() }));
jest.mock('../../../utils/embeddings', () => ({
  ...jest.requireActual('../../../utils/embeddings'),
  generateEmbedding: jest.fn(async () => null),
}));

const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../../config');
const { installFake } = require('../dayframe/fakeStore');
const { errorHandler } = require('../../../middleware/errorHandler');
const memoryService = require('../../../services/memoryService');
const fy = require('../../../services/futureYouService');

const names = ['ParkedThought', 'FocusSession', 'FutureYouSettings', 'FutureSelfMessage', 'MemoryIndex', 'JournalEntry', 'VideoReflection', 'StudioEntry', 'User'];
const models = names.map((m) => require(`../../../models/${m}`));
const M = Object.fromEntries(names.map((n, i) => [n, models[i]]));
const S = (name) => stores[names.indexOf(name)];

let stores; let app; let alice; let bob;
const auth = (u) => `Bearer ${jwt.sign({ userId: String(u._id) }, config.jwt.secret)}`;
const d = (iso) => new Date(`${iso}T12:00:00Z`);
const as = (u) => ({
  get: (p) => request(app).get(`/api/future-you${p}`).set('Authorization', auth(u)),
  post: (p, b) => request(app).post(`/api/future-you${p}`).set('Authorization', auth(u)).send(b),
  put: (p, b) => request(app).put(`/api/future-you${p}`).set('Authorization', auth(u)).send(b),
  patch: (p, b) => request(app).patch(`/api/future-you${p}`).set('Authorization', auth(u)).send(b),
  del: (p) => request(app).delete(`/api/future-you${p}`).set('Authorization', auth(u)),
});
const inHours = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();
const todayPlus = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const kolkataToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

beforeAll(() => {
  app = express();
  app.use(express.json());
  app.use('/api/future-you', require('../../../routes/futureYouRoutes'));
  app.use(errorHandler);
});

beforeEach(async () => {
  memoryService._resetSyncState();
  stores = models.map(installFake);
  alice = await new M.User({ name: 'Alice', email: 'a@x.com' }).save();
  bob = await new M.User({ name: 'Bob', email: 'b@x.com' }).save();
  const j = (u, iso, text) => new M.JournalEntry({ user: u._id, text, date: d(iso) }).save();
  await j(alice, '2026-04-15', 'Semester exam revision is intense. Operating systems paging still confuses me. I am scared of the OS exam.');
  await j(alice, '2026-04-29', 'Passed the OS exam! All that revision paid off.');
  await j(alice, '2026-05-02', 'Cooked biryani with mom.');
  await j(bob, '2026-04-29', 'Bob passed his OS exam too.');
  await memoryService.syncUserMemories(alice._id, { force: true });
  await memoryService.syncUserMemories(bob._id, { force: true });
});

afterEach(() => stores.forEach((s) => s.restore()));

describe('Settings and card', () => {
  test('defaults to gentle and saves tone + goal; rejects unknown tone', async () => {
    let r = await as(alice).get('/settings');
    expect(r.body.settings).toMatchObject({ tone: 'gentle', quietStart: '23:00', quietEnd: '07:00', useProof: true });
    r = await as(alice).put('/settings', { tone: 'blunt', goal: { label: 'OS exam', date: todayPlus(3) } });
    expect(r.status).toBe(200);
    expect(r.body.settings).toMatchObject({ tone: 'blunt', goal: { label: 'OS exam' } });
    expect((await as(alice).put('/settings', { tone: 'savage' })).status).toBe(400);
    // goal label is encrypted at rest
    const raw = [...S('FutureYouSettings').values()][0].toObject({ getters: false });
    expect(raw.goal.label).not.toContain('OS exam');
  });

  test('card copy follows the chosen tone and only uses the goal the user set', async () => {
    let r = await as(alice).get('/card');
    expect(r.body.copy.headline).toBe(fy.COPY.gentle.headline);
    expect(r.body.goal).toMatchObject({ label: '', daysLeft: null });
    expect(r.body.copy.sub).toBe('Here are two ways today can go.');

    const date = new Date(Date.parse(`${kolkataToday()}T00:00:00Z`) + 3 * 86400000).toISOString().slice(0, 10);
    await as(alice).put('/settings', { tone: 'blunt', goal: { label: 'OS exam', date } });
    r = await as(alice).get('/card');
    expect(r.body.copy.headline).toBe("Replaying it won't change it.");
    expect(r.body.copy.sub).toMatch(/^OS exam is in 3 days\. Studying will change that/);
    expect(r.body.copy.stayBody).toMatch(/Two regrets instead of one/);
    expect(r.body.goal.daysLeft).toBe(3);
  });

  test("Future Self message is only included when the user's setting allows it", async () => {
    await new M.FutureSelfMessage({ user: alice._id, messageType: 'text', text: 'You can do hard things.' }).save();
    let r = await as(alice).get('/card');
    expect(r.body.futureSelf).toMatchObject({ type: 'text', text: 'You can do hard things.' });
    await as(alice).put('/settings', { showFutureSelf: false });
    r = await as(alice).get('/card');
    expect(r.body.futureSelf).toBeNull();
  });

  test('"not now" reply uses the tone; "not happening" is counted', async () => {
    await as(alice).put('/settings', { tone: 'blunt', goal: { label: 'OS exam' } });
    let r = await as(alice).post('/choice', { choice: 'not_now' });
    expect(r.body.reply).toBe("Fine. But OS exam won't wait for you.");
    r = await as(alice).post('/choice', { choice: 'not_happening' });
    expect(r.body.reply).toBe('');
    expect([...S('FutureYouSettings').values()][0].notHappeningCount).toBe(1);
  });
});

describe('Proof from the user\'s own entries', () => {
  beforeEach(async () => { await as(alice).put('/settings', { goal: { label: 'OS exam' } }); });

  test('finds a before → after pair but hides the words until the user approves it', async () => {
    let r = await as(alice).get('/card');
    expect(r.body.proof).toMatchObject({ status: 'pair', approved: false, daysApart: 14 });
    expect(r.body.proof.before.date).toBe('2026-04-15');
    expect(r.body.proof.after.date).toBe('2026-04-29');
    expect(r.body.proof.before.excerpt).toBeNull();
    expect(r.body.proof.after.excerpt).toBeNull();

    const { before, after } = r.body.proof;
    r = await as(alice).post('/proof/approve', { before: before.memoryId, after: after.memoryId });
    expect(r.body.approved).toBe(true);
    // Excerpts are the user's own sentences, chosen for the struggle / the win.
    expect(r.body.before.excerpt).toBe('I am scared of the OS exam.');
    expect(r.body.after.excerpt).toBe('Passed the OS exam!');
    expect(r.body.reason).toMatch(/nothing was added/);
  });

  test('a hidden entry is never used again, and the user can un-hide it', async () => {
    const r = await as(alice).get('/proof');
    await as(alice).post('/proof/hide', { memoryId: r.body.after.memoryId });
    expect((await as(alice).get('/proof')).body.status).toBe('none');
    const hidden = await as(alice).get('/proof/hidden');
    expect(hidden.body.items).toHaveLength(1);
    await as(alice).del(`/proof/hidden/${r.body.after.memoryId}`);
    expect((await as(alice).get('/proof')).body.status).toBe('pair');
  });

  test("other users' memories can't be hidden or used", async () => {
    const bobRow = [...S('MemoryIndex').values()].find((m) => String(m.user) === String(bob._id));
    expect((await as(alice).post('/proof/hide', { memoryId: String(bobRow._id) })).status).toBe(404);
    const r = await as(alice).get('/proof');
    expect(r.body.after.memoryId).not.toBe(String(bobRow._id));
  });

  test('falls back to a focus session the user marked as a win, then to none', async () => {
    await as(alice).put('/settings', { goal: { label: 'Project report' } });
    expect((await as(alice).get('/proof')).body.status).toBe('none');
    const s = await as(alice).post('/sessions', { minutes: 25, goalLabel: 'Project report' });
    await as(alice).post(`/sessions/${s.body.session.id}/end`, { reason: 'completed' });
    await as(alice).post(`/sessions/${s.body.session.id}/checkin`, { outcome: 'did_it', keepAsWin: true, note: 'Wrote the intro' });
    const r = await as(alice).get('/proof');
    expect(r.body).toMatchObject({ status: 'session_win', session: { goalLabel: 'Project report', note: 'Wrote the intro' } });
  });

  test('the earlier entry can match by meaning when it uses other words (uses stored embeddings)', async () => {
    S('JournalEntry').clear(); S('MemoryIndex').clear(); memoryService._resetSyncState();
    await new M.JournalEntry({ user: alice._id, text: 'Operating systems paging still confuses me.', date: d('2026-04-15') }).save();
    await new M.JournalEntry({ user: alice._id, text: 'Passed the OS exam!', date: d('2026-04-29') }).save();
    await memoryService.syncUserMemories(alice._id, { force: true });
    const rows = [...S('MemoryIndex').values()];
    rows.forEach((r) => { r.embedding = [0, 0, 1]; });
    let r = await as(alice).get('/proof');
    expect(r.body).toMatchObject({ status: 'pair', before: { date: '2026-04-15' } });
    expect(r.body.reason).toMatch(/about the same subject/);
    rows[0].embedding = [1, 0, 0]; rows[1].embedding = [0, 1, 0]; // unrelated → no pair
    memoryService._resetSyncState();
    r = await as(alice).get('/proof');
    expect(r.body.status).toBe('none');
  });

  test('turning proof off returns nothing', async () => {
    await as(alice).put('/settings', { useProof: false });
    expect((await as(alice).get('/proof')).body.status).toBe('off');
  });
});

describe('Parking thoughts', () => {
  test('parks for a time, encrypted at rest, and validates the return time', async () => {
    let r = await as(alice).post('/parked', { text: 'Replaying what was said after the presentation', returnMode: 'time', returnAt: inHours(30) });
    expect(r.status).toBe(201);
    expect(r.body.thought).toMatchObject({ status: 'parked', returnMode: 'time' });
    const raw = [...S('ParkedThought').values()][0].toObject({ getters: false });
    expect(raw.text).not.toContain('presentation');

    expect((await as(alice).post('/parked', { text: 'x', returnMode: 'time', returnAt: inHours(-2) })).status).toBe(400);
    expect((await as(alice).post('/parked', { text: 'x', returnMode: 'time' })).status).toBe(400);
    expect((await as(alice).post('/parked', { text: 'x', returnMode: 'time', returnAt: inHours(24 * 70) })).status).toBe(400);
    expect((await as(alice).post('/parked', { text: '   ', returnMode: 'after_session' })).status).toBe(400);
  });

  test('crisis language is not silently scheduled: support first, save only if the user continues', async () => {
    let r = await as(alice).post('/parked', { text: "I don't want to be here anymore", returnMode: 'after_session' });
    expect(r.status).toBe(200);
    expect(r.body.needsSupport).toBe(true);
    expect(r.body.support.resources.length).toBeGreaterThan(0);
    expect(S('ParkedThought').size).toBe(0);
    r = await as(alice).post('/parked', { text: "I don't want to be here anymore", returnMode: 'after_session', acknowledgedSupport: true });
    expect(r.status).toBe(201);
  });

  test('after-event returns on the evening of that date', async () => {
    const r = await as(alice).post('/parked', { text: 'Elective choice', returnMode: 'after_event', eventDate: todayPlus(5), eventLabel: 'After OS exam' });
    expect(r.status).toBe(201);
    expect(r.body.thought.eventLabel).toBe('After OS exam');
    const local = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(r.body.thought.returnAt));
    expect(local).toBe('20:00');
  });

  test('due thoughts come back, are counted, and are marked seen when opened', async () => {
    const r = await as(alice).post('/parked', { text: 'Elective choice', returnMode: 'time', returnAt: inHours(3) });
    [...S('ParkedThought').values()][0].returnAt = new Date(Date.now() - 60000);
    const list = await as(alice).get('/parked?status=back');
    expect(list.body.counts).toEqual({ waiting: 0, back: 1, released: 0 });
    expect(list.body.items[0]).toMatchObject({ status: 'returned', seenAt: null });
    const one = await as(alice).get(`/parked/${r.body.thought.id}`);
    expect(one.body.thought.seenAt).not.toBeNull();
  });

  test('edit, reschedule, release and delete — and other users get 404', async () => {
    const r = await as(alice).post('/parked', { text: 'Old words', returnMode: 'after_session' });
    const id = r.body.thought.id;
    expect((await as(bob).get(`/parked/${id}`)).status).toBe(404);
    expect((await as(bob).patch(`/parked/${id}`, { text: 'hijack' })).status).toBe(404);
    let u = await as(alice).patch(`/parked/${id}`, { text: 'New words', returnMode: 'time', returnAt: inHours(10) });
    expect(u.body.thought).toMatchObject({ text: 'New words', returnMode: 'time', status: 'parked' });
    u = await as(alice).post(`/parked/${id}/release`);
    expect(u.body.thought.status).toBe('released');
    expect((await as(alice).patch(`/parked/${id}`, { text: 'again' })).status).toBe(409);
    expect((await as(bob).del(`/parked/${id}`)).status).toBe(404);
    expect((await as(alice).del(`/parked/${id}`)).status).toBe(200);
    expect(S('ParkedThought').size).toBe(0);
  });
});

describe('Focus sessions', () => {
  test('"after my session" thoughts come back when the session ends; blunt check-in reply', async () => {
    await as(alice).put('/settings', { tone: 'blunt', quietStart: '00:00', quietEnd: '00:00' });
    const t = await as(alice).post('/parked', { text: 'The presentation', returnMode: 'after_session' });
    const s = await as(alice).post('/sessions', { minutes: 25, goalLabel: 'OS revision', parkedThoughtId: t.body.thought.id });
    expect(s.status).toBe(201);
    expect((await as(alice).post('/sessions', { minutes: 10 })).status).toBe(409);
    expect((await as(alice).post(`/sessions/${s.body.session.id}/checkin`, { outcome: 'did_it' })).status).toBe(409);

    const e = await as(alice).post(`/sessions/${s.body.session.id}/end`, { reason: 'stopped' });
    expect(e.body.session.status).toBe('stopped');
    const c = await as(alice).post(`/sessions/${s.body.session.id}/checkin`, { outcome: 'not_today', keepAsWin: true });
    expect(c.body.session.checkIn).toMatchObject({ outcome: 'not_today', keepAsWin: false });
    expect(c.body.reply).toBe("Today didn't happen. Tomorrow can. 10 minutes — start there.");
    expect(c.body.returnedThoughts.map((x) => x.text)).toEqual(['The presentation']);

    const s2 = await as(alice).post('/sessions', { minutes: 10 });
    await as(alice).post(`/sessions/${s2.body.session.id}/end`, { reason: 'stopped' });
    const c2 = await as(alice).post(`/sessions/${s2.body.session.id}/checkin`, { outcome: 'some' });
    expect(c2.body.reply).toBe("That's 1 minute the past didn't get. Keep it.");
  });

  test('a session whose timer ran out is closed as completed and asks for a check-in', async () => {
    const s = await as(alice).post('/sessions', { minutes: 10 });
    const doc = [...S('FocusSession').values()][0];
    doc.endsAt = new Date(Date.now() - 1000);
    const r = await as(alice).get('/sessions/active');
    expect(r.body.session).toBeNull();
    expect(r.body.needsCheckIn).toMatchObject({ id: s.body.session.id, status: 'completed' });
  });

  test('rejects out-of-range durations', async () => {
    expect((await as(alice).post('/sessions', { minutes: 2 })).status).toBe(400);
    expect((await as(alice).post('/sessions', { minutes: 500 })).status).toBe(400);
  });
});

describe('Notification bell', () => {
  test('lists returned thoughts and pending check-ins without the private text; marking seen clears the badge', async () => {
    await as(alice).post('/parked', { text: 'Very private words', returnMode: 'time', returnAt: inHours(2) });
    [...S('ParkedThought').values()][0].returnAt = new Date(Date.now() - 1000);
    const s = await as(alice).post('/sessions', { minutes: 25, goalLabel: 'OS' });
    await as(alice).post(`/sessions/${s.body.session.id}/end`, { reason: 'completed' });
    let r = await as(alice).get('/notifications');
    expect(r.body.items.map((i) => i.kind).sort()).toEqual(['checkin', 'thought_back']);
    expect(JSON.stringify(r.body)).not.toContain('Very private words');
    expect(r.body.unreadCount).toBe(2);
    await as(alice).post('/notifications/seen');
    r = await as(alice).get('/notifications');
    expect(r.body.unreadCount).toBe(0);
    expect((await as(bob).get('/notifications')).body.items).toHaveLength(0);
  });
});

describe('Helpers and account lifecycle', () => {
  test('distress screen', () => {
    for (const t of ['I want to die', 'thinking about suicide', "I can't go on", 'mar jaana chahti hoon', 'I keep hurting myself']) expect(fy.detectDistress(t)).toBe(true);
    for (const t of ['This exam is killing me lol', 'I failed the quiz', 'dead tired after practice', 'die-hard fan']) expect(fy.detectDistress(t)).toBe(false);
  });

  test('quiet hours push a return time to the morning', () => {
    const settings = { timezone: 'Asia/Kolkata', quietStart: '23:00', quietEnd: '07:00' };
    const r = fy.shiftOutOfQuiet(new Date('2026-12-15T18:00:00Z'), settings); // 23:30 IST
    expect(r.shifted).toBe(true);
    expect(r.date.toISOString()).toBe('2026-12-16T01:30:00.000Z'); // 07:00 IST
    expect(fy.shiftOutOfQuiet(new Date('2026-12-15T10:00:00Z'), settings).shifted).toBe(false);
  });

  test('goal keywords drop filler words', () => {
    expect(fy.goalKeywords('OS exam · 18 Dec')).toEqual(['os', 'dec']);
    expect(fy.goalKeywords('Project report')).toEqual(['project', 'report']);
  });

  test('export and delete cover every Future You record', async () => {
    await as(alice).post('/parked', { text: 'x', returnMode: 'after_session' });
    await as(alice).post('/sessions', { minutes: 10 });
    const ex = await fy.exportForUser(alice._id);
    expect(ex.parkedThoughts).toHaveLength(1);
    expect(ex.focusSessions).toHaveLength(1);
    await fy.deleteAllForUser(alice._id);
    expect(S('ParkedThought').size + S('FocusSession').size + S('FutureYouSettings').size).toBe(0);
  });

  test('requires auth', async () => {
    expect((await request(app).get('/api/future-you/card')).status).toBe(401);
  });
});
