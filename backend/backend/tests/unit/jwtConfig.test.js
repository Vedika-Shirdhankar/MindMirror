// tests/unit/jwtConfig.test.js — no hard-coded fallback JWT secret (security fix).
describe('config/jwt secret', () => {
  const OLD = { secret: process.env.JWT_SECRET, env: process.env.NODE_ENV };
  afterEach(() => { process.env.JWT_SECRET = OLD.secret; process.env.NODE_ENV = OLD.env; jest.resetModules(); });
  if (OLD.secret === undefined) afterEach(() => { delete process.env.JWT_SECRET; });

  const load = () => { jest.resetModules(); return require('../../config/jwt'); };

  it('uses JWT_SECRET when set', () => {
    process.env.JWT_SECRET = 'from-env';
    expect(load().secret).toBe('from-env');
  });

  it('refuses to load in production without JWT_SECRET', () => {
    delete process.env.JWT_SECRET; process.env.NODE_ENV = 'production';
    expect(load).toThrow(/JWT_SECRET/);
  });

  it('never uses the old published fallback; makes a random one per run in development', () => {
    delete process.env.JWT_SECRET; process.env.NODE_ENV = 'development';
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const a = load().secret; const b = load().secret;
    expect(a).not.toBe('fallback-dev-secret');
    expect(a.length).toBeGreaterThanOrEqual(64);
    expect(a).not.toBe(b);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
