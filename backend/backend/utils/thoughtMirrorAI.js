// utils/thoughtMirrorAI.js
// AI & Safety Engine for MindMirror — ThoughtMirror.
// Guardrails: never forces toxic positivity, never invalidates pain, never diagnoses,
// and gates high-risk/self-harm thoughts to verified crisis support before reframing.

const config = require('../config');
const { executeWithFallback, getApiKeys } = require('./geminiHelper');

const SELF_HARM_REGEX = /\b(kill myself|end my life|want to die|suicid(e|al)|hurt myself|self[- ]?harm|no reason to live|better off dead|end it all)\b/i;

const NON_DIAGNOSTIC_DISCLAIMER =
  'These are possible thinking patterns to gently explore — not a clinical or medical diagnosis.';

const MODE_GUIDANCE = {
  understand:
    'The user selected UNDERSTAND mode ("Help me understand why I am thinking this"). Focus on surfacing underlying emotional needs, core fears, and patterns with gentle clarity—without rushing to fix or cheerlead.',
  reframe:
    'The user selected REFRAME mode ("Help me look at this differently"). Offer grounded, compassionate, realistic alternative lenses while honoring why the thought feels heavy.',
  release:
    'The user selected RELEASE mode ("Help me process something I cannot change"). Help separate what is changeable from what is outside control, and support gentle letting go without dismissing regret.',
};

/**
 * Checks whether the thought contains acute self-harm / crisis signals from either
 * text patterns or DistilBERT classification.
 */
function detectThoughtSafetyRisk(text, mlResult = null) {
  const regexMatch = typeof text === 'string' && SELF_HARM_REGEX.test(text);
  const mlSuicidal =
    mlResult?.available &&
    mlResult.label === 'suicidal' &&
    Number(mlResult.confidence || 0) >= 0.5;

  return {
    isSafetyMode: Boolean(regexMatch || mlSuicidal),
    reason: regexMatch ? 'keyword_signal' : mlSuicidal ? 'ml_signal' : null,
  };
}

function buildSupportContext(supportPreferences = {}) {
  if (!supportPreferences || typeof supportPreferences !== 'object') return '';
  const parts = [];

  if (supportPreferences.spiritualContentInclusion === 'no') {
    parts.push('- Strictly DO NOT include spiritual, religious, or faith-based framing.');
  } else if (supportPreferences.spiritualContentInclusion === 'only_when_asked') {
    parts.push('- Include spiritual references ONLY if the user explicitly mentions faith or prayer.');
  } else if (supportPreferences.spiritualContentInclusion === 'yes') {
    parts.push('- The user is open to gentle spiritual grounding if genuinely relevant.');
  }

  if (supportPreferences.sourcesOfHope?.length) {
    const list = supportPreferences.sourcesOfHope.join(', ') +
      (supportPreferences.customSourcesOfHope ? `, ${supportPreferences.customSourcesOfHope}` : '');
    parts.push(`- User sources of meaning/hope: ${list}.`);
  }

  if (supportPreferences.personalValues) {
    parts.push(`- User personal values: "${supportPreferences.personalValues}".`);
  }

  return parts.length ? `\nUSER BOUNDARIES & PREFERENCES:\n${parts.join('\n')}` : '';
}

async function callGeminiJSON(systemInstruction, userPrompt, temperature = 0.35) {
  if (getApiKeys().length === 0) {
    return null;
  }

  const candidateModels = [...new Set([
    config.gemini.model,
    'gemini-2.5-flash',
    'gemini-2.0-flash',
  ].filter(Boolean))];

  let lastErr = null;
  for (const modelName of candidateModels) {
    try {
      const rawText = await executeWithFallback(async (genAI) => {
        const model = genAI.getGenerativeModel({
          model: modelName,
          systemInstruction,
        });
        const result = await model.generateContent({
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature,
          },
        });
        return result.response.text();
      });

      const cleaned = rawText.replace(/```json|```/g, '').trim();
      return JSON.parse(cleaned);
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr || new Error('All Gemini models failed.');
}

function safeStr(val, maxLen = 400, fallback = '') {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function safeStrArray(arr, maxItems = 5, maxLen = 200) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map(item => safeStr(String(item || ''), maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function sanitizePerspectives(raw = {}) {
  return {
    understanding: safeStr(
      raw.understanding,
      360,
      'It makes sense that this thought feels heavy right now—when something matters deeply to you, setbacks hurt.'
    ),
    realityCheck: safeStr(
      raw.realityCheck,
      360,
      'One difficult moment or chapter does not erase your capacity to adapt and learn from here.'
    ),
    compassion: safeStr(
      raw.compassion,
      360,
      'You were carrying real pressure while navigating this. You deserve patience and understanding, not harshness.'
    ),
    newPerspective: safeStr(
      raw.newPerspective,
      360,
      'This has been painful, and it does not have to define every step that comes next.'
    ),
  };
}

function buildFallbackAnalysis(thought) {
  return {
    perspectives: sanitizePerspectives({}),
    thoughtDetective: {
      patterns: [
        'All-or-nothing thinking',
        'Overgeneralizing from one painful moment',
        'Emotional reasoning',
      ],
      reflectiveQuestion:
        'If you zoomed out slightly from today’s emotion, what part of this situation is still open to change or care?',
      disclaimer: NON_DIAGNOSTIC_DISCLAIMER,
    },
    factVsFear: {
      pairs: [
        {
          fact: 'A difficult situation or disappointment happened.',
          fear: 'Everything ahead is permanently ruined.',
        },
        {
          fact: 'I am feeling overwhelmed or discouraged right now.',
          fear: 'I will always feel this way and cannot recover.',
        },
      ],
      balancedInterpretation:
        'The disappointment is real, and it hurts—yet one painful event is a single data point, not the whole story of what you can build next.',
    },
    oneYearQuestion:
      'Imagine yourself one year from now. How might you look back at this situation with a little more distance and kindness?',
    source: 'fallback',
    thoughtPreview: safeStr(thought, 120),
  };
}

/**
 * Generates Thought Transformation Room (4 perspectives), Thought Detective,
 * Fact vs Fear, and 1-year reflection prompt in one structured pass.
 */
async function analyzeThoughtWithAI(
  thought,
  mode = 'reframe',
  mlResult = null,
  language = 'en',
  supportPreferences = {}
) {
  const normalizedMode = MODE_GUIDANCE[mode] ? mode : 'reframe';
  const mlHint = mlResult?.available
    ? `DistilBERT language pattern signal (for tone awareness only, NOT a diagnosis): "${mlResult.label}" (${Math.round((mlResult.confidence || 0) * 100)}%).`
    : '';

  const systemInstruction = `You are ThoughtMirror, an emotionally grounded, CBT-informed reflection guide inside MindMirror.
User's preferred language: ${language}. Write all free-text fields in ${language}.

CORE ETHICAL RULES:
1. NEVER force positive thinking or toxic optimism ("just be happy", "everything happens for a reason").
2. NEVER invalidate genuine pain, grief, fear, or disappointment.
3. NEVER diagnose, label disorders, or sound clinical. Thought Detective items are strictly "possible thinking patterns", never diagnoses.
4. Help the user move gently from "This is all I can think about" to "Maybe there is another way to understand this."
5. ${MODE_GUIDANCE[normalizedMode]}
${mlHint}
${buildSupportContext(supportPreferences)}

Return ONLY a valid JSON object matching this exact structure:
{
  "perspectives": {
    "understanding": "1-2 sentences validating why the user feels this way without exaggerating or fixing.",
    "realityCheck": "1-2 sentences gently separating the present event from permanent or global conclusions.",
    "compassion": "1-2 warm sentences offering self-kindness for what they were carrying.",
    "newPerspective": "1-2 balanced, believable sentences in first-person or second-person that give breathing room."
  },
  "thoughtDetective": {
    "patterns": ["2 to 4 possible cognitive patterns written simply in plain human language, e.g. 'All-or-nothing thinking', 'Comparison with others', 'Ignoring personal progress'"],
    "reflectiveQuestion": "One thoughtful, non-judgmental question helping the user examine what is underneath the thought."
  },
  "factVsFear": {
    "pairs": [
      { "fact": "Observable fact without mind-reading or catastrophizing", "fear": "The catastrophic or anxious leap attached to it" },
      { "fact": "Another grounded fact from the thought", "fear": "The underlying fear behind it" }
    ],
    "balancedInterpretation": "1-2 sentences uniting the real facts with a realistic, compassionate outlook."
  },
  "oneYearQuestion": "A personalized prompt asking how they might view this moment one year from now."
}`;

  try {
    const parsed = await callGeminiJSON(
      systemInstruction,
      `USER THOUGHT:\n"${thought.trim()}"`,
      0.35
    );
    if (!parsed) return buildFallbackAnalysis(thought);

    const rawPairs = Array.isArray(parsed.factVsFear?.pairs) ? parsed.factVsFear.pairs : [];
    const pairs = rawPairs
      .filter(p => p && (p.fact || p.fear))
      .slice(0, 4)
      .map(p => ({
        fact: safeStr(p.fact, 240),
        fear: safeStr(p.fear, 240),
      }));

    return {
      perspectives: sanitizePerspectives(parsed.perspectives || {}),
      thoughtDetective: {
        patterns: safeStrArray(parsed.thoughtDetective?.patterns, 4, 120),
        reflectiveQuestion: safeStr(
          parsed.thoughtDetective?.reflectiveQuestion,
          280,
          'What part of this feels most certain, and what part is an assumption born from stress?'
        ),
        disclaimer: NON_DIAGNOSTIC_DISCLAIMER,
      },
      factVsFear: {
        pairs: pairs.length ? pairs : buildFallbackAnalysis(thought).factVsFear.pairs,
        balancedInterpretation: safeStr(
          parsed.factVsFear?.balancedInterpretation,
          360,
          buildFallbackAnalysis(thought).factVsFear.balancedInterpretation
        ),
      },
      oneYearQuestion: safeStr(
        parsed.oneYearQuestion,
        280,
        'Imagine yourself one year from now. How might you look back at this situation?'
      ),
      source: 'gemini',
    };
  } catch (err) {
    return {
      ...buildFallbackAnalysis(thought),
      aiWarning: err.message,
    };
  }
}

/**
 * Generates alternative perspectives when the user wants another angle.
 */
async function reframeThoughtPerspectives(
  thought,
  mode = 'reframe',
  focus = '',
  language = 'en',
  supportPreferences = {}
) {
  const normalizedMode = MODE_GUIDANCE[mode] ? mode : 'reframe';
  const systemInstruction = `You are ThoughtMirror. Generate fresh, grounded, non-toxic-positivity perspectives for a difficult thought.
Language: ${language}.
${MODE_GUIDANCE[normalizedMode]}
${buildSupportContext(supportPreferences)}

Return ONLY valid JSON:
{
  "perspectives": {
    "understanding": "...",
    "realityCheck": "...",
    "compassion": "...",
    "newPerspective": "..."
  }
}`;

  const prompt = `USER THOUGHT: "${thought.trim()}"${focus ? `\nUSER REQUESTED ANGLE/FOCUS: "${focus.trim()}"` : ''}`;

  try {
    const parsed = await callGeminiJSON(systemInstruction, prompt, 0.55);
    if (!parsed) {
      return { perspectives: sanitizePerspectives({}), source: 'fallback' };
    }
    return {
      perspectives: sanitizePerspectives(parsed.perspectives || parsed),
      source: 'gemini',
    };
  } catch (err) {
    return {
      perspectives: sanitizePerspectives({}),
      source: 'fallback',
      aiWarning: err.message,
    };
  }
}

/**
 * Guides interactive reflections:
 * - friend: "What Would You Tell Someone Else?"
 * - future: "The Future Perspective (1 Year From Now)"
 * - detective: Deeper question on a thinking pattern
 */
async function reflectThoughtGuidance(
  { thought, type = 'friend', userResponse = '' },
  language = 'en',
  supportPreferences = {}
) {
  const basePrompt =
    type === 'friend'
      ? 'Imagine your closest friend came to you and said this exact thought. What would you tell them?'
      : type === 'future'
        ? 'Imagine yourself one year from now looking back at today. What might your future self want you to remember?'
        : 'What underlying fear or unmet need might this thought be trying to protect you from?';

  if (!userResponse?.trim()) {
    return {
      type,
      prompt: basePrompt,
      insight: '',
      takeaway: type === 'friend' ? 'Give yourself the same understanding you give others.' : '',
      source: 'prompt',
    };
  }

  const systemInstruction = `You are ThoughtMirror. Language: ${language}.
Help the user notice the gentle contrast or wisdom in their own reflection without sounding preachy or artificially cheerful.
${buildSupportContext(supportPreferences)}

Return ONLY valid JSON:
{
  "insight": "2-3 warm sentences highlighting the compassion or perspective the user just showed (e.g., contrasting how kindly they spoke to a friend vs. how harshly they spoke to themselves).",
  "takeaway": "One short memorable takeaway sentence."
}`;

  const prompt = `ORIGINAL THOUGHT: "${thought.trim()}"\nEXERCISE TYPE: ${type}\nUSER'S REFLECTION: "${userResponse.trim()}"`;

  try {
    const parsed = await callGeminiJSON(systemInstruction, prompt, 0.35);
    if (!parsed) {
      return {
        type,
        prompt: basePrompt,
        insight:
          type === 'friend'
            ? 'Notice how naturally warmth and fairness showed up when you pictured someone you care about. You deserve that same steadiness too.'
            : 'Stepping even slightly outside the immediate moment opens space for growth alongside the hurt.',
        takeaway:
          type === 'friend'
            ? 'Give yourself the same understanding you give others.'
            : 'This moment is part of your story, not the whole of it.',
        source: 'fallback',
      };
    }

    return {
      type,
      prompt: basePrompt,
      insight: safeStr(parsed.insight, 450),
      takeaway: safeStr(
        parsed.takeaway,
        220,
        type === 'friend' ? 'Give yourself the same understanding you give others.' : ''
      ),
      source: 'gemini',
    };
  } catch (err) {
    return {
      type,
      prompt: basePrompt,
      insight:
        'Look closely at the kindness in your own words—you already know how to offer perspective when the pressure isn’t aimed inward.',
      takeaway: 'Give yourself the same understanding you give others.',
      source: 'fallback',
      aiWarning: err.message,
    };
  }
}

/**
 * Guides "The Regret Release Button":
 * Separates what can still be changed, what can be learned, and what is outside control.
 */
async function guideRegretRelease(
  { whatHappened, holdingOnTo },
  language = 'en',
  supportPreferences = {}
) {
  const defaultResult = {
    canChange: ['How I respond and care for myself from today onward'],
    canLearn: ['What this experience showed me about my boundaries, habits, or needs'],
    outsideControl: ['What already happened in the past and cannot be rewritten'],
    releaseQuestion:
      'Is there anything left to do about this situation, or is it time to stop revisiting it?',
    gentleClosing:
      'Releasing regret does not mean pretending it did not matter—it means choosing not to carry it into every tomorrow.',
    source: 'fallback',
  };

  const systemInstruction = `You are ThoughtMirror guiding "The Regret Release" reflection for past events.
Language: ${language}.
Never dismiss the user's regret or force fake silver linings. Gently distinguish between what can still be changed, what can be learned, and what is outside their control.
${buildSupportContext(supportPreferences)}

Return ONLY valid JSON:
{
  "canChange": ["1-2 concrete things that can still be influenced going forward"],
  "canLearn": ["1-2 honest insights or lessons without self-blame"],
  "outsideControl": ["1-2 aspects of the past event or others' reactions that cannot be altered"],
  "releaseQuestion": "Is there anything left to do about this situation, or is it time to stop revisiting it?",
  "gentleClosing": "1 calm, compassionate sentence about setting this down."
}`;

  const prompt = `WHAT HAPPENED:\n"${whatHappened.trim()}"\n\nWHAT I AM STILL HOLDING ON TO:\n"${(holdingOnTo || '').trim() || 'Still replaying how it turned out.'}"`;

  try {
    const parsed = await callGeminiJSON(systemInstruction, prompt, 0.3);
    if (!parsed) return defaultResult;

    const canChange = safeStrArray(parsed.canChange, 3, 200);
    const canLearn = safeStrArray(parsed.canLearn, 3, 200);
    const outsideControl = safeStrArray(parsed.outsideControl, 3, 200);

    return {
      canChange: canChange.length ? canChange : defaultResult.canChange,
      canLearn: canLearn.length ? canLearn : defaultResult.canLearn,
      outsideControl: outsideControl.length ? outsideControl : defaultResult.outsideControl,
      releaseQuestion: safeStr(
        parsed.releaseQuestion,
        240,
        defaultResult.releaseQuestion
      ),
      gentleClosing: safeStr(parsed.gentleClosing, 260, defaultResult.gentleClosing),
      source: 'gemini',
    };
  } catch (err) {
    return {
      ...defaultResult,
      aiWarning: err.message,
    };
  }
}

module.exports = {
  NON_DIAGNOSTIC_DISCLAIMER,
  detectThoughtSafetyRisk,
  analyzeThoughtWithAI,
  reframeThoughtPerspectives,
  reflectThoughtGuidance,
  guideRegretRelease,
};
