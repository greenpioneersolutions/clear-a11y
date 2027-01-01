import {
  MAX_FIRST_SENTENCE,
  contentWords,
  firstSentence,
  headingSectionOverlap,
  isSectionMismatch,
  sentences,
  stem,
  stemsMatch,
  words,
} from './heading-overlap.js';

const LONG_SECTION =
  'We are open Monday to Friday from ten until four. On Saturdays we open at nine and close at noon. We are closed on Sundays and public holidays.';

describe('heading-to-section word overlap', () => {
  it('scores vague and numbered headings 0: they have no topic words', () => {
    for (const heading of ['More', 'Info', 'Section 2', 'Details', 'Step 3', 'About us']) {
      const o = headingSectionOverlap(heading, 'More information about our delivery details.');
      expect(o).toMatchObject({ score: 0, headingContentWords: 0, sharedWords: [] });
    }
  });

  it('scores a heading whose words appear in its section 1', () => {
    const o = headingSectionOverlap(
      'Returns and refunds',
      'You can return unused items within 30 days for a full refund.',
    );
    expect(o).toMatchObject({ score: 1, sharedWords: ['returns', 'refunds'] });
    expect(o.headingContentWords).toBe(2);
  });

  it('gives partial scores and matches light stems and prefixes', () => {
    expect(headingSectionOverlap('Delivery times', 'We deliver in 3 days.').score).toBe(0.5);
    expect(headingSectionOverlap('Shipping', 'Everything ships in two days.').sharedWords).toEqual([
      'shipping',
    ]);
    expect(headingSectionOverlap('Batteries', 'Each battery lasts a year.').score).toBe(1);
  });

  it('scores a specific but wrong heading 0 ("Weather" over opening hours)', () => {
    const o = headingSectionOverlap('Weather', LONG_SECTION);
    expect(o).toMatchObject({ score: 0, headingContentWords: 1, sharedWords: [] });
    expect(o.sectionSentences).toBe(3);
    expect(isSectionMismatch(o)).toBe(true);
  });

  it('counts a mismatch only for a topic heading over several sentences', () => {
    // No topic words: left to the vague-word test.
    expect(isSectionMismatch(headingSectionOverlap('About us', LONG_SECTION))).toBe(false);
    // Shares a word.
    expect(isSectionMismatch(headingSectionOverlap('Opening hours', LONG_SECTION))).toBe(false);
    // Too short to judge a mismatch from.
    expect(isSectionMismatch(headingSectionOverlap('Weather', 'Open daily from ten.'))).toBe(false);
    expect(
      isSectionMismatch(headingSectionOverlap('Weather', 'Open daily. Closed Sundays. Call us.')),
    ).toBe(false);
  });

  it('reads words of letters and digits in any script', () => {
    expect(words('Élan — 2 cafés, naïve!')).toEqual(['élan', '2', 'cafés', 'naïve']);
    expect(contentWords('The 2nd section: Delivery & delivery')).toEqual(['delivery']);
  });

  it('stems plurals, -ing and -ed without over-reaching', () => {
    expect(stem('deliveries')).toBe('delivery');
    expect(stem('returns')).toBe('return');
    expect(stem('boxes')).toBe('box');
    expect(stem('shipping')).toBe('ship');
    expect(stem('booked')).toBe('book');
    expect(stem('class')).toBe('class');
    expect(stem('bus')).toBe('bus');
    expect(stemsMatch('deliver', 'delivery')).toBe(true);
    expect(stemsMatch('art', 'article')).toBe(false);
  });

  it('splits sentences by hand and ignores short pieces', () => {
    expect(sentences('Fig. 2 shows it. See the chart below for details! Is it clear?')).toEqual([
      'Fig. 2 shows it.',
      'See the chart below for details!',
      'Is it clear?',
    ]);
    expect(sentences('Open daily. Closed Sundays. Call us.')).toEqual([
      'Open daily. Closed Sundays.',
    ]);
    expect(sentences('e.g. a list item without an ending')).toEqual([
      'e.g. a list item without an ending',
    ]);
    expect(sentences('')).toEqual([]);
  });

  it('returns the first sentence, cut to its limit', () => {
    expect(firstSentence('Orders arrive in 3 days. Track them online.')).toBe(
      'Orders arrive in 3 days.',
    );
    expect(firstSentence('')).toBe('');
    const long = firstSentence(`${'word '.repeat(100)}.`);
    expect(long.length).toBe(MAX_FIRST_SENTENCE);
    expect(long.endsWith('…')).toBe(true);
  });

  it('stays fast and bounded on long adversarial text', () => {
    const nasty = `${'a. '.repeat(50_000)}${'x'.repeat(50_000)}${'!?'.repeat(50_000)}`;
    const o = headingSectionOverlap('Weather '.repeat(1000), nasty);
    expect(o.headingContentWords).toBe(1);
    expect(o.sectionWords).toBeLessThanOrEqual(1000);
    expect(sentences(nasty).length).toBeLessThanOrEqual(1000);
    expect(firstSentence(nasty).length).toBeLessThanOrEqual(MAX_FIRST_SENTENCE);
  });
});
