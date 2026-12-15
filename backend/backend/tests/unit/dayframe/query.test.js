// tests/unit/dayframe/query.test.js
const { parseSearchQuery, parseDateRange } = require('../../../utils/dayframeQuery');

// Tuesday 15 Dec 2026, 11:30 in Asia/Kolkata
const now = new Date('2026-12-15T06:00:00Z');
const opts = { timezone: 'Asia/Kolkata', now };

describe('DayFrame natural-language search parsing', () => {
  test('"What did I write about my day last Monday?"', () => {
    const p = parseSearchQuery('What did I write about my day last Monday?', opts);
    expect(p.dateRange).toMatchObject({ from: '2026-12-14', to: '2026-12-14' });
    expect(p.isBrowse).toBe(true);
  });

  test('"What were the difficult things I mentioned this week?"', () => {
    const p = parseSearchQuery('What were the difficult things I mentioned this week?', opts);
    expect(p.dateRange).toMatchObject({ from: '2026-12-14', to: '2026-12-15' }); // Monday-start week
    expect(p.sections).toEqual(['challenges']);
  });

  test('"What activities did I enjoy this month?"', () => {
    const p = parseSearchQuery('What activities did I enjoy this month?', opts);
    expect(p.dateRange).toMatchObject({ from: '2026-12-01', to: '2026-12-15' });
    expect(p.sections).toEqual(expect.arrayContaining(['activities', 'positiveMoments']));
  });

  test('"Show me my reflections from December."', () => {
    const p = parseSearchQuery('Show me my reflections from December.', opts);
    expect(p.dateRange).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
    expect(p.isBrowse).toBe(true);
  });

  test('a month later than the current one refers to last year', () => {
    expect(parseDateRange('my notes from march', { now: new Date('2026-02-10T10:00:00Z') }))
      .toMatchObject({ from: '2025-03-01', to: '2025-03-31' });
  });

  test('last week = previous Monday–Sunday', () => {
    expect(parseDateRange('last week', opts)).toMatchObject({ from: '2026-12-07', to: '2026-12-13' });
  });

  test('"last Tuesday" on a Tuesday means a week ago', () => {
    expect(parseDateRange('last tuesday', opts)).toMatchObject({ from: '2026-12-08', to: '2026-12-08' });
  });

  test('timezone decides "today"', () => {
    const late = new Date('2026-12-14T20:00:00Z'); // already the 15th in India
    expect(parseDateRange('today', { timezone: 'Asia/Kolkata', now: late }).from).toBe('2026-12-15');
    expect(parseDateRange('today', { timezone: 'UTC', now: late }).from).toBe('2026-12-14');
  });

  test('topical queries are not treated as browsing', () => {
    const p = parseSearchQuery('times I felt anxious about exams', opts);
    expect(p.dateRange).toBeNull();
    expect(p.isBrowse).toBe(false);
    expect(p.residualTerms).toEqual(expect.arrayContaining(['anxious', 'exams']));
  });

  test('"may" as a verb is not read as the month', () => {
    expect(parseDateRange('I may have felt stressed', opts)).toBeNull();
  });
});
