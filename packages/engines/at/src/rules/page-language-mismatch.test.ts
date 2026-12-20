import { stubDetector } from '../../test/stub-detector.js';
import {
  detectPageLanguage,
  detectPageLanguageMismatch,
  pageLanguageMismatchRule,
} from './page-language-mismatch.js';

describe('at/page-language-mismatch', () => {
  it('has rule metadata', () => {
    expect(pageLanguageMismatchRule.id).toBe('at/page-language-mismatch');
    expect(pageLanguageMismatchRule.wcag).toEqual(['3.1.1']);
    expect(pageLanguageMismatchRule.tier).toBe('likely');
  });

  it('judges all the text that takes the page language as one piece', () => {
    const d = stubDetector();
    const v = detectPageLanguageMismatch(
      { lang: 'fr', texts: ['Opening hours', 'The library is open every weekday.'] },
      d,
    );
    expect(d.seen).toEqual(['Opening hours The library is open every weekday.']);
    expect(v).toMatchObject({ declared: 'fr', detected: 'en', tier: 'needs-review' });
  });

  it('does not flag the correct pattern', () => {
    expect(
      detectPageLanguageMismatch(
        { lang: 'en', texts: ['The library is open every weekday from nine until six.'] },
        stubDetector(),
      ),
    ).toBeNull();
  });

  it('skips a page with no lang or no text', () => {
    expect(
      detectPageLanguageMismatch({ lang: null, texts: ['Some text here'] }, stubDetector()),
    ).toBeNull();
    expect(detectPageLanguageMismatch({ lang: 'fr', texts: [] }, stubDetector())).toBeNull();
  });
});

describe('detectPageLanguage', () => {
  const RU = 'Наша пекарня у реки открыта каждый день, кроме понедельника.';
  const fr = (source: 'content-language' | 'hreflang' | 'og:locale' | 'url-path', value = 'fr') =>
    ({ source, value, lang: 'fr' }) as const;

  it('reports text in another script on the script check, naming the detector’s language', () => {
    const r = detectPageLanguage(
      { lang: 'en', texts: [RU] },
      stubDetector({ language: 'ru', scores: { ru: 0.9 } }),
    );
    expect(r).toMatchObject({
      basis: 'script',
      detected: 'ru',
      verdict: { declared: 'en', foundScript: 'Cyrl', tier: 'likely' },
    });
  });

  it('leaves out a detector reading in another script', () => {
    const r = detectPageLanguage({ lang: 'en', texts: [RU] }, stubDetector({ reliable: false }));
    expect(r).toMatchObject({ basis: 'script' });
    expect(r && 'detected' in r ? r.detected : undefined).toBeUndefined();
  });

  it('falls back to the detector for languages of the same script, with agreeing claims', () => {
    const r = detectPageLanguage(
      {
        lang: 'fr',
        texts: ['The library is open every weekday from nine until six in the evening.'],
        claims: [fr('content-language', 'fr'), { source: 'og:locale', value: 'en_US', lang: 'en' }],
      },
      stubDetector(),
    );
    expect(r).toMatchObject({
      basis: 'detector',
      verdict: { declared: 'fr', detected: 'en' },
      agreeing: [{ source: 'og:locale', value: 'en_US', lang: 'en' }],
    });
  });

  it('asks on the claims when the text is too short to judge', () => {
    const r = detectPageLanguage(
      { lang: 'en', texts: ['Bienvenue'], claims: [fr('content-language'), fr('hreflang')] },
      stubDetector(),
    );
    expect(r).toMatchObject({
      basis: 'claims',
      verdict: { declared: 'en', claimed: 'fr', tier: 'needs-review' },
    });
  });

  it('does not ask when the text confirms lang, whatever the metadata says', () => {
    expect(
      detectPageLanguage(
        {
          lang: 'en',
          texts: ['The library is open every weekday from nine until six in the evening.'],
          claims: [fr('content-language'), fr('hreflang'), fr('og:locale', 'fr_FR')],
        },
        stubDetector(),
      ),
    ).toBeNull();
  });

  it('returns null for the correct pattern', () => {
    expect(
      detectPageLanguage(
        { lang: 'fr', texts: ['Bienvenue'], claims: [fr('content-language'), fr('hreflang')] },
        stubDetector(),
      ),
    ).toBeNull();
    expect(detectPageLanguage({ lang: 'ru', texts: [RU] }, stubDetector())).toBeNull();
  });
});
