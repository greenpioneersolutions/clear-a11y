import { matchKind, normalizeSpeech, numberFor, resolveCommand, spokenPhrases } from './speech.js';

const t = (selector: string, name: string, role = 'button') => ({ selector, name, role });

describe('normalizeSpeech', () => {
  it('ignores case, punctuation, symbols and spacing', () => {
    expect(normalizeSpeech('  Add to   Basket → ')).toBe('add to basket');
    expect(normalizeSpeech('E-mail me!')).toBe('e mail me');
  });
});

describe('matchKind', () => {
  it('matches whole words: exact, at the start, or inside', () => {
    expect(matchKind('Search', 'search')).toBe('exact');
    expect(matchKind('Search', 'Search products')).toBe('prefix');
    expect(matchKind('products', 'Search products')).toBe('contains');
    expect(matchKind('Search', 'Research')).toBeUndefined();
    expect(matchKind('Email me offers', 'Marketing consent')).toBeUndefined();
    expect(matchKind('', 'anything')).toBeUndefined();
  });
});

describe('resolveCommand', () => {
  const targets = [t('#a', 'Search'), t('#b', 'Search tips', 'link'), t('#c', 'Advanced search')];

  it('prefers an exact name over one that starts or contains the words', () => {
    expect(resolveCommand('search', targets)).toEqual({ matches: [targets[0]], kind: 'exact' });
  });

  it('returns every equally good match (voice software then shows numbers)', () => {
    const edits = [t('#1', 'Edit'), t('#2', 'Edit'), t('#3', 'Delete')];
    expect(resolveCommand('Edit', edits).matches.map((m) => m.selector)).toEqual(['#1', '#2']);
  });

  it('falls back to prefix, then contains', () => {
    expect(resolveCommand('search tips', targets).kind).toBe('exact');
    expect(resolveCommand('tips', targets)).toEqual({ matches: [targets[1]], kind: 'contains' });
    expect(resolveCommand('checkout', targets)).toEqual({ matches: [] });
  });
});

describe('spokenPhrases', () => {
  it('uses the whole label when short, and each line of a longer one', () => {
    expect(spokenPhrases('Subscribe')).toEqual(['Subscribe']);
    expect(
      spokenPhrases('Ridge trail guide\nTwelve kilometres along the ridge, with views'),
    ).toEqual(['Ridge trail guide', 'Twelve kilometres along the ridge, with views']);
    expect(spokenPhrases('Cart\n3')).toEqual(['Cart 3', 'Cart', '3']);
  });

  it('also tries the label without a hint in parentheses at the end', () => {
    // ACT 2ee8b8, Passed Example 14.
    expect(spokenPhrases('Search by date (YYYY-MM-DD)')).toEqual([
      'Search by date (YYYY-MM-DD)',
      'Search by date',
    ]);
    expect(spokenPhrases('Order (two) now')).toEqual(['Order (two) now']);
  });

  it('drops icons and symbols', () => {
    expect(spokenPhrases('×')).toEqual([]);
    expect(spokenPhrases('')).toEqual([]);
  });
});

describe('numberFor', () => {
  it('numbers visible actionable targets in document order, from 1', () => {
    const targets = [t('#a', 'A'), t('#b', 'B')];
    expect(numberFor('#b', targets)).toBe(2);
    expect(numberFor('#missing', targets)).toBeUndefined();
  });
});
