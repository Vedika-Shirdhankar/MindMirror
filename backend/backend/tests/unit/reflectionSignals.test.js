const { analyzeReflectionSignals } = require('../../utils/reflectionSignals');

describe('analyzeReflectionSignals', () => {
  it('returns explainable emotion and sentiment signals', () => {
    const result = analyzeReflectionSignals('I feel overwhelmed by deadlines, but I am hopeful things will get better.');
    expect(result.sentiment).toBe('mixed');
    expect(result.emotions).toEqual(expect.arrayContaining([
      expect.objectContaining({ emotion: 'overwhelm' }),
      expect.objectContaining({ emotion: 'hope' }),
    ]));
    expect(result.matched_phrases).toEqual(expect.arrayContaining([
      expect.objectContaining({ phrase: 'overwhelmed' }),
    ]));
  });

  it('returns neutral output for text without known language signals', () => {
    expect(analyzeReflectionSignals('I went to class today.')).toMatchObject({
      sentiment: 'neutral', emotions: [], matched_phrases: [],
    });
  });
});
