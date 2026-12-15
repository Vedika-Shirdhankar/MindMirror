// tests/unit/thoughtMirror.test.js
const {
  NON_DIAGNOSTIC_DISCLAIMER,
  detectThoughtSafetyRisk,
  analyzeThoughtWithAI,
  reframeThoughtPerspectives,
  reflectThoughtGuidance,
  guideRegretRelease,
} = require('../../utils/thoughtMirrorAI');
const { encrypt, decrypt } = require('../../utils/encryption');

describe('ThoughtMirror AI & Safety Unit Tests', () => {
  const originalKeys = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_API_KEY_FALLBACK_1: process.env.GEMINI_API_KEY_FALLBACK_1,
    GEMINI_API_KEY_FALLBACK_2: process.env.GEMINI_API_KEY_FALLBACK_2,
    GEMINI_API_KEY_FALLBACK_3: process.env.GEMINI_API_KEY_FALLBACK_3,
  };

  afterEach(() => {
    Object.assign(process.env, originalKeys);
  });

  test('detectThoughtSafetyRisk flags explicit self-harm keywords', () => {
    const res = detectThoughtSafetyRisk('I feel hopeless and I want to die tonight');
    expect(res.isSafetyMode).toBe(true);
    expect(res.reason).toBe('keyword_signal');
  });

  test('detectThoughtSafetyRisk flags DistilBERT suicidal signal >= 0.50', () => {
    const res = detectThoughtSafetyRisk('Nothing feels worth trying anymore', {
      available: true,
      label: 'suicidal',
      confidence: 0.72,
    });
    expect(res.isSafetyMode).toBe(true);
    expect(res.reason).toBe('ml_signal');
  });

  test('detectThoughtSafetyRisk does NOT flag ordinary academic or career stress', () => {
    const res = detectThoughtSafetyRisk('I failed one examination. My career is over.', {
      available: true,
      label: 'anxiety',
      confidence: 0.89,
    });
    expect(res.isSafetyMode).toBe(false);
    expect(res.reason).toBeNull();
  });

  test('analyzeThoughtWithAI provides grounded fallback structure without API keys', async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY_FALLBACK_1;
    delete process.env.GEMINI_API_KEY_FALLBACK_2;
    delete process.env.GEMINI_API_KEY_FALLBACK_3;

    const result = await analyzeThoughtWithAI(
      'I wasted my entire semester. I have ruined everything.',
      'reframe'
    );

    expect(result.perspectives).toBeDefined();
    expect(result.perspectives.understanding).toBeTruthy();
    expect(result.perspectives.realityCheck).toBeTruthy();
    expect(result.perspectives.compassion).toBeTruthy();
    expect(result.perspectives.newPerspective).toBeTruthy();
    expect(result.thoughtDetective.disclaimer).toBe(NON_DIAGNOSTIC_DISCLAIMER);
    expect(Array.isArray(result.thoughtDetective.patterns)).toBe(true);
    expect(Array.isArray(result.factVsFear.pairs)).toBe(true);
    expect(result.factVsFear.balancedInterpretation).toBeTruthy();
  });

  test('reframeThoughtPerspectives and reflectThoughtGuidance return non-empty fallback content', async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY_FALLBACK_1;
    delete process.env.GEMINI_API_KEY_FALLBACK_2;
    delete process.env.GEMINI_API_KEY_FALLBACK_3;

    const reframed = await reframeThoughtPerspectives('Everyone is doing better than me.', 'understand');
    expect(reframed.perspectives.newPerspective).toBeTruthy();

    const friendPromptOnly = await reflectThoughtGuidance({
      thought: 'I feel like a failure.',
      type: 'friend',
      userResponse: '',
    });
    expect(friendPromptOnly.prompt).toContain('closest friend');
    expect(friendPromptOnly.takeaway).toContain('same understanding');

    const friendWithReply = await reflectThoughtGuidance({
      thought: 'I feel like a failure.',
      type: 'friend',
      userResponse: 'I would tell them one bad day does not erase their effort.',
    });
    expect(friendWithReply.insight).toBeTruthy();
  });

  test('guideRegretRelease separates changeable, learnable, and outside control items', async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY_FALLBACK_1;
    delete process.env.GEMINI_API_KEY_FALLBACK_2;
    delete process.env.GEMINI_API_KEY_FALLBACK_3;

    const release = await guideRegretRelease({
      whatHappened: 'I froze during my technical interview.',
      holdingOnTo: 'I keep replaying the question I missed.',
    });

    expect(release.canChange.length).toBeGreaterThan(0);
    expect(release.canLearn.length).toBeGreaterThan(0);
    expect(release.outsideControl.length).toBeGreaterThan(0);
    expect(release.releaseQuestion).toContain('revisiting');
  });

  test('Thought text encryption roundtrip works for ThoughtMirror fields', () => {
    const thought = 'I wasted my entire semester. I have ruined everything.';
    const enc = encrypt(thought);
    expect(enc.startsWith('enc:v1:')).toBe(true);
    expect(decrypt(enc)).toBe(thought);
  });
});
