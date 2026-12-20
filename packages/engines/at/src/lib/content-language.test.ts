import {
  assessLanguage,
  cleanForDetection,
  closeLanguages,
  countLetters,
  judgeLanguage,
  languageName,
  looksLikeName,
  primaryLanguage,
  quotedPhrases,
} from './content-language.js';
import { stubDetector } from '../../test/stub-detector.js';
import { loadLanguageDetector } from './language-detector.js';

const LONG_EN =
  'The library is open every weekday from nine in the morning until six in the evening, and on Saturdays until noon.';

describe('primaryLanguage', () => {
  it('takes the primary subtag, lower-cased', () => {
    expect(primaryLanguage('en-GB')).toBe('en');
    expect(primaryLanguage('FR')).toBe('fr');
    expect(primaryLanguage(' nl ')).toBe('nl');
    expect(primaryLanguage('zh_Hant')).toBe('zh');
  });

  it('maps old and alternative subtags', () => {
    expect(primaryLanguage('nb')).toBe('no');
    expect(primaryLanguage('nn-NO')).toBe('no');
    expect(primaryLanguage('iw')).toBe('he');
    expect(primaryLanguage('fil')).toBe('tl');
    expect(primaryLanguage('in')).toBe('in');
  });

  it('returns null for empty or invalid tags', () => {
    expect(primaryLanguage('')).toBeNull();
    expect(primaryLanguage(null)).toBeNull();
    expect(primaryLanguage('english')).toBeNull();
    expect(primaryLanguage('x-klingon')).toBeNull();
  });
});

describe('text helpers', () => {
  it('drops addresses and digits before counting letters', () => {
    expect(cleanForDetection('Call 0800 123 or see https://example.com/a?b, mail a@b.org')).toBe(
      'Call or see mail',
    );
    expect(countLetters('Bonne année !')).toBe(10);
  });

  it('treats short capitalised text as a name', () => {
    expect(looksLikeName('Jean-Luc Picard')).toBe(true);
    expect(looksLikeName('Outdoor Shop')).toBe(true);
    expect(looksLikeName('Fireworks over Paris')).toBe(false);
    expect(looksLikeName('A B C D E F G')).toBe(false);
  });

  it('finds quoted phrases', () => {
    expect(quotedPhrases('He said, "Allons, Madame plaisante!" and left.')).toEqual([
      'Allons, Madame plaisante!',
    ]);
    expect(quotedPhrases('« Bonjour à tous » and “Guten Tag”')).toEqual([
      'Bonjour à tous',
      'Guten Tag',
    ]);
    expect(quotedPhrases('no quotes here')).toEqual([]);
  });

  it('does not pair inch marks with quotation marks', () => {
    expect(
      quotedPhrases(
        'The 27" monitor, one buyer wrote "Ein wirklich toller Bildschirm", beats the 32" one.',
      ),
    ).toEqual(['Ein wirklich toller Bildschirm']);
  });

  it('groups languages short text cannot tell apart', () => {
    expect(closeLanguages('da', 'no')).toBe(true);
    expect(closeLanguages('cs', 'sk')).toBe(true);
    expect(closeLanguages('en', 'nl')).toBe(false);
  });

  it('names languages', () => {
    expect(languageName('fr')).toBe('French (fr)');
    expect(languageName('qqq')).toBe('qqq');
  });
});

describe('judgeLanguage with eld', () => {
  // The strings the decision relies on (docs/decisions/2026-12-13-content-language-is-checked-with-an-offline-n-gram-detector.md),
  // through the real detector, so a threshold or eld change that brings them back shows up here.
  it('keeps the ACT failing strings detectable from 10 letters', async () => {
    const d = await loadLanguageDetector();
    expect(judgeLanguage('Bonne année !', 'nl', d, { minLetters: 10 })?.detected).toBe('fr');
    expect(
      judgeLanguage('"Hij ging met de kippen op stok"', 'fr', d, { minLetters: 10 })?.detected,
    ).toBe('nl');
    expect(judgeLanguage('Fireworks over Paris', 'fr', d, { minLetters: 10 })?.detected).toBe('en');
  });

  it('keeps short names and dishes out at 40 letters', async () => {
    const d = await loadLanguageDetector();
    for (const text of ['Falafel wrap', 'Outdoor shop', 'Croque monsieur', '100 g plain flour'])
      expect(judgeLanguage(text, 'en', d, { minLetters: 40 }), text).toBeNull();
  });

  it('leaves "Fireworks over Paris" on a Dutch page inside the margin', async () => {
    const d = await loadLanguageDetector();
    expect(judgeLanguage('Fireworks over Paris', 'nl', d, { minLetters: 10 })).toBeNull();
  });

  it('accepts a sentence that is both English and French under either lang', async () => {
    const d = await loadLanguageDetector();
    expect(judgeLanguage('Paul put dire comment on tape', 'fr', d, { minLetters: 10 })).toBeNull();
    expect(judgeLanguage('Paul put dire comment on tape', 'en', d, { minLetters: 10 })).toBeNull();
  });
});

describe('judgeLanguage', () => {
  it('reports long text that reads as another language as likely', () => {
    const v = judgeLanguage(LONG_EN, 'da', stubDetector(), { minLetters: 10 });
    expect(v).toMatchObject({ declared: 'da', detected: 'en', ratio: 0, tier: 'likely' });
  });

  it('reports short text as needs-review', () => {
    const v = judgeLanguage(
      'Bonne année !',
      'nl',
      stubDetector({ language: 'fr', scores: { fr: 0.84, nl: 0.36 } }),
      {
        minLetters: 10,
      },
    );
    expect(v).toMatchObject({ declared: 'nl', detected: 'fr', letters: 10, tier: 'needs-review' });
  });

  it('keeps long text needs-review when most words are capitalised', () => {
    const names =
      'Best Sellers: Classic Fit Oxford Shirt, Slim Stretch Chino Pants, Lightweight Rain Jacket';
    expect(judgeLanguage(names, 'fr', stubDetector(), { minLetters: 10 })?.tier).toBe(
      'needs-review',
    );
  });

  it('keeps long text needs-review when the margin is narrow', () => {
    const v = judgeLanguage(LONG_EN, 'fr', stubDetector({ scores: { en: 0.8, fr: 0.64 } }), {
      minLetters: 10,
    });
    expect(v).toMatchObject({ ratio: 0.8, tier: 'needs-review' });
  });

  it('accepts text that matches its lang, including regional tags', () => {
    expect(judgeLanguage(LONG_EN, 'en-GB', stubDetector(), { minLetters: 10 })).toBeNull();
  });

  it('skips text below the minimum length', () => {
    const d = stubDetector({ language: 'fr', scores: { fr: 0.8 } });
    expect(judgeLanguage('Merci', 'en', d, { minLetters: 10 })).toBeNull();
    expect(d.seen).toEqual([]);
  });

  it('skips short names and titles', () => {
    const d = stubDetector({ language: 'de', scores: { de: 0.8 } });
    expect(judgeLanguage('Outdoor Gear Store', 'en', d, { minLetters: 10 })).toBeNull();
  });

  it('skips unreliable guesses and unknown or unsupported languages', () => {
    expect(
      judgeLanguage(LONG_EN, 'fr', stubDetector({ reliable: false }), { minLetters: 10 }),
    ).toBeNull();
    expect(
      judgeLanguage(LONG_EN, 'fr', stubDetector({ language: '' }), { minLetters: 10 }),
    ).toBeNull();
    expect(judgeLanguage(LONG_EN, 'cy', stubDetector(), { minLetters: 10 })).toBeNull();
    expect(judgeLanguage(LONG_EN, '', stubDetector(), { minLetters: 10 })).toBeNull();
    expect(judgeLanguage(LONG_EN, null, stubDetector(), { minLetters: 10 })).toBeNull();
  });

  it('compares the unrounded score share with the margin', () => {
    const d = stubDetector({ scores: { en: 1, fr: 0.8549 } });
    expect(judgeLanguage(LONG_EN, 'fr', d, { minLetters: 10 })).toBeNull();
  });

  it('skips text in a script the declared language is not modelled in', () => {
    const shahmukhi = 'پنجابی زبان پاکستان تے بھارت دے پنجاب علاقے وچ بولی جاندی اے';
    const d = stubDetector({ language: 'ur', scores: { ur: 0.8 } });
    expect(judgeLanguage(shahmukhi, 'pa', d, { minLetters: 10 })).toBeNull();
    expect(d.seen).toEqual([]);
  });

  it('skips close languages', () => {
    const d = stubDetector({ language: 'no', scores: { no: 0.8, da: 0.5 } });
    expect(judgeLanguage(LONG_EN, 'da', d, { minLetters: 10 })).toBeNull();
  });

  it('skips when the declared language scores close to the detected one', () => {
    const d = stubDetector({ scores: { en: 0.75, nl: 0.65 } });
    expect(judgeLanguage(LONG_EN, 'nl', d, { minLetters: 10 })).toBeNull();
    expect(judgeLanguage(LONG_EN, 'nl', d, { minLetters: 10, maxRatio: 0.9 })).not.toBeNull();
  });

  it('detects on cleaned text', () => {
    const d = stubDetector();
    judgeLanguage('Visit https://example.com in 2026 and read the full report today.', 'fr', d, {
      minLetters: 10,
    });
    expect(d.seen).toEqual(['Visit in and read the full report today.']);
  });
});

describe('assessLanguage', () => {
  const opts = { minLetters: 10 };

  it('says why text was not judged', () => {
    expect(assessLanguage(LONG_EN, null, stubDetector(), opts)).toEqual({
      kind: 'unchecked',
      reason: 'no-lang',
    });
    expect(assessLanguage(LONG_EN, 'cy', stubDetector(), opts)).toEqual({
      kind: 'unchecked',
      reason: 'unsupported-language',
      declared: 'cy',
    });
    expect(assessLanguage('Merci', 'en', stubDetector(), opts)).toMatchObject({
      reason: 'too-little-text',
      letters: 5,
    });
    expect(assessLanguage('Outdoor Gear Store', 'en', stubDetector(), opts)).toMatchObject({
      reason: 'name',
    });
    expect(assessLanguage(LONG_EN, 'fr', stubDetector({ reliable: false }), opts)).toMatchObject({
      reason: 'unsure',
    });
  });

  it('reports a match, including close languages', () => {
    expect(assessLanguage(LONG_EN, 'en-GB', stubDetector(), opts)).toMatchObject({
      kind: 'match',
      declared: 'en',
    });
    const d = stubDetector({ language: 'no', scores: { no: 0.8, da: 0.5 } });
    expect(assessLanguage(LONG_EN, 'da', d, opts).kind).toBe('match');
  });

  it('reports a borderline result when the declared language scores above the margin', () => {
    const d = stubDetector({ scores: { en: 0.75, nl: 0.65 } });
    expect(assessLanguage(LONG_EN, 'nl', d, opts)).toMatchObject({
      kind: 'borderline',
      declared: 'nl',
      detected: 'en',
      ratio: 0.87,
    });
  });

  it('reports "Fireworks over Paris" on a Dutch page as borderline English', async () => {
    const d = await loadLanguageDetector();
    expect(assessLanguage('Fireworks over Paris', 'nl', d, opts)).toMatchObject({
      kind: 'borderline',
      detected: 'en',
    });
  });

  it('wraps the same verdict judgeLanguage returns', () => {
    const a = assessLanguage(LONG_EN, 'da', stubDetector(), opts);
    expect(a).toEqual({
      kind: 'mismatch',
      verdict: judgeLanguage(LONG_EN, 'da', stubDetector(), opts),
    });
  });
});
