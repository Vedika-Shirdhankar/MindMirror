// tests/unit/dayframe/template.test.js
const {
  normalizeExtraction, normalizeStructuredContent, structuredToJournalText,
  cleanIsoDate, isContentEmpty, countAllMarkers, isoToJournalDate, journalDateToIso,
} = require('../../../utils/dayframeTemplate');

describe('DayFrame template — extraction normalisation', () => {
  const nested = {
    isJournalPage: true,
    templateDetected: true,
    date: { asWritten: '14 Dec 2026', iso: '2026-12-14' },
    sections: {
      highlights: { text: 'Presented my project.\n\nWent for a walk.', confidence: 'high' },
      activities: { items: ['- studying', '2. gym', ''], confidence: 'high' },
      emotionalCheckIn: { morning: 'tired', afternoon: '', evening: 'calm', overall: 'okay', confidence: 'medium' },
      dayRating: { value: 4, confidence: 'high' },
      positiveMoments: { text: 'Coffee with [unreadable]', confidence: 'high' },
      challenges: { text: '', confidence: 'empty' },
      gratitude: { items: ['mom', 'sunlight', 'my [?dog?]'] },
      learnings: { text: '[unreadable] [unreadable] [unreadable] about recursion', confidence: 'high' },
    },
    fullTranscription: 'raw transcription',
    uncertain: [{ section: 'gratitude', text: 'dog', reason: 'smudged' }, { section: 'bogus', text: 'x', reason: '' }],
  };

  test('maps nested Gemini output to the structured schema', () => {
    const r = normalizeExtraction(nested);
    expect(r.structuredContent.date).toBe('2026-12-14');
    expect(r.structuredContent.highlights).toBe('Presented my project.\n\nWent for a walk.'); // paragraphs preserved
    expect(r.structuredContent.activities).toEqual(['studying', 'gym']);                      // bullets stripped, blanks dropped
    expect(r.structuredContent.emotionalCheckIn).toEqual({ morning: 'tired', afternoon: '', evening: 'calm', overall: 'okay' });
    expect(r.structuredContent.dayRating).toBe(4);
    expect(r.structuredContent.gratitude).toEqual(['mom', 'sunlight', 'my [?dog?]']);
    expect(r.extractedText).toBe('raw transcription');
    expect(r.meta.dateAsWritten).toBe('14 Dec 2026');
  });

  test('empty sections stay empty — nothing is invented', () => {
    const r = normalizeExtraction(nested);
    expect(r.structuredContent.challenges).toBe('');
    expect(r.structuredContent.tomorrowGoals).toBe('');
    expect(r.structuredContent.futureSelfNote).toBe('');
    expect(r.extractionConfidence.sections.challenges).toBe('empty');
    expect(r.extractionConfidence.sections.futureSelfNote).toBe('empty');
  });

  test('unreadable markers downgrade confidence', () => {
    const r = normalizeExtraction(nested);
    expect(r.extractionConfidence.sections.positiveMoments).toBe('medium'); // 1 marker → high becomes medium
    expect(r.extractionConfidence.sections.learnings).toBe('low');          // 3+ markers → low
    expect(countAllMarkers(r.structuredContent)).toEqual({ unreadable: 4, uncertain: 1, total: 5 });
  });

  test('uncertain list keeps only known section keys', () => {
    const r = normalizeExtraction(nested);
    expect(r.uncertainSegments).toHaveLength(2);
    expect(r.uncertainSegments[1].section).toBe('unknown');
  });

  test('tolerates flat output and junk values', () => {
    const r = normalizeExtraction({ highlights: 'A good day', gratitude: 'one\ntwo', dayRating: 9, date: 'yesterday' });
    expect(r.structuredContent.highlights).toBe('A good day');
    expect(r.structuredContent.gratitude).toEqual(['one', 'two']);
    expect(r.structuredContent.dayRating).toBeNull();  // out of 1–5 range
    expect(r.structuredContent.date).toBe('');         // not ISO → not guessed
  });

  test('non-object input yields an empty, valid structure', () => {
    const r = normalizeExtraction(null);
    expect(isContentEmpty(r.structuredContent)).toBe(true);
    expect(r.extractionConfidence.overall).toBe('empty');
  });

  test('unwraps array JSON, string emotionalCheckIn, N/5 ratings, and falls back to fullTranscription', () => {
    const arrWrapped = normalizeExtraction([{
      sections: {
        emotionalCheckIn: 'Calmer after a walk',
        dayRating: '4/5',
      },
    }]);
    expect(arrWrapped.structuredContent.emotionalCheckIn.overall).toBe('Calmer after a walk');
    expect(arrWrapped.structuredContent.dayRating).toBe(4);

    const textOnly = normalizeExtraction({ fullTranscription: 'Freehand paragraph with no sections' });
    expect(textOnly.structuredContent.additionalText).toBe('Freehand paragraph with no sections');
  });
});

describe('DayFrame template — dates', () => {
  const now = new Date('2026-12-15T06:00:00Z');
  test('accepts valid past dates', () => expect(cleanIsoDate('2026-12-14', now)).toBe('2026-12-14'));
  test('rejects impossible dates', () => expect(cleanIsoDate('2026-02-30', now)).toBe(''));
  test('rejects future dates', () => expect(cleanIsoDate('2027-01-10', now)).toBe(''));
  test('rejects ambiguous formats', () => expect(cleanIsoDate('03/04/2026', now)).toBe(''));
  test('journal dates are stored at noon UTC and round-trip', () => {
    const d = isoToJournalDate('2026-12-14');
    expect(d.toISOString()).toBe('2026-12-14T12:00:00.000Z');
    expect(journalDateToIso(d)).toBe('2026-12-14');
  });
});

describe('DayFrame template — journal text for the AI pipeline', () => {
  test('includes only written sections, with headings', () => {
    const content = normalizeStructuredContent({
      highlights: 'Exam went fine',
      emotionalCheckIn: { morning: 'nervous', overall: 'relieved' },
      gratitude: ['friends'],
    });
    const text = structuredToJournalText(content);
    expect(text).toContain("Today's Highlights:\nExam went fine");
    expect(text).toContain('Emotional Check-in:\nMorning: nervous\nOverall: relieved');
    expect(text).toContain('Gratitude:\n- friends');
    expect(text).not.toContain('Something That Was Difficult');
    expect(text).not.toContain('Afternoon');
  });

  test('user-supplied content is sanitised and unknown keys dropped', () => {
    const c = normalizeStructuredContent({ highlights: '  hi  ', $where: 'x', activities: 'a\nb', dayRating: '3' });
    expect(c.highlights).toBe('hi');
    expect(c.activities).toEqual(['a', 'b']);
    expect(c.dayRating).toBe(3);
    expect(c.$where).toBeUndefined();
  });
});
