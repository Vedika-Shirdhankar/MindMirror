// tests/unit/googleAuth.test.js
const { googleAuth } = require('../../controllers/authController');
const User = require('../../models/User');

jest.mock('../../models/User');
jest.mock('../../utils/generateToken', () => ({
  generateToken: jest.fn(() => 'mock-jwt-token-123'),
}));
jest.mock('../../utils/auditLogger', () => ({
  logSecurityEvent: jest.fn(),
  SecurityEvent: {
    SIGNUP_SUCCESS: 'SIGNUP_SUCCESS',
    LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  },
}));

describe('Google Auth Controller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should return 400 if neither credential nor accessToken is provided', async () => {
    const req = { body: {} };
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    const next = jest.fn();

    await googleAuth(req, res, next);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
  });
});

// ── Audience and email_verified checks (security fix) ──────────────────────
jest.mock('google-auth-library', () => {
  const verifyIdToken = jest.fn();
  return { OAuth2Client: jest.fn(() => ({ verifyIdToken })), __verifyIdToken: verifyIdToken };
});

describe('Google Auth: token checks', () => {
  const { __verifyIdToken: verifyIdToken } = require('google-auth-library');
  const OLD_ID = process.env.GOOGLE_CLIENT_ID;
  const OLD_FETCH = global.fetch;
  const makeRes = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GOOGLE_CLIENT_ID = 'our-client.apps.googleusercontent.com';
    User.findOne = jest.fn().mockResolvedValue(null);
    User.create = jest.fn().mockResolvedValue({ _id: 'u1', toJSON: () => ({ _id: 'u1' }) });
  });
  afterAll(() => { process.env.GOOGLE_CLIENT_ID = OLD_ID; global.fetch = OLD_FETCH; });

  it('refuses Google sign-in when GOOGLE_CLIENT_ID is not set', async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    const res = makeRes();
    await googleAuth({ body: { credential: 'x' } }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(503);
    expect(verifyIdToken).not.toHaveBeenCalled();
  });

  it('checks the ID token against our client ID', async () => {
    verifyIdToken.mockResolvedValue({ getPayload: () => ({ email: 'a@example.com', email_verified: true, sub: 'g1' }) });
    const res = makeRes();
    await googleAuth({ body: { credential: 'good' } }, res, jest.fn());
    expect(verifyIdToken).toHaveBeenCalledWith({ idToken: 'good', audience: 'our-client.apps.googleusercontent.com' });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ token: 'mock-jwt-token-123' }));
  });

  it('rejects an ID token that fails verification (e.g. other app) without any fallback', async () => {
    verifyIdToken.mockRejectedValue(new Error('Wrong recipient'));
    global.fetch = jest.fn();
    const res = makeRes();
    await googleAuth({ body: { credential: 'other-app' } }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(User.findOne).not.toHaveBeenCalled();
  });

  it('rejects an unverified Google email before looking up any account', async () => {
    verifyIdToken.mockResolvedValue({ getPayload: () => ({ email: 'victim@example.com', email_verified: false, sub: 'g2' }) });
    const res = makeRes();
    await googleAuth({ body: { credential: 'unverified' } }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(User.findOne).not.toHaveBeenCalled();
  });

  it('rejects an access token issued to another app', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ aud: 'someone-else', azp: 'someone-else' }) });
    const res = makeRes();
    await googleAuth({ body: { accessToken: 'tok' } }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(User.findOne).not.toHaveBeenCalled();
  });

  it('accepts an access token issued to our app with a verified email', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ aud: 'our-client.apps.googleusercontent.com', sub: 'g3' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ email: 'b@example.com', email_verified: true, sub: 'g3' }) });
    const res = makeRes();
    await googleAuth({ body: { accessToken: 'tok' } }, res, jest.fn());
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ token: 'mock-jwt-token-123' }));
  });
});
