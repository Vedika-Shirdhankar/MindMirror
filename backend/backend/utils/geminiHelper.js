// utils/geminiHelper.js
// Centralized helper for executing Gemini API calls with automatic key pool rotation & 429 rate limit fallback.
// When every Gemini key is out of quota, text calls go to an OpenAI-compatible fallback
// (Groq by default — see utils/llmFallback.js) if FALLBACK_LLM_API_KEY / GROQ_API_KEY is set.

const { GoogleGenerativeAI } = require('@google/generative-ai');
const { fallbackConfig, FallbackGenAI, FallbackUnsupportedError } = require('./llmFallback');

/**
 * Returns an array of all available and non-empty Gemini API keys from environment variables.
 * NOTE: Gemini rate limits are per Google Cloud PROJECT, not per key — keys only add
 * capacity if each one comes from a different project.
 */
function getApiKeys() {
  return [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_FALLBACK_1,
    process.env.GEMINI_API_KEY_FALLBACK_2,
    process.env.GEMINI_API_KEY_FALLBACK_3,
  ].filter(Boolean);
}

const isRecoverable = (err) =>
  err.status === 429 ||
  err.status === 503 ||
  err.status === 500 ||
  err.status === 401 ||
  /quota|too many requests|rate limit|resource_exhausted|high demand|service unavailable|unauthenticated|invalid api key|fetch failed|timed out|timeout|aborted|econnreset|etimedout/i.test(err.message || '');

// After every Gemini key fails, skip Gemini for a while and go straight to the fallback,
// so users don't wait through all the failing keys on every request.
const COOLDOWN_MS = Number(process.env.GEMINI_COOLDOWN_MS) || 5 * 60 * 1000;
let geminiExhaustedUntil = 0;

async function tryFallback(apiCallback, geminiError) {
  const cfg = fallbackConfig();
  if (!cfg) throw geminiError;
  try {
    const result = await apiCallback(new FallbackGenAI(cfg), 'fallback');
    console.warn(`[GeminiHelper] Served by fallback model (${cfg.name}: ${cfg.model}).`);
    return result;
  } catch (err) {
    // Images, audio, embeddings… can't be served by the fallback → report the real Gemini problem.
    if (err instanceof FallbackUnsupportedError) throw geminiError || err;
    console.warn(`[GeminiHelper] Fallback model also failed: ${err.message}`);
    throw geminiError || err;
  }
}

/**
 * Executes a Gemini operation function `(genAI, key) => Promise<result>` across available API keys.
 * If a key hits 429 (Rate limit) or quota failure, it seamlessly attempts the next key in the pool,
 * and finally the fallback provider (when configured).
 *
 * @param {Function} apiCallback - Function accepting (genAI instance, apiKey)
 * @returns {Promise<any>}
 */
async function executeWithFallback(apiCallback) {
  const keys = getApiKeys();
  if (!keys.length) {
    if (fallbackConfig()) return tryFallback(apiCallback, new Error('No Gemini API key configured on server.'));
    throw new Error('No Gemini API key configured on server.');
  }

  if (Date.now() < geminiExhaustedUntil && fallbackConfig()) {
    try {
      return await tryFallback(apiCallback, null);
    } catch (err) {
      if (!(err instanceof FallbackUnsupportedError)) throw err;
      // Unsupported by the text-only fallback (for example, images) still gets a Gemini attempt.
    }
  }

  let lastError = null;

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    try {
      const genAI = new GoogleGenerativeAI(key);
      const result = await apiCallback(genAI, key);
      geminiExhaustedUntil = 0;
      return result;
    } catch (err) {
      lastError = err;
      if (!isRecoverable(err)) throw err;
      if (i < keys.length - 1) {
        console.warn(`[GeminiHelper] Key #${i + 1} failed (${err.status || err.message}). Waiting 800ms before switching to fallback key #${i + 2}...`);
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
    }
  }

  // Every Gemini key failed with a quota or availability error.
  if (fallbackConfig()) {
    geminiExhaustedUntil = Date.now() + COOLDOWN_MS;
    return tryFallback(apiCallback, lastError);
  }
  throw lastError;
}

function _resetFallbackState() { geminiExhaustedUntil = 0; }

module.exports = {
  getApiKeys,
  executeWithFallback,
  _resetFallbackState,
};
