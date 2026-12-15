// services/dayframeExtractionService.js
// Handwriting recognition for DayFrame pages via Gemini Vision.
// Reuses the shared Gemini client + key-rotation helper (utils/geminiHelper.js) —
// no second Gemini integration is created.

const { executeWithFallback } = require('../utils/geminiHelper');
const config = require('../config');
const { normalizeExtraction } = require('../utils/dayframeTemplate');

const VISION_MODEL = process.env.GEMINI_VISION_MODEL || 'gemini-2.5-flash';
const VISION_FALLBACK_MODELS = [...new Set([VISION_MODEL, 'gemini-2.5-flash', 'gemini-2.0-flash', config.gemini.model].filter(Boolean))];
const EXTRACTION_TIMEOUT_MS = 45000;

function buildExtractionPrompt({ pageCount, todayIso }) {
  return `You are a careful handwriting transcription engine for "DayFrame", a private daily journal.
You will receive ${pageCount} image(s) or PDF page(s) of ONE handwritten journal entry, in page order.
Today's date (for context only — NEVER use it as the journal date): ${todayIso}.

The entry usually follows the DayFrame template with these numbered sections:
 1. Today's Highlights — What happened today?          -> "highlights"
 2. Activities — What did I spend my time doing?        -> "activities" (list of items)
 3. Emotional Check-in — How did I feel today?          -> "emotionalCheckIn" with Morning / Afternoon / Evening / Overall lines,
    plus an optional circled "Today overall: 1 2 3 4 5" scale -> "dayRating"
 4. Something That Made Me Happy                        -> "positiveMoments"
 5. Something That Was Difficult                        -> "challenges"
 6. What I Learned Today                                -> "learnings"
 7. Gratitude — Three things I'm grateful for           -> "gratitude" (list of items)
 8. Tomorrow's Goals                                     -> "tomorrowGoals"
 9. A Note to My Future Self                             -> "futureSelfNote"
The page may also be free-form (no template). For a free-form page, organise each written sentence or list item into the ONE best-fitting DayFrame section below, while preserving the person's exact wording:
  - events, notable moments, or small wins -> "highlights"
  - things the person did -> "activities"
  - explicitly stated feelings or mood -> "emotionalCheckIn.overall" (or morning / afternoon / evening when the writer says which period)
  - something enjoyable, encouraging, or that made the person happy -> "positiveMoments"
  - an explicitly stated difficulty -> "challenges"
  - a takeaway, insight, or reminder -> "learnings"
  - explicit thanks / appreciation -> "gratitude"
  - plans or intentions for tomorrow -> "tomorrowGoals"
  - a direct message addressed to their future self -> "futureSelfNote"
Use "additionalText" ONLY for text that genuinely fits none of those sections. Keep each sentence intact — do not split one sentence across two sections, duplicate a sentence across sections, invent headings, infer feelings, or rewrite/summarise the text. Set "templateDetected" to false for a free-form page.

STRICT RULES
- Transcribe ONLY what is handwritten by the person. Do not transcribe the printed template headings or prompts.
- Never invent, complete, summarise, correct the meaning of, or "improve" the text. Fix nothing except obvious line-wrap hyphenation.
- Preserve paragraph breaks with "\\n\\n" and line breaks inside lists as separate items.
- If a word or phrase is unreadable, write [unreadable] in its place. If you can read it but are unsure, write your best guess as [?guess?].
- If a section is blank, return an empty string / empty list and confidence "empty". Do not fill it.
- Emotions: record ONLY feelings the person explicitly wrote. NEVER infer emotions from handwriting style, pressure, neatness, crossings-out, or any visual cue.
- dayRating: only if exactly one number 1–5 is clearly circled/marked on the scale; otherwise null.
- Date: copy the date exactly as written in "asWritten". Fill "iso" (YYYY-MM-DD) ONLY if the written date is complete and unambiguous;
  if the year is missing, or day/month order is ambiguous (e.g. 03/04), leave "iso" empty. If no date is written, both are empty.
- Confidence per section: "high" (clearly legible), "medium" (some guesses), "low" (largely hard to read), "empty" (blank).
- List every unreadable or uncertain portion in "uncertain" with the section key, the text as you rendered it, and a short reason.
- If the images are not a handwritten journal page at all, set "isJournalPage": false and leave sections empty.

Return ONLY valid JSON (no markdown) in exactly this shape:
{
  "isJournalPage": true,
  "templateDetected": true,
  "date": { "asWritten": "", "iso": "" },
  "sections": {
    "highlights":       { "text": "", "confidence": "empty" },
    "activities":       { "items": [], "confidence": "empty" },
    "emotionalCheckIn": { "morning": "", "afternoon": "", "evening": "", "overall": "", "confidence": "empty" },
    "dayRating":        { "value": null, "confidence": "empty" },
    "positiveMoments":  { "text": "", "confidence": "empty" },
    "challenges":       { "text": "", "confidence": "empty" },
    "learnings":        { "text": "", "confidence": "empty" },
    "gratitude":        { "items": [], "confidence": "empty" },
    "tomorrowGoals":    { "text": "", "confidence": "empty" },
    "futureSelfNote":   { "text": "", "confidence": "empty" },
    "additionalText":   { "text": "", "confidence": "empty" }
  },
  "fullTranscription": "",
  "uncertain": [ { "section": "", "text": "", "reason": "" } ],
  "notes": ""
}`;
}

function parseJsonLoose(text) {
  const cleaned = String(text || '').replace(/```json|```/g, '').trim();
  const unwrap = (v) => (Array.isArray(v) ? v[0] : v);
  try {
    return unwrap(JSON.parse(cleaned));
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return unwrap(JSON.parse(cleaned.slice(start, end + 1)));
    throw new Error('Handwriting recognition returned an unexpected format.');
  }
}

function isRetryableModelError(err) {
  return (
    err?.status === 429 ||
    err?.status === 503 ||
    err?.status === 500 ||
    err?.status === 404 ||
    /quota|rate limit|high demand|service unavailable|not found|fetch failed|timed out|timeout|aborted/i.test(err?.message || '')
  );
}

/**
 * @param {{buffer: Buffer, mimeType: string}[]} pages
 * @returns {Promise<ReturnType<typeof normalizeExtraction> & {model: string}>}
 */
async function extractHandwriting(pages, { now = new Date() } = {}) {
  if (!Array.isArray(pages) || !pages.length) throw new Error('No pages to process.');

  const prompt = buildExtractionPrompt({ pageCount: pages.length, todayIso: now.toISOString().slice(0, 10) });
  const parts = [
    { text: prompt },
    ...pages.flatMap((p, i) => [
      { text: `Page ${i + 1} of ${pages.length}:` },
      { inlineData: { mimeType: p.mimeType, data: p.buffer.toString('base64') } },
    ]),
  ];

  let raw = null;
  let usedModel = VISION_MODEL;
  let lastErr = null;
  for (let i = 0; i < VISION_FALLBACK_MODELS.length; i++) {
    const candidate = VISION_FALLBACK_MODELS[i];
    try {
      raw = await executeWithFallback(async (genAI) => {
        const model = genAI.getGenerativeModel({ model: candidate }, { timeout: EXTRACTION_TIMEOUT_MS });
        const result = await model.generateContent(
          {
            contents: [{ role: 'user', parts }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0 },
          },
          { timeout: EXTRACTION_TIMEOUT_MS }
        );
        return result.response.text();
      });
      usedModel = candidate;
      break;
    } catch (err) {
      lastErr = err;
      if (!isRetryableModelError(err) || i === VISION_FALLBACK_MODELS.length - 1) throw err;
    }
  }
  if (raw == null) throw lastErr || new Error('Handwriting recognition failed.');

  const parsed = parseJsonLoose(raw);
  return { ...normalizeExtraction(parsed), model: usedModel };
}

module.exports = { extractHandwriting, buildExtractionPrompt, parseJsonLoose, VISION_MODEL };
