import type { LanguageAssessment } from './content-language.js';
import {
  claimsFor,
  combineClaims,
  comparableUrl,
  confidenceWithHeader,
  describeClaims,
  languageClaims,
  pathLanguage,
  withResponseHeader,
  type LanguageClaim,
  type RawClaimSources,
} from './language-claims.js';

const sources = (o: Partial<RawClaimSources> = {}): RawClaimSources => ({
  url: 'https://bakery.example/accueil',
  contentLanguage: [],
  ogLocale: [],
  alternates: [],
  ...o,
});

const claim = (source: LanguageClaim['source'], lang: string, value = lang): LanguageClaim => ({
  source,
  value,
  lang,
});

const tooShort: LanguageAssessment = {
  kind: 'unchecked',
  reason: 'too-little-text',
  declared: 'en',
  letters: 9,
};

describe('pathLanguage', () => {
  it('reads a language segment in the first two path segments', () => {
    expect(pathLanguage('https://a.example/fr/')).toEqual({ value: 'fr', lang: 'fr' });
    expect(pathLanguage('https://a.example/fr-ca/menu')).toEqual({ value: 'fr-ca', lang: 'fr' });
    expect(pathLanguage('https://a.example/shop/de-de/')).toEqual({ value: 'de-de', lang: 'de' });
    expect(pathLanguage('https://a.example/en_US/')).toEqual({ value: 'en_US', lang: 'en' });
    expect(pathLanguage('https://a.example/zh-hant/')).toEqual({ value: 'zh-hant', lang: 'zh' });
  });

  it('ignores words, abbreviations, deeper segments and other schemes', () => {
    for (const path of ['/it/support', '/my/account', '/id/42', '/hr/jobs', '/api/v1', '/'])
      expect(pathLanguage(`https://a.example${path}`), path).toBeNull();
    expect(pathLanguage('https://a.example/blog/2024/fr/')).toBeNull();
    expect(pathLanguage('file:///fr/page.html')).toBeNull();
    expect(pathLanguage('not a url')).toBeNull();
  });
});

describe('comparableUrl', () => {
  it('drops the fragment and a trailing slash', () => {
    expect(comparableUrl('https://A.example/fr/#top')).toBe('https://a.example/fr');
    expect(comparableUrl('https://a.example/')).toBe('https://a.example/');
    expect(comparableUrl('nope')).toBeNull();
  });
});

describe('languageClaims', () => {
  it('collects content-language, the page’s own hreflang, og:locale and the path', () => {
    const claims = languageClaims(
      sources({
        url: 'https://bakery.example/fr/accueil/#horaires',
        contentLanguage: ['fr'],
        ogLocale: ['fr_FR'],
        alternates: [
          { hreflang: 'fr', href: 'https://bakery.example/fr/accueil' },
          { hreflang: 'en', href: 'https://bakery.example/en/home' },
          { hreflang: 'x-default', href: 'https://bakery.example/fr/accueil' },
        ],
      }),
    );
    expect(claims).toEqual([
      claim('content-language', 'fr'),
      claim('hreflang', 'fr'),
      claim('og:locale', 'fr', 'fr_FR'),
      claim('url-path', 'fr'),
    ]);
  });

  it('ignores lists, values that are not language tags and sources that disagree with themselves', () => {
    expect(
      languageClaims(
        sources({
          contentLanguage: ['en, fr'],
          ogLocale: ['nonsense value'],
          alternates: [
            { hreflang: 'fr', href: 'https://bakery.example/accueil' },
            { hreflang: 'de', href: 'https://bakery.example/accueil' },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it('reads the Content-Language response header when it names one language', () => {
    expect(languageClaims(sources({ httpContentLanguage: ' fr-CA ' }))).toEqual([
      claim('http-header', 'fr', 'fr-CA'),
    ]);
    // A list describes the audience, not the text (W3C, HTTP headers and language information).
    expect(languageClaims(sources({ httpContentLanguage: 'de, en' }))).toEqual([]);
    expect(languageClaims(sources({ httpContentLanguage: 'not-a-language' }))).toEqual([]);
    expect(languageClaims(sources({ httpContentLanguage: '' }))).toEqual([]);
  });

  it('ignores alternates for other pages', () => {
    expect(
      languageClaims(
        sources({ alternates: [{ hreflang: 'de', href: 'https://bakery.example/de/start' }] }),
      ),
    ).toEqual([]);
  });
});

describe('combineClaims', () => {
  it('asks when a strong claim disagrees with lang and the text can’t decide', () => {
    const v = combineClaims('en', [claim('content-language', 'fr')], tooShort);
    expect(v).toMatchObject({ declared: 'en', claimed: 'fr', tier: 'needs-review', letters: 9 });
    expect(combineClaims('en', [claim('hreflang', 'fr')], tooShort)).not.toBeNull();
  });

  it('asks when the response header alone disagrees with lang and the text can’t decide', () => {
    expect(combineClaims('en', [claim('http-header', 'fr')], tooShort)).toMatchObject({
      declared: 'en',
      claimed: 'fr',
      tier: 'needs-review',
    });
    // The header agreeing with lang outweighs a weak claim, and a meta element agreeing with lang
    // ties with it.
    expect(
      combineClaims('en', [claim('http-header', 'en'), claim('content-language', 'fr')], tooShort),
    ).toBeNull();
  });

  it('needs two sources when the claims are og:locale or the path alone', () => {
    expect(combineClaims('en', [claim('og:locale', 'fr', 'fr_FR')], tooShort)).toBeNull();
    expect(combineClaims('en', [claim('url-path', 'fr')], tooShort)).toBeNull();
    expect(
      combineClaims('en', [claim('og:locale', 'fr', 'fr_FR'), claim('url-path', 'fr')], tooShort),
    ).toMatchObject({ claimed: 'fr' });
  });

  it('needs more sources for the other language than agree with lang', () => {
    expect(
      combineClaims('en', [claim('content-language', 'en'), claim('hreflang', 'fr')], tooShort),
    ).toBeNull();
    expect(
      combineClaims(
        'en',
        [claim('content-language', 'fr'), claim('hreflang', 'fr'), claim('og:locale', 'en')],
        tooShort,
      ),
    ).toMatchObject({ claimed: 'fr' });
  });

  it('stays quiet when other claims name two languages equally often', () => {
    expect(
      combineClaims('en', [claim('content-language', 'fr'), claim('hreflang', 'de')], tooShort),
    ).toBeNull();
  });

  it('stays quiet when the text matched lang or already disagreed with it', () => {
    const claims = [claim('content-language', 'fr'), claim('hreflang', 'fr')];
    expect(combineClaims('en', claims, { kind: 'match', declared: 'en', letters: 80 })).toBeNull();
    expect(
      combineClaims('en', claims, {
        kind: 'mismatch',
        verdict: { declared: 'en', detected: 'fr', letters: 80, ratio: 0.2, tier: 'likely' },
      }),
    ).toBeNull();
  });

  it('takes one claim of any kind that agrees with a borderline detector result', () => {
    const borderline: LanguageAssessment = {
      kind: 'borderline',
      declared: 'nl',
      detected: 'en',
      letters: 18,
      ratio: 0.86,
    };
    expect(combineClaims('nl', [claim('url-path', 'en')], borderline)).toMatchObject({
      declared: 'nl',
      claimed: 'en',
      detected: 'en',
      ratio: 0.86,
      tier: 'needs-review',
    });
    expect(combineClaims('nl', [claim('url-path', 'de')], borderline)).toBeNull();
    expect(combineClaims('nl', [], borderline)).toBeNull();
  });

  it('treats close languages and regional tags as agreeing', () => {
    expect(combineClaims('en-GB', [claim('content-language', 'en', 'en-US')], tooShort)).toBeNull();
    expect(combineClaims('no', [claim('content-language', 'da')], tooShort)).toBeNull();
  });

  it('skips a page without a usable lang', () => {
    expect(combineClaims(null, [claim('content-language', 'fr')], tooShort)).toBeNull();
    expect(
      combineClaims('en', [claim('content-language', 'fr')], {
        kind: 'unchecked',
        reason: 'no-lang',
      }),
    ).toBeNull();
  });
});

describe('withResponseHeader', () => {
  it('adds the header to the page’s claims, or stands in for them when they weren’t read', () => {
    expect(withResponseHeader(sources(), 'https://x.example/', 'fr')).toMatchObject({
      url: 'https://bakery.example/accueil',
      httpContentLanguage: 'fr',
    });
    expect(withResponseHeader(undefined, 'https://x.example/', ' fr ')).toEqual({
      url: 'https://x.example/',
      contentLanguage: [],
      ogLocale: [],
      alternates: [],
      httpContentLanguage: 'fr',
    });
  });

  it('changes nothing without a header', () => {
    const s = sources();
    expect(withResponseHeader(s, 'https://x.example/', undefined)).toBe(s);
    expect(withResponseHeader(undefined, 'https://x.example/', '  ')).toBeUndefined();
  });
});

describe('confidenceWithHeader', () => {
  it('raises confidence when the header names the language found', () => {
    expect(confidenceWithHeader(0.75, [claim('http-header', 'fr')], 'en', 'fr')).toBe(0.8);
  });

  it('lowers it when the header agrees with lang', () => {
    expect(confidenceWithHeader(0.75, [claim('http-header', 'en', 'en-GB')], 'en', 'fr')).toBe(0.7);
  });

  it('leaves it when the header names a third language or there is none', () => {
    expect(confidenceWithHeader(0.75, [claim('http-header', 'de')], 'en', 'fr')).toBe(0.75);
    expect(confidenceWithHeader(0.75, [claim('content-language', 'fr')], 'en', 'fr')).toBe(0.75);
  });

  it('stays between 0.3 and 0.9', () => {
    expect(confidenceWithHeader(0.9, [claim('http-header', 'fr')], 'en', 'fr')).toBe(0.9);
    expect(confidenceWithHeader(0.3, [claim('http-header', 'en')], 'en', 'fr')).toBe(0.3);
  });
});

describe('claim helpers', () => {
  it('filters the claims for a language and describes them', () => {
    const claims = [claim('content-language', 'fr'), claim('og:locale', 'en', 'en_US')];
    expect(claimsFor(claims, 'fr')).toEqual([claim('content-language', 'fr')]);
    expect(describeClaims(claims)).toBe(
      '<meta http-equiv="content-language"> says "fr", og:locale says "en_US"',
    );
    expect(describeClaims([claim('http-header', 'fr')])).toBe(
      'the Content-Language response header says "fr"',
    );
  });
});
