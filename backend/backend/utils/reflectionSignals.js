// Lightweight, explainable language signals used alongside—not instead of—the
// DistilBERT and Gemini analysis. These are reflection aids, never diagnoses.

const SIGNAL_LEXICON = {
  joy: ['happy', 'joy', 'excited', 'grateful', 'thankful', 'proud', 'relieved', 'love'],
  sadness: ['sad', 'down', 'crying', 'lonely', 'hurt', 'empty', 'grief', 'miss'],
  anger: ['angry', 'mad', 'furious', 'annoyed', 'frustrated', 'irritated'],
  fear: ['afraid', 'scared', 'fear', 'terrified', 'panic'],
  anxiety: ['anxious', 'worried', 'worry', 'nervous', 'overthinking', 'what if', 'uneasy'],
  overwhelm: ['overwhelmed', 'too much', 'can\'t cope', 'cannot cope', 'pressure', 'stressed', 'stress'],
  calm: ['calm', 'peaceful', 'relaxed', 'settled', 'grounded', 'at ease'],
  hope: ['hopeful', 'hope', 'better', 'optimistic', 'looking forward'],
};

const POSITIVE_WORDS = new Set(['happy', 'joy', 'excited', 'grateful', 'thankful', 'proud', 'relieved', 'love', 'calm', 'peaceful', 'hopeful', 'better']);
const NEGATIVE_WORDS = new Set(['sad', 'down', 'crying', 'lonely', 'hurt', 'empty', 'angry', 'mad', 'furious', 'afraid', 'scared', 'anxious', 'worried', 'nervous', 'overwhelmed', 'stressed']);

function escaped(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function phrasePattern(phrase) {
  return new RegExp(`(^|[^a-z])${escaped(phrase)}(?=$|[^a-z])`, 'gi');
}

function sentenceFor(text, index) {
  const start = Math.max(0, text.lastIndexOf('.', index) + 1, text.lastIndexOf('!', index) + 1, text.lastIndexOf('?', index) + 1);
  const ends = [text.indexOf('.', index), text.indexOf('!', index), text.indexOf('?', index)].filter(end => end >= 0);
  const end = ends.length ? Math.min(...ends) + 1 : text.length;
  return text.slice(start, end).trim().slice(0, 180);
}

function analyzeReflectionSignals(text) {
  const input = typeof text === 'string' ? text.trim() : '';
  if (!input) return { sentiment: 'neutral', score: 0, emotions: [], matched_phrases: [], themes: [] };

  const matches = [];
  const emotionCounts = {};
  let positive = 0;
  let negative = 0;

  for (const [emotion, phrases] of Object.entries(SIGNAL_LEXICON)) {
    for (const phrase of phrases) {
      const regex = phrasePattern(phrase);
      let match;
      while ((match = regex.exec(input)) !== null) {
        emotionCounts[emotion] = (emotionCounts[emotion] || 0) + 1;
        matches.push({ phrase, emotion, context: sentenceFor(input, match.index + match[1].length) });
        if (POSITIVE_WORDS.has(phrase)) positive += 1;
        if (NEGATIVE_WORDS.has(phrase)) negative += 1;
      }
    }
  }

  const sentiment = positive && negative ? 'mixed' : positive > negative ? 'positive' : negative > positive ? 'negative' : 'neutral';
  const emotions = Object.entries(emotionCounts)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 3)
    .map(([emotion, count]) => ({ emotion, intensity: Math.min(5, Math.max(1, count)) }));
  const themes = [...new Set(matches.map(match => match.phrase))].slice(0, 5);

  return {
    sentiment,
    score: positive - negative,
    emotions,
    matched_phrases: matches.slice(0, 5),
    themes,
  };
}

module.exports = { analyzeReflectionSignals };
