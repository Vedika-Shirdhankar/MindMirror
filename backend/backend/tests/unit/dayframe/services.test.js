// tests/unit/dayframe/services.test.js
jest.mock('../../../utils/geminiHelper', () => ({ executeWithFallback: jest.fn(), getApiKeys: jest.fn(() => ['k']) }));

const { executeWithFallback } = require('../../../utils/geminiHelper');
const { extractHandwriting, buildExtractionPrompt, parseJsonLoose } = require('../../../services/dayframeExtractionService');
const { extractFeelingWords, buildSelfReported, aggregateEntries } = require('../../../services/dayframeAnalysisService');

describe('Gemini Vision extraction service', () => {
  test('prompt forbids inventing text and inferring emotions from handwriting', () => {
    const p = buildExtractionPrompt({ pageCount: 2, todayIso: '2026-12-15' });
    expect(p).toMatch(/Never invent/);
    expect(p).toMatch(/NEVER infer emotions from handwriting/);
    expect(p).toMatch(/\[unreadable\]/);
    expect(p).toMatch(/leave "iso" empty/);
  });

  test('sends every page inline, in order, and normalises the response', async () => {
    let captured;
    executeWithFallback.mockImplementation(async (fn) => fn({
      getGenerativeModel: () => ({
        generateContent: async (req) => {
          captured = req;
          return { response: { text: () => '```json\n{"sections":{"highlights":{"text":"Hello","confidence":"high"}}}\n```' } };
        },
      }),
    }));
    const r = await extractHandwriting([
      { buffer: Buffer.from('a'), mimeType: 'image/png' },
      { buffer: Buffer.from('b'), mimeType: 'application/pdf' },
    ]);
    const inline = captured.contents[0].parts.filter((p) => p.inlineData);
    expect(inline.map((p) => p.inlineData.mimeType)).toEqual(['image/png', 'application/pdf']);
    expect(captured.generationConfig.temperature).toBe(0);
    expect(r.structuredContent.highlights).toBe('Hello');
    expect(r.extractionConfidence.sections.highlights).toBe('high');
  });

  test('loose JSON parsing recovers from surrounding prose and arrays', () => {
    expect(parseJsonLoose('Sure! {"a":1} done')).toEqual({ a: 1 });
    expect(parseJsonLoose('[{"a":2}]')).toEqual({ a: 2 });
    expect(() => parseJsonLoose('no json here')).toThrow();
  });

  test('falls back to the next vision model when the primary model returns 503', async () => {
    const tried = [];
    executeWithFallback.mockImplementation(async (fn) => fn({
      getGenerativeModel: ({ model }) => ({
        generateContent: async () => {
          tried.push(model);
          if (tried.length === 1) throw Object.assign(new Error('Service Unavailable'), { status: 503 });
          return { response: { text: () => '{"sections":{"highlights":{"text":"Recovered","confidence":"high"}}}' } };
        },
      }),
    }));
    const r = await extractHandwriting([{ buffer: Buffer.from('a'), mimeType: 'image/png' }]);
    expect(tried.length).toBeGreaterThanOrEqual(2);
    expect(r.structuredContent.highlights).toBe('Recovered');
  });
});

describe('Self-reported emotions', () => {
  test('keeps only words the user wrote, including negation', () => {
    expect(extractFeelingWords("Felt tired, not very happy, but calm later. Wasn't anxious.")).toEqual(['tired', 'not happy', 'calm', 'not anxious']);
  });

  test('missing check-in is "not reported", never negative', () => {
    const sr = buildSelfReported({ emotionalCheckIn: { morning: '', afternoon: '', evening: '', overall: '' }, dayRating: null });
    expect(sr.reported).toBe(false);
    expect(Object.values(sr.periods).every((p) => p.feelings.length === 0)).toBe(true);
  });

  test('aggregate counts days without check-ins separately', () => {
    const mk = (date, ci) => ({ userVerified: true, journalDate: new Date(`${date}T12:00:00Z`), inputMethod: 'paper', structuredContent: { emotionalCheckIn: ci, activities: [] } });
    const a = aggregateEntries([mk('2026-12-01', { morning: 'happy' }), mk('2026-12-02', {})], { from: '2026-12-01', to: '2026-12-31' });
    expect(a.totals).toMatchObject({ entries: 2, checkInsReported: 1, checkInsNotReported: 1 });
    expect(a.selfReported.topFeelings).toEqual([{ label: 'happy', count: 1 }]);
    expect(a.selfReported.averageDayRating).toBeNull();
  });
});
