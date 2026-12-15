// tests/unit/llmFallback.test.js — Gemini key rotation + Groq/OpenAI-compatible fallback

const mockGenerate = jest.fn();
jest.mock('@google/generative-ai', () => ({
  GoogleGenerativeAI: jest.fn().mockImplementation((key) => ({
    getGenerativeModel: () => ({
      generateContent: (req) => mockGenerate(key, req),
      startChat: () => ({ sendMessage: (m) => mockGenerate(key, m) }),
    }),
  })),
}));

const { executeWithFallback, _resetFallbackState } = require('../../utils/geminiHelper');
const { _internal } = require('../../utils/llmFallback');

const quota = () => Object.assign(new Error('429 RESOURCE_EXHAUSTED quota'), { status: 429 });
const okChoice = (content, extra = {}) => ({ ok: true, json: async () => ({ choices: [{ message: { content, ...extra }, finish_reason: 'stop' }] }) });

let fetchCalls;
const ENV = { ...process.env };

beforeEach(() => {
  jest.useRealTimers();
  _resetFallbackState();
  mockGenerate.mockReset();
  fetchCalls = [];
  process.env = { ...ENV, GEMINI_API_KEY: 'g1', GEMINI_API_KEY_FALLBACK_1: 'g2', GROQ_API_KEY: 'groq-key' };
  delete process.env.FALLBACK_LLM_API_KEY; delete process.env.FALLBACK_LLM_BASE_URL; delete process.env.FALLBACK_LLM_MODEL;
  global.fetch = jest.fn(async (url, init) => { fetchCalls.push({ url, body: JSON.parse(init.body), headers: init.headers }); return okChoice('{"ok":true}'); });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => { process.env = ENV; });

const callText = (req) => executeWithFallback(async (genAI) => {
  const r = await genAI.getGenerativeModel({ model: 'gemini-x' }).generateContent(req);
  return r.response.text();
});

test('uses Gemini when it works — fallback never called', async () => {
  mockGenerate.mockResolvedValue({ response: { text: () => 'from gemini' } });
  expect(await callText('hi')).toBe('from gemini');
  expect(fetchCalls).toHaveLength(0);
});

test('all Gemini keys out of quota → Groq answers, with JSON mode, system prompt and temperature mapped', async () => {
  mockGenerate.mockRejectedValue(quota());
  const out = await callText({
    contents: [{ role: 'user', parts: [{ text: 'Analyse this entry' }] }],
    systemInstruction: 'You are kind.',
    generationConfig: { responseMimeType: 'application/json', temperature: 0.3, maxOutputTokens: 500 },
  });
  expect(out).toBe('{"ok":true}');
  expect(mockGenerate).toHaveBeenCalledTimes(2); // both Gemini keys tried first
  const { url, body, headers } = fetchCalls[0];
  expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
  expect(headers.Authorization).toBe('Bearer groq-key');
  expect(body).toMatchObject({ model: 'llama-3.3-70b-versatile', temperature: 0.3, max_tokens: 500, response_format: { type: 'json_object' } });
  expect(body.messages[0]).toEqual({ role: 'system', content: 'You are kind.\n\nRespond with valid JSON only.' });
  expect(body.messages[1]).toEqual({ role: 'user', content: 'Analyse this entry' });
});

test('after Gemini is exhausted, the next calls skip straight to the fallback (cooldown)', async () => {
  mockGenerate.mockRejectedValue(quota());
  await callText('one');
  mockGenerate.mockClear();
  await callText('two');
  expect(mockGenerate).not.toHaveBeenCalled();
  expect(fetchCalls).toHaveLength(2);
});

test('xAI Grok / OpenRouter work by changing the base URL and model', async () => {
  process.env.FALLBACK_LLM_API_KEY = 'xai-key';
  process.env.FALLBACK_LLM_BASE_URL = 'https://api.x.ai/v1/';
  process.env.FALLBACK_LLM_MODEL = 'grok-model';
  mockGenerate.mockRejectedValue(quota());
  await callText('hi');
  expect(fetchCalls[0].url).toBe('https://api.x.ai/v1/chat/completions');
  expect(fetchCalls[0].body.model).toBe('grok-model');
  expect(fetchCalls[0].headers.Authorization).toBe('Bearer xai-key');
});

test('images are never sent to the fallback — the original Gemini error is returned', async () => {
  mockGenerate.mockRejectedValue(quota());
  await expect(callText([{ text: 'read this page' }, { inlineData: { mimeType: 'image/png', data: 'AAAA' } }])).rejects.toThrow(/RESOURCE_EXHAUSTED/);
  expect(fetchCalls).toHaveLength(0);
});

test('embeddings stay on Gemini', async () => {
  const err = quota();
  const { GoogleGenerativeAI } = require('@google/generative-ai');
  GoogleGenerativeAI.mockImplementation(() => ({ getGenerativeModel: () => ({ embedContent: async () => { throw err; } }) }));
  await expect(executeWithFallback(async (genAI) => genAI.getGenerativeModel({ model: 'emb' }).embedContent({}))).rejects.toBe(err);
  expect(fetchCalls).toHaveLength(0);
  GoogleGenerativeAI.mockImplementation((key) => ({ getGenerativeModel: () => ({ generateContent: (req) => mockGenerate(key, req), startChat: () => ({ sendMessage: (m) => mockGenerate(key, m) }) }) }));
});

test('non-quota Gemini errors (e.g. bad request) are not hidden by the fallback', async () => {
  mockGenerate.mockRejectedValue(Object.assign(new Error('400 bad prompt'), { status: 400 }));
  await expect(callText('hi')).rejects.toThrow('400 bad prompt');
  expect(fetchCalls).toHaveLength(0);
});

test('without a fallback key behaviour is unchanged', async () => {
  delete process.env.GROQ_API_KEY;
  mockGenerate.mockRejectedValue(quota());
  await expect(callText('hi')).rejects.toThrow(/quota/);
  expect(fetchCalls).toHaveLength(0);
});

test('if the fallback also fails, the Gemini error is reported', async () => {
  mockGenerate.mockRejectedValue(quota());
  global.fetch = jest.fn(async () => ({ ok: false, status: 429, text: async () => 'groq limit' }));
  await expect(callText('hi')).rejects.toThrow(/RESOURCE_EXHAUSTED/);
});

test('function calling (Talk to Your Past agent) round-trips through the fallback', async () => {
  mockGenerate.mockRejectedValue(quota());
  const replies = [
    okChoice(null, { tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'search_memories', arguments: '{"query":"OS exam"}' } }] }),
    okChoice('{"answer":"You passed in April."}'),
  ];
  global.fetch = jest.fn(async (url, init) => { fetchCalls.push(JSON.parse(init.body)); return replies.shift(); });
  const result = await executeWithFallback(async (genAI) => {
    const model = genAI.getGenerativeModel({
      model: 'gemini-x',
      systemInstruction: 'Answer from memories.',
      tools: [{ functionDeclarations: [{ name: 'search_memories', description: 'search', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' } }, required: ['query'] } }] }],
    });
    const chat = model.startChat({ history: [] });
    let r = await chat.sendMessage('When did I pass OS?');
    const calls = r.response.functionCalls();
    expect(calls).toEqual([{ name: 'search_memories', args: { query: 'OS exam' } }]);
    r = await chat.sendMessage([{ functionResponse: { name: 'search_memories', response: { results: ['Passed the OS exam!'] } } }]);
    expect(r.response.functionCalls()).toBeUndefined();
    return r.response.text();
  });
  expect(result).toBe('{"answer":"You passed in April."}');
  expect(fetchCalls[0].tools[0].function.parameters).toEqual({ type: 'object', properties: { query: { type: 'string' } }, required: ['query'] });
  const second = fetchCalls[1].messages;
  expect(second.find((m) => m.role === 'assistant').tool_calls[0].id).toBe('call_1');
  expect(second.find((m) => m.role === 'tool')).toEqual({ role: 'tool', tool_call_id: 'call_1', content: '{"results":["Passed the OS exam!"]}' });
});

test('Gemini schema types are converted to JSON Schema', () => {
  expect(_internal.toJsonSchema({ type: 'ARRAY', items: { type: 'NUMBER', nullable: true } })).toEqual({ type: 'array', items: { type: 'number' } });
});
