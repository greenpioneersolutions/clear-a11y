import { stubDetector, stubFallback } from '../../test/stub-detector.js';
import {
  detectPageLanguage,
  detectPageLanguageMismatch,
  pageLanguageGap,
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

describe('detectPageLanguage with the fallback detector', () => {
  const SW =
    'Maktaba yetu iko wazi kila siku isipokuwa Jumapili. Unaweza kuazima vitabu, kusoma magazeti na kutumia kompyuta bila malipo.';

  it('asks the fallback when eld is not sure, and reports it as needs-review', () => {
    const fb = stubFallback();
    const r = detectPageLanguage(
      { lang: 'en', texts: [SW], claims: [{ source: 'og:locale', value: 'sw_KE', lang: 'sw' }] },
      stubDetector({ reliable: false }),
      fb,
    );
    expect(r).toMatchObject({
      basis: 'fallback',
      primary: 'unsure',
      verdict: { declared: 'en', detected: 'sw', tier: 'needs-review' },
      agreeing: [{ source: 'og:locale', value: 'sw_KE', lang: 'sw' }],
    });
    expect(fb.seen).toHaveLength(1);
  });

  it('asks the fallback when eld does not know the language lang names', () => {
    // The stub eld knows en, fr, nl, de, da, no, cs and sk: not Indonesian.
    const r = detectPageLanguage(
      { lang: 'id', texts: [SW] },
      stubDetector(),
      stubFallback([
        ['en', 1],
        ['fr', 0.85],
        ['id', 0.78],
      ]),
    );
    expect(r).toMatchObject({
      basis: 'fallback',
      primary: 'unsupported-language',
      verdict: { declared: 'id', detected: 'en' },
    });
  });

  it('does not ask the fallback when eld settled the text', () => {
    const fb = stubFallback();
    // eld matches the declared language.
    expect(detectPageLanguage({ lang: 'en', texts: [SW] }, stubDetector(), fb)).toBeNull();
    // eld finds another language: its finding stands.
    expect(detectPageLanguage({ lang: 'fr', texts: [SW] }, stubDetector(), fb)).toMatchObject({
      basis: 'detector',
    });
    // Too little text for eld is too little for the fallback too.
    expect(
      detectPageLanguage({ lang: 'en', texts: ['Karibu'] }, stubDetector({ reliable: false }), fb),
    ).toBeNull();
    expect(fb.seen).toEqual([]);
  });

  it('never reports a fallback reading as more than needs-review, and none without it', () => {
    const r = detectPageLanguage(
      { lang: 'en', texts: [SW.repeat(5)] },
      stubDetector({ reliable: false }),
      stubFallback([
        ['sw', 1],
        ['en', 0.1],
      ]),
    );
    expect(r?.verdict.tier).toBe('needs-review');
    expect(
      detectPageLanguage({ lang: 'en', texts: [SW] }, stubDetector({ reliable: false })),
    ).toBeNull();
  });
});

describe('pageLanguageGap', () => {
  const EN = 'The library is open every weekday from nine until six in the evening.';
  const CY = 'Mae’r llyfrgell ar agor bob dydd o’r wythnos o naw tan chwech gyda’r nos.';

  it('records a page in a language the detector does not know', () => {
    // The stub knows en, fr, nl, de, da, no, cs and sk; Welsh is written in Latin, so the script
    // check passes, but the language itself is never confirmed.
    expect(pageLanguageGap({ lang: 'cy', texts: [CY] }, stubDetector())).toBe(
      'unsupported-language',
    );
  });

  it('records a page with too little text to judge', () => {
    expect(pageLanguageGap({ lang: 'en', texts: ['Sign in'] }, stubDetector())).toBe(
      'too-little-text',
    );
    expect(pageLanguageGap({ lang: 'en-GB', texts: ['2026'] }, stubDetector())).toBe(
      'too-little-text',
    );
  });

  it('records nothing when the detector reads the text, without running it twice', () => {
    const d = stubDetector({ reliable: false });
    expect(pageLanguageGap({ lang: 'en', texts: [EN] }, d)).toBeNull();
    expect(d.seen).toEqual([]);
  });

  it('records nothing when another signal settles the page', () => {
    // A short Thai greeting: the script check reports it.
    expect(pageLanguageGap({ lang: 'en', texts: ['ยินดีต้อนรับ'] }, stubDetector())).toBeNull();
    // Too short for the detector, but the claims ask.
    const fr = (source: 'content-language' | 'hreflang') => ({ source, value: 'fr', lang: 'fr' });
    expect(
      pageLanguageGap(
        { lang: 'en', texts: ['Bienvenue'], claims: [fr('content-language'), fr('hreflang')] },
        stubDetector(),
      ),
    ).toBeNull();
    // Welsh lang on Cyrillic text: the script check reports it.
    expect(
      pageLanguageGap(
        { lang: 'cy', texts: ['Наша пекарня у реки открыта каждый день.'] },
        stubDetector(),
      ),
    ).toBeNull();
  });

  it('records nothing when the fallback detector reads the page as its language', () => {
    const SW =
      'Maktaba yetu iko wazi kila siku isipokuwa Jumapili. Unaweza kuazima vitabu, kusoma magazeti na kutumia kompyuta bila malipo.';
    expect(pageLanguageGap({ lang: 'sw', texts: [SW] }, stubDetector())).toBe(
      'unsupported-language',
    );
    expect(pageLanguageGap({ lang: 'sw', texts: [SW] }, stubDetector(), stubFallback())).toBeNull();
  });

  it('keeps the gap when the fallback detector does not know the language either', () => {
    expect(pageLanguageGap({ lang: 'cy', texts: [CY] }, stubDetector(), stubFallback())).toBe(
      'unsupported-language',
    );
  });

  it('records nothing for a page with no usable lang', () => {
    expect(pageLanguageGap({ lang: null, texts: ['Hi'] }, stubDetector())).toBeNull();
    expect(pageLanguageGap({ lang: '', texts: ['Hi'] }, stubDetector())).toBeNull();
  });
});
