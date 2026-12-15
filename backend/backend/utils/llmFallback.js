// utils/llmFallback.js
// Fallback text model used when every Gemini key is rate-limited / out of quota.
//
// Works with any OpenAI-compatible Chat Completions API:
//   Groq       https://api.groq.com/openai/v1   (default)
//   xAI Grok   https://api.x.ai/v1
//   OpenRouter https://openrouter.ai/api/v1
//
// It mimics the small part of the @google/generative-ai SDK that MindMirror uses
// (getGenerativeModel → generateContent / startChat → sendMessage, response.text(),
// response.functionCalls()), so existing callers work unchanged.
//
// Deliberately NOT supported (these stay Gemini-only and surface the original Gemini error):
//   • images / audio / video (DayFrame handwriting, voice, video analysis)
//   • embeddings (a different provider's vectors would not match the stored vector index)

const DEFAULT_BASE_URL = 'https://api.groq.com/openai/v1';
const DEFAULT_MODEL = 'llama-3.3-70b-versatile';
const TIMEOUT_MS = Number(process.env.FALLBACK_LLM_TIMEOUT_MS) || 45000;

class FallbackUnsupportedError extends Error {
  constructor(what) {
    super(`Fallback model can't handle ${what}`);
    this.name = 'FallbackUnsupportedError';
  }
}

function fallbackConfig() {
  const apiKey = process.env.FALLBACK_LLM_API_KEY || process.env.GROQ_API_KEY || '';
  if (!apiKey) return null;
  return {
    apiKey,
    baseUrl: (process.env.FALLBACK_LLM_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    model: process.env.FALLBACK_LLM_MODEL || DEFAULT_MODEL,
    name: process.env.FALLBACK_LLM_NAME || 'fallback',
  };
}

// ── Gemini request → OpenAI messages ──────────────────────────────────────────

function partsToText(parts) {
  return (parts || []).map((p) => {
    if (typeof p === 'string') return p;
    if (p.text != null) return p.text;
    if (p.inlineData || p.fileData) throw new FallbackUnsupportedError('images, audio or video');
    return '';
  }).join('');
}

function instructionText(si) {
  if (!si) return '';
  if (typeof si === 'string') return si;
  if (Array.isArray(si)) return partsToText(si);
  if (si.parts) return partsToText(si.parts);
  if (si.text) return si.text;
  return '';
}

/** Gemini schemas use "OBJECT"/"STRING"…; JSON Schema wants lowercase. */
function toJsonSchema(s) {
  if (Array.isArray(s)) return s.map(toJsonSchema);
  if (!s || typeof s !== 'object') return s;
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === 'type' && typeof v === 'string') out.type = v.toLowerCase();
    else if (k === 'nullable') continue;
    else out[k] = toJsonSchema(v);
  }
  return out;
}

function toOpenAiTools(tools) {
  const decls = (tools || []).flatMap((t) => t.functionDeclarations || []);
  if (!decls.length) return undefined;
  return decls.map((d) => ({
    type: 'function',
    function: { name: d.name, description: d.description || '', parameters: toJsonSchema(d.parameters || { type: 'object', properties: {} }) },
  }));
}

/** Normalises generateContent()'s three call shapes into { contents, generationConfig, systemInstruction }. */
function normaliseRequest(req) {
  if (typeof req === 'string') return { contents: [{ role: 'user', parts: [{ text: req }] }] };
  if (Array.isArray(req)) return { contents: [{ role: 'user', parts: req }] };
  return req || {};
}

function contentsToMessages(contents) {
  return (contents || []).map((c) => ({
    role: c.role === 'model' ? 'assistant' : 'user',
    content: partsToText(c.parts),
  }));
}

// ── OpenAI response → Gemini-shaped response ──────────────────────────────────

function wrapResponse(choice) {
  const msg = choice?.message || {};
  const calls = (msg.tool_calls || []).map((tc) => {
    let args = {};
    try { args = JSON.parse(tc.function?.arguments || '{}'); } catch { args = {}; }
    return { name: tc.function?.name, args, id: tc.id };
  });
  const text = msg.content || '';
  const parts = [...(text ? [{ text }] : []), ...calls.map((c) => ({ functionCall: { name: c.name, args: c.args } }))];
  return {
    response: {
      text: () => text,
      functionCalls: () => (calls.length ? calls.map(({ name, args }) => ({ name, args })) : undefined),
      candidates: [{ content: { role: 'model', parts }, finishReason: (choice?.finish_reason || 'stop').toUpperCase() }],
      _toolCalls: calls,
      _rawMessage: msg,
    },
  };
}

async function chatCompletion(cfg, body) {
  if (typeof fetch !== 'function') throw new Error('Fallback LLM needs Node 18+ (global fetch)');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const err = new Error(`[${cfg.name}] ${res.status} ${detail.slice(0, 300)}`);
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    return data.choices?.[0];
  } finally {
    clearTimeout(timer);
  }
}

function buildBody(cfg, modelParams, messages, generationConfig, tools) {
  const gc = { ...(modelParams.generationConfig || {}), ...(generationConfig || {}) };
  const sys = instructionText(modelParams.systemInstruction);
  const json = gc.responseMimeType === 'application/json';
  const all = [
    ...(sys || json ? [{ role: 'system', content: [sys, json ? 'Respond with valid JSON only.' : ''].filter(Boolean).join('\n\n') }] : []),
    ...messages,
  ];
  const body = { model: cfg.model, messages: all };
  if (gc.temperature != null) body.temperature = gc.temperature;
  if (gc.topP != null) body.top_p = gc.topP;
  if (gc.maxOutputTokens != null) body.max_tokens = gc.maxOutputTokens;
  if (json && !tools) body.response_format = { type: 'json_object' };
  if (tools) body.tools = tools;
  return body;
}

class FallbackChat {
  constructor(cfg, modelParams, params = {}) {
    this.cfg = cfg;
    this.modelParams = { ...modelParams, ...(params.systemInstruction ? { systemInstruction: params.systemInstruction } : {}) };
    this.generationConfig = params.generationConfig;
    this.tools = toOpenAiTools(params.tools || modelParams.tools);
    this.messages = contentsToMessages(params.history);
    this.pendingCalls = [];
  }

  async sendMessage(input) {
    const parts = typeof input === 'string' ? [{ text: input }] : Array.isArray(input) ? input : [input];
    const responses = parts.filter((p) => p && p.functionResponse);
    if (responses.length) {
      // Answer each tool call in order; match by name, fall back to position.
      const queue = [...this.pendingCalls];
      for (const p of responses) {
        const i = queue.findIndex((c) => c.name === p.functionResponse.name);
        const call = i >= 0 ? queue.splice(i, 1)[0] : queue.shift();
        this.messages.push({ role: 'tool', tool_call_id: call?.id || `call_${p.functionResponse.name}`, content: JSON.stringify(p.functionResponse.response ?? {}) });
      }
      this.pendingCalls = [];
    }
    const text = partsToText(parts.filter((p) => !(p && p.functionResponse)));
    if (text) this.messages.push({ role: 'user', content: text });

    const choice = await chatCompletion(this.cfg, buildBody(this.cfg, this.modelParams, this.messages, this.generationConfig, this.tools));
    const wrapped = wrapResponse(choice);
    const { _rawMessage: raw, _toolCalls: calls } = wrapped.response;
    this.messages.push({ role: 'assistant', content: raw.content || '', ...(raw.tool_calls ? { tool_calls: raw.tool_calls } : {}) });
    this.pendingCalls = calls;
    return wrapped;
  }
}

class FallbackModel {
  constructor(cfg, params = {}) {
    this.cfg = cfg;
    this.params = params;
  }

  async generateContent(req) {
    const r = normaliseRequest(req);
    const modelParams = { ...this.params, ...(r.systemInstruction ? { systemInstruction: r.systemInstruction } : {}) };
    const tools = toOpenAiTools(r.tools || this.params.tools);
    const choice = await chatCompletion(this.cfg, buildBody(this.cfg, modelParams, contentsToMessages(r.contents), r.generationConfig, tools));
    return wrapResponse(choice);
  }

  startChat(params) {
    return new FallbackChat(this.cfg, this.params, params);
  }

  async embedContent() { throw new FallbackUnsupportedError('embeddings'); }
  async batchEmbedContents() { throw new FallbackUnsupportedError('embeddings'); }
  async generateContentStream() { throw new FallbackUnsupportedError('streaming'); }
}

/** Drop-in for `new GoogleGenerativeAI(key)` inside executeWithFallback callbacks. */
class FallbackGenAI {
  constructor(cfg) { this.cfg = cfg; this.isFallback = true; }
  getGenerativeModel(params = {}) {
    // The caller's Gemini model name is ignored; the fallback provider's model is used.
    return new FallbackModel(this.cfg, params);
  }
}

module.exports = { fallbackConfig, FallbackGenAI, FallbackUnsupportedError, _internal: { toJsonSchema, normaliseRequest } };
