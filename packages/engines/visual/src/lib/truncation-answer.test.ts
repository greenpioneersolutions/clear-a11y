import {
  describeAnswer,
  normalizeText,
  truncationAnswer,
  type TruncationFacts,
} from './truncation-answer.js';

const POEM =
  'Once upon a midnight dreary, while I pondered, weak and weary, Over many a quaint and curious volume of forgotten lore.';

const facts = (over: Partial<TruncationFacts> = {}): TruncationFacts => ({
  fullText: POEM,
  titles: [],
  ...over,
});

describe('truncationAnswer', () => {
  it('asks when nothing on the page holds the full text', () => {
    expect(truncationAnswer(facts())).toBeUndefined();
  });

  it('finds the link right after the box (ACT 59br37 Passed Examples 2 and 3)', () => {
    const next = { kind: 'link' as const, selector: 'body > a', text: 'Full text of the poem' };
    expect(truncationAnswer(facts({ next }))).toEqual(next);
  });

  it('finds a title that holds the whole text, whatever its case and spacing', () => {
    const a = truncationAnswer(
      facts({ titles: [`  ${POEM.toUpperCase().replace(/ /g, '\n  ')}`] }),
    );
    expect(a?.kind).toBe('title');
  });

  it('does not take a title that holds only part of the text', () => {
    expect(truncationAnswer(facts({ titles: ['Once upon a midnight dreary'] }))).toBeUndefined();
  });

  it('prefers a control that expands the box to the link after it', () => {
    const a = truncationAnswer(
      facts({
        controller: { selector: '#more', text: 'Show more' },
        next: { kind: 'link', selector: '#share', text: 'Share' },
      }),
    );
    expect(a).toEqual({ kind: 'expander', selector: '#more', text: 'Show more' });
  });

  it('finds the same text shown in full elsewhere', () => {
    expect(truncationAnswer(facts({ elsewhere: { selector: '#poem' } }))).toEqual({
      kind: 'elsewhere',
      selector: '#poem',
    });
  });

  it('gives no answer for a box without text', () => {
    expect(truncationAnswer(facts({ fullText: ' \n ', titles: [''] }))).toBeUndefined();
  });

  it('normalizes long whitespace runs in linear time', () => {
    const long = `a${' \t\n'.repeat(50_000)}b`;
    const start = Date.now();
    expect(normalizeText(long)).toBe('a b');
    expect(Date.now() - start).toBeLessThan(1_000);
  });

  it('describes each answer for the pass evidence', () => {
    expect(describeAnswer({ kind: 'title', text: POEM })).toMatch(/title attribute/);
    expect(describeAnswer({ kind: 'link', selector: 'body > a', text: 'Full text' })).toContain(
      '"Full text", body > a',
    );
    expect(describeAnswer({ kind: 'elsewhere', selector: '#poem' })).toContain('#poem');
  });
});
