import { canonicalLanguage, loadFallbackDetector, rankOf } from './fallback-detector.js';

const EN =
  'Our library is open every day except Sunday. You can borrow books, read newspapers and use the computers free of charge.';
const SW =
  'Maktaba yetu iko wazi kila siku isipokuwa Jumapili. Unaweza kuazima vitabu, kusoma magazeti na kutumia kompyuta bila malipo.';

describe('canonicalLanguage', () => {
  it('folds ISO 639-3 codes into the two-letter codes lang uses', () => {
    expect(canonicalLanguage('eng')).toBe('en');
    expect(canonicalLanguage('swh')).toBe('sw');
    expect(canonicalLanguage('ind')).toBe('id');
    expect(canonicalLanguage('uzn')).toBe('uz');
  });

  it('folds individual languages into their macrolanguage, and aliases as primaryLanguage does', () => {
    expect(canonicalLanguage('zlm')).toBe('ms');
    expect(canonicalLanguage('ckb')).toBe('ku');
    expect(canonicalLanguage('nob')).toBe('no');
    expect(canonicalLanguage('tgl')).toBe('tl');
  });

  it('keeps codes with no two-letter form, and drops und and non-codes', () => {
    expect(canonicalLanguage('fuv')).toBe('fuv');
    expect(canonicalLanguage('EN')).toBe('en');
    expect(canonicalLanguage('und')).toBeNull();
    expect(canonicalLanguage('')).toBeNull();
    expect(canonicalLanguage(null)).toBeNull();
    expect(canonicalLanguage('en-GB')).toBeNull();
    expect(canonicalLanguage('x1')).toBeNull();
  });
});

describe('rankOf', () => {
  it('keeps each language once, at its best score, and drops und', () => {
    expect(
      rankOf([
        ['zlm', 1],
        ['ind', 0.96],
        ['und', 0.9],
        ['msa', 0.8],
        ['eng', 0.7],
      ]),
    ).toEqual([
      ['ms', 1],
      ['id', 0.96],
      ['en', 0.7],
    ]);
    expect(rankOf([['und', 1]])).toEqual([]);
  });
});

describe('loadFallbackDetector (franc-min)', () => {
  it('ranks English and Swahili text, best first with the best at 1', async () => {
    const f = await loadFallbackDetector();
    expect(f.name).toBe('franc-min');
    const en = f.rank(EN);
    expect(en[0]).toEqual(['en', 1]);
    expect(en.every(([, score]) => score <= 1)).toBe(true);
    expect(f.rank(SW)[0]).toEqual(['sw', 1]);
  });

  it('returns nothing for text too short to judge', async () => {
    const f = await loadFallbackDetector();
    expect(f.rank('Hi')).toEqual([]);
    expect(f.rank('')).toEqual([]);
  });

  it('is loaded once', async () => {
    expect(await loadFallbackDetector()).toBe(await loadFallbackDetector());
  });
});
