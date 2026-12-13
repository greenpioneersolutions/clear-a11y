import {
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
