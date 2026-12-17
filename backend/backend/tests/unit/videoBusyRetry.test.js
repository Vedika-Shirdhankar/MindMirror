// tests/unit/videoBusyRetry.test.js — when Gemini says a model is busy (503 "high demand"),
// video analysis waits and tries the same model again instead of failing straight away.
// No network: the model object is a fake.
const { isBusyError, generateWithBusyRetry } = require('../../utils/videoAnalysis');

const busy = () => Object.assign(new Error('[GoogleGenerativeAI Error]: Error fetching from https://x: [503 Service Unavailable] This model is currently experiencing high demand.'), { status: 503 });
const quota = () => Object.assign(new Error('[429 Too Many Requests] quota exceeded'), { status: 429 });
const fakeModel = (...outcomes) => ({
  generateContent: jest.fn(async () => {
    const next = outcomes.shift();
    if (next instanceof Error) throw next;
    return next;
  }),
});
const NO_WAIT = [0, 0];

describe('isBusyError', () => {
  it('treats 503 and 500 as busy', () => {
    expect(isBusyError(busy())).toBe(true);
    expect(isBusyError({ status: 500 })).toBe(true);
    expect(isBusyError(new Error('[503 Service Unavailable] x'))).toBe(true);
  });
  it('does not treat quota (429) or bad requests as busy', () => {
    expect(isBusyError(quota())).toBe(false);
    expect(isBusyError({ status: 400, message: '[400 Bad Request]' })).toBe(false);
    expect(isBusyError(undefined)).toBe(false);
  });
});

describe('generateWithBusyRetry', () => {
  it('succeeds after the model was busy twice', async () => {
    const model = fakeModel(busy(), busy(), 'ok');
    await expect(generateWithBusyRetry(model, [], 'm', NO_WAIT)).resolves.toBe('ok');
    expect(model.generateContent).toHaveBeenCalledTimes(3);
  });
  it('gives up after the last retry and passes the busy error on', async () => {
    const model = fakeModel(busy(), busy(), busy(), 'never');
    await expect(generateWithBusyRetry(model, [], 'm', NO_WAIT)).rejects.toThrow('high demand');
    expect(model.generateContent).toHaveBeenCalledTimes(3);
  });
  it('does not retry a quota error, so key rotation can take over at once', async () => {
    const model = fakeModel(quota(), 'never');
    await expect(generateWithBusyRetry(model, [], 'm', NO_WAIT)).rejects.toThrow('429');
    expect(model.generateContent).toHaveBeenCalledTimes(1);
  });
});
