import {
  incompleteReasonOf,
  judgeLanguageRead,
  pageLanguageGapOf,
  pageTextOf,
  type RawLanguageRead,
  type RawSegment,
} from './language-checks.js';
import { loadFallbackDetector } from './fallback-detector.js';
import { loadLanguageDetector } from './language-detector.js';

const ctx = {
  url: 'http://localhost/page.html',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 800 },
};

/** Builds a page read: lang elements by name, segments as [selector, text, lang element]. */
function read(
  langs: Record<string, { lang: string; page?: boolean }>,
  segments: Array<[string, string, string] | [string, string, string, 'name']>,
): RawLanguageRead {
  const names = Object.keys(langs);
  return {
    langs: names.map((n) => ({
      selector: n,
      html: `<${n}>`,
      lang: langs[n]!.lang,
      page: !!langs[n]!.page,
    })),
    segments: segments.map(([selector, text, lang, kind]): RawSegment => ({
      selector,
      html: `<p>${text}</p>`,
      text,
      kind: kind ?? 'text',
      langIndex: names.indexOf(lang),
    })),
  };
}

const rules = (findings: Array<{ ruleId: string; target: { selector: string } }>) =>
  findings.map((f) => `${f.ruleId} ${f.target.selector}`);

const EN =
  'Our restaurant is open every evening from six, and on Sundays we also serve lunch from noon until three.';
const DE =
  'Unser Restaurant ist jeden Abend ab sechs Uhr geöffnet, und sonntags gibt es auch Mittagessen von zwölf bis drei Uhr.';

describe('judgeLanguageRead', () => {
  it('judges short items inside a wrapper that repeats the page language at 40 letters', async () => {
    const d = await loadLanguageDetector();
    const r = read({ html: { lang: 'en', page: true }, '#app': { lang: 'en' } }, [
      ['h1', 'Tonight’s menu', '#app'],
      ['p', EN, '#app'],
      ['li:nth-child(1)', 'Falafel wrap', '#app'],
      ['li:nth-child(2)', 'Croque monsieur', '#app'],
      ['li:nth-child(3)', 'Pain au chocolat', '#app'],
      ['li:nth-child(4)', 'Spaghetti carbonara', '#app'],
    ]);
    expect(rules(judgeLanguageRead(ctx, r, d))).toEqual([]);
  });

  it('reports the page when its text, as a whole, is in another language', async () => {
    const d = await loadLanguageDetector();
    const r = read({ html: { lang: 'de', page: true } }, [
      ['h1', 'Opening hours', 'html'],
      ['p:nth-of-type(1)', EN, 'html'],
      ['p:nth-of-type(2)', EN, 'html'],
    ]);
    const findings = judgeLanguageRead(ctx, r, d);
    expect(rules(findings)).toEqual(['at/page-language-mismatch html']);
    expect(findings[0]!.tier).toBe('likely');
  });

  it('reports an English banner on a German page as a part, not the page', async () => {
    const d = await loadLanguageDetector();
    const banner = `${EN} ${EN} ${EN}`;
    const r = read({ html: { lang: 'de', page: true } }, [
      ['#cookies', banner, 'html'],
      ['p:nth-of-type(1)', `${DE} ${DE}`, 'html'],
      ['p:nth-of-type(2)', `${DE} ${DE}`, 'html'],
      ['p:nth-of-type(3)', `${DE} ${DE}`, 'html'],
    ]);
    expect(rules(judgeLanguageRead(ctx, r, d))).toEqual(['at/part-language-mismatch #cookies']);
  });

  it('leaves text with its own lang out of the page text', async () => {
    const d = await loadLanguageDetector();
    // The only text that takes the page language is a Dutch quote; the English has its own lang.
    const r = read({ html: { lang: 'en', page: true }, 'p[lang]': { lang: 'en' } }, [
      ['blockquote > p', '"Hij ging met de kippen op stok"', 'html'],
      ['p[lang]', EN, 'p[lang]'],
    ]);
    const findings = judgeLanguageRead(ctx, r, d);
    expect(rules(findings)).toEqual(['at/page-language-mismatch html']);
    expect(findings[0]!.tier).toBe('needs-review');
  });

  it('reports a Spanish page built from an English template that kept lang="en" (#562)', async () => {
    const d = await loadLanguageDetector();
    const r = read({ html: { lang: 'en', page: true } }, [
      ['header > p', 'Taller de Bicicletas Norte', 'html'],
      ['nav li:nth-child(1)', 'Servicios', 'html'],
      ['nav li:nth-child(2)', 'Precios', 'html'],
      ['nav li:nth-child(3)', 'Contacto', 'html'],
      ['h1', 'Reparaciones y revisiones', 'html'],
      [
        '#servicios > p',
        'Arreglamos pinchazos, ajustamos los frenos y los cambios, y revisamos la bicicleta entera antes de que salgas de viaje. La mayoría de las reparaciones están listas el mismo día.',
        'html',
      ],
      [
        '#precios > p',
        'Una revisión completa cuesta cuarenta euros e incluye la limpieza de la cadena. Si hace falta cambiar alguna pieza, te llamamos antes para decirte el precio.',
        'html',
      ],
      ['footer > p', 'Taller de Bicicletas Norte. Todos los derechos reservados.', 'html'],
    ]);
    const findings = judgeLanguageRead(ctx, r, d);
    expect(rules(findings)).toEqual(['at/page-language-mismatch html']);
    expect(findings[0]!.tier).toBe('likely');
    expect(findings[0]!.evidence.data).toMatchObject({
      basis: 'detector',
      declared: 'en',
      detected: 'es',
    });
    // The same read with lang="es" is the correct pattern.
    const ok = { ...r, langs: r.langs.map((l) => ({ ...l, lang: 'es' })) };
    expect(judgeLanguageRead(ctx, ok, d)).toEqual([]);
  });

  it('leaves W3C ACT ucwvc8 Failed Examples 4 and 5 unreported: 18 letters are too close to call', async () => {
    // The only text that takes the Dutch page's language is an English image name. On 18 letters
    // eld scores Dutch at 0.86 of English, above the 0.85 margin, and franc waits for 80 letters
    // (#562, docs/decisions/2027-01-01-lang-frames-and-act-ucwvc8.md). Pinned so a threshold
    // change that reaches them is a deliberate one.
    const d = await loadLanguageDetector();
    // Failed Example 4: alt="Fireworks over Paris", then <p lang="nl">Gelukkig nieuwjaar!</p>.
    const fe4 = read({ html: { lang: 'nl', page: true }, 'p[lang]': { lang: 'nl' } }, [
      ['img', 'Fireworks over Paris', 'html', 'name'],
      ['p[lang]', 'Gelukkig nieuwjaar!', 'p[lang]'],
    ]);
    expect(rules(judgeLanguageRead(ctx, fe4, d))).toEqual([]);
    // Failed Example 5: the image is named by a hidden <p lang="en">, so only the name is read.
    const fe5 = read({ html: { lang: 'nl', page: true } }, [
      ['img', 'Fireworks over Paris!', 'html', 'name'],
    ]);
    expect(rules(judgeLanguageRead(ctx, fe5, d))).toEqual([]);
  });

  it('reports an element whose lang names the wrong language, image names included', async () => {
    const d = await loadLanguageDetector();
    const r = read({ html: { lang: 'fr', page: true }, div: { lang: 'fr' } }, [
      ['img', 'Fireworks over Paris', 'div', 'name'],
    ]);
    expect(rules(judgeLanguageRead(ctx, r, d))).toEqual(['at/part-language-mismatch div']);
  });

  it('skips text with no lang anywhere and caps part findings at 10', async () => {
    const d = await loadLanguageDetector();
    const r = read({ html: { lang: 'en', page: true } }, [
      ...Array.from({ length: 30 }, (_, i): [string, string, string] => [`#en${i}`, EN, 'html']),
      ...Array.from({ length: 12 }, (_, i): [string, string, string] => [`#de${i}`, DE, 'html']),
      ['#orphan', DE, 'none'],
    ]);
    const found = rules(judgeLanguageRead(ctx, r, d));
    expect(found).toHaveLength(10);
    expect(found.every((f) => f.startsWith('at/part-language-mismatch #de'))).toBe(true);
  });
});

describe('judgeLanguageRead with the page’s other signals (#209)', () => {
  const claims = {
    url: 'http://localhost/fr/accueil.html',
    contentLanguage: ['fr'],
    ogLocale: ['fr_FR'],
    alternates: [{ hreflang: 'fr', href: 'http://localhost/fr/accueil.html' }],
  };

  it('reports a page in another script, with the script in evidence', async () => {
    const d = await loadLanguageDetector();
    const r = read({ html: { lang: 'en', page: true } }, [
      ['h1', 'Часы работы', 'html'],
      ['p', 'Наша пекарня у реки открыта каждый день, кроме понедельника.', 'html'],
    ]);
    const [f, ...rest] = judgeLanguageRead(ctx, r, d);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ ruleId: 'at/page-language-mismatch', tier: 'likely' });
    expect(f!.evidence.data).toMatchObject({
      basis: 'script',
      declared: 'en',
      detected: 'ru',
      foundScript: 'Cyrl',
    });
    expect(f!.message).toContain('Cyrillic script');
  });

  it('asks about a short page when its metadata names another language', async () => {
    const d = await loadLanguageDetector();
    const r = {
      ...read({ html: { lang: 'en', page: true } }, [['h1', 'Bienvenue', 'html']]),
      claims,
    };
    const [f, ...rest] = judgeLanguageRead(ctx, r, d);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ ruleId: 'at/page-language-mismatch', tier: 'needs-review' });
    expect(f!.evidence.data).toMatchObject({ basis: 'claims', declared: 'en', claimed: 'fr' });
    expect(f!.evidence.data?.['claims']).toEqual([
      { source: 'content-language', value: 'fr' },
      { source: 'hreflang', value: 'fr' },
      { source: 'og:locale', value: 'fr_FR' },
      { source: 'url-path', value: 'fr' },
    ]);
    expect(f!.question).toContain('lang should be "fr"');
  });

  it('adds the claims that agree to a detector finding', async () => {
    const d = await loadLanguageDetector();
    const r = {
      ...read({ html: { lang: 'de', page: true } }, [
        ['h1', 'Opening hours', 'html'],
        ['p', EN, 'html'],
      ]),
      claims: { ...claims, url: 'http://localhost/en/home.html', contentLanguage: ['en'] },
    };
    const [f] = judgeLanguageRead(ctx, r, d);
    expect(f!.evidence.data).toMatchObject({ basis: 'detector', declared: 'de', detected: 'en' });
    expect(f!.evidence.data?.['claims']).toEqual([
      { source: 'content-language', value: 'en' },
      { source: 'url-path', value: 'en' },
    ]);
    expect(f!.message).toContain('other language claims agree');
  });

  it('asks about a short page when the Content-Language header names another language', async () => {
    const d = await loadLanguageDetector();
    const r = {
      ...read({ html: { lang: 'en', page: true } }, [['h1', 'Bienvenue', 'html']]),
      claims: {
        url: 'http://localhost/accueil.html',
        contentLanguage: [],
        ogLocale: [],
        alternates: [],
        httpContentLanguage: 'fr',
      },
    };
    const [f, ...rest] = judgeLanguageRead(ctx, r, d);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ ruleId: 'at/page-language-mismatch', tier: 'needs-review' });
    expect(f!.evidence.data).toMatchObject({
      basis: 'claims',
      declared: 'en',
      claimed: 'fr',
      contentLanguageHeader: 'fr',
    });
    expect(f!.evidence.data?.['claims']).toEqual([{ source: 'http-header', value: 'fr' }]);
    expect(f!.message).toContain('the Content-Language response header says "fr"');
    // 0.45 for claims alone, one step up for the header that names the language asked about.
    expect(f!.confidence).toBe(0.5);
  });

  it('moves a detector finding’s confidence with the header, never its tier', async () => {
    const d = await loadLanguageDetector();
    const page = read({ html: { lang: 'de', page: true } }, [
      ['h1', 'Opening hours', 'html'],
      ['p', EN, 'html'],
    ]);
    const bare = {
      url: 'http://localhost/home.html',
      contentLanguage: [],
      ogLocale: [],
      alternates: [],
    };
    const [plain] = judgeLanguageRead(ctx, page, d);
    const [agrees] = judgeLanguageRead(
      ctx,
      { ...page, claims: { ...bare, httpContentLanguage: 'en' } },
      d,
    );
    const [backsLang] = judgeLanguageRead(
      ctx,
      { ...page, claims: { ...bare, httpContentLanguage: 'de-DE' } },
      d,
    );
    expect(plain!.tier).toBe('likely');
    expect(agrees!.tier).toBe('likely');
    expect(backsLang!.tier).toBe('likely');
    expect(agrees!.confidence).toBeCloseTo(plain!.confidence + 0.05);
    expect(backsLang!.confidence).toBeCloseTo(plain!.confidence - 0.05);
    expect(backsLang!.evidence.data).toMatchObject({ contentLanguageHeader: 'de-DE' });
  });

  it('lets lang win when the text agrees with it, whatever the header says', async () => {
    const d = await loadLanguageDetector();
    const r = {
      ...read({ html: { lang: 'en', page: true } }, [['p', EN, 'html']]),
      claims: {
        url: 'http://localhost/home.html',
        contentLanguage: [],
        ogLocale: [],
        alternates: [],
        httpContentLanguage: 'fr',
      },
    };
    expect(judgeLanguageRead(ctx, r, d)).toEqual([]);
  });

  it('leaves the correct patterns alone', async () => {
    const d = await loadLanguageDetector();
    const fr = {
      ...read({ html: { lang: 'fr', page: true } }, [['h1', 'Bienvenue', 'html']]),
      claims,
    };
    expect(judgeLanguageRead(ctx, fr, d)).toEqual([]);
    const ru = read({ html: { lang: 'ru', page: true } }, [
      ['p', 'Наша пекарня у реки открыта каждый день, кроме понедельника.', 'html'],
    ]);
    expect(judgeLanguageRead(ctx, ru, d)).toEqual([]);
  });
});

describe('judgeLanguageRead with the fallback detector (#209)', () => {
  // The Swahili text of fixtures/site/at/page-language-fallback.html: eld doesn't know Swahili.
  const SW = [
    'Karibu kwenye maktaba yetu',
    'Maktaba yetu iko wazi kila siku isipokuwa Jumapili. Unaweza kuazima vitabu, kusoma magazeti na kutumia kompyuta bila malipo.',
    'Watoto wanakaribishwa kila Jumamosi asubuhi kwa hadithi na michezo. Tafadhali muulize mkutubi yeyote ikiwa unahitaji msaada wa kupata kitabu.',
    'Kadi ya maktaba ni bure kwa wakazi wote wa mji. Leta kitambulisho chako unapokuja kujiandikisha.',
  ];
  const page = (lang: string) =>
    read(
      { html: { lang, page: true } },
      SW.map((text, i): [string, string, string] => [
        i ? `p:nth-of-type(${i})` : 'h1',
        text,
        'html',
      ]),
    );

  it('asks about an English lang on a Swahili page, tagged as the fallback in evidence', async () => {
    const [d, f] = await Promise.all([loadLanguageDetector(), loadFallbackDetector()]);
    const findings = judgeLanguageRead(ctx, page('en'), d, f);
    expect(rules(findings)).toEqual(['at/page-language-mismatch html']);
    const finding = findings[0]!;
    expect(finding.tier).toBe('needs-review');
    expect(finding.evidence.data).toMatchObject({
      basis: 'fallback',
      declared: 'en',
      detected: 'sw',
      detector: 'franc-min',
      primaryDetector: 'eld (small database)',
      primaryResult: 'unsure',
    });
    expect(finding.question).toMatch(/Swahili.*\?$/);
    // Without the fallback, eld alone can't judge the page.
    expect(judgeLanguageRead(ctx, page('en'), d)).toEqual([]);
  });

  it('leaves the correct pattern alone and counts it as checked', async () => {
    const [d, f] = await Promise.all([loadLanguageDetector(), loadFallbackDetector()]);
    expect(judgeLanguageRead(ctx, page('sw'), d, f)).toEqual([]);
    expect(pageLanguageGapOf(page('sw'), d, f)).toBeNull();
    expect(pageLanguageGapOf(page('sw'), d)).toBe('unsupported-language');
  });

  it('keeps the gap for a language neither detector knows', async () => {
    const [d, f] = await Promise.all([loadLanguageDetector(), loadFallbackDetector()]);
    const r = read({ html: { lang: 'cy', page: true } }, [['p', EN, 'html']]);
    expect(judgeLanguageRead(ctx, r, d, f)).toEqual([]);
    expect(pageLanguageGapOf(r, d, f)).toBe('unsupported-language');
  });
});

describe('incompleteReasonOf (ADR 0026 Amendment 1)', () => {
  it('reports too little text with its own reason, and an unknown language as incomplete', () => {
    expect(incompleteReasonOf('too-little-text')).toBe('too-little-text');
    expect(incompleteReasonOf('unsupported-language')).toBe('incomplete');
  });
});

describe('pageLanguageGapOf', () => {
  it('records a page whose text is too short to judge', async () => {
    const d = await loadLanguageDetector();
    const r = read({ html: { lang: 'en', page: true } }, [['h1', 'Sign in', 'html']]);
    expect(pageLanguageGapOf(r, d)).toBe('too-little-text');
    expect(judgeLanguageRead(ctx, r, d)).toEqual([]);
  });

  it('records a page in a language the detector does not know', async () => {
    const d = await loadLanguageDetector();
    const r = read({ html: { lang: 'cy', page: true } }, [
      ['p', 'Mae’r llyfrgell ar agor bob dydd o’r wythnos o naw tan chwech gyda’r nos.', 'html'],
    ]);
    expect(pageLanguageGapOf(r, d)).toBe('unsupported-language');
  });

  it('records nothing when no text takes the page language, or the text was read', async () => {
    const d = await loadLanguageDetector();
    expect(
      pageLanguageGapOf(
        read({ html: { lang: 'en', page: true }, '#q': { lang: 'fr' } }, [
          ['#q', 'Bonjour à tous', '#q'],
        ]),
        d,
      ),
    ).toBeNull();
    expect(pageLanguageGapOf(read({ html: { lang: 'en', page: true } }, []), d)).toBeNull();
    expect(
      pageLanguageGapOf(read({ html: { lang: 'en', page: true } }, [['p', EN, 'html']]), d),
    ).toBeNull();
  });

  it('pageTextOf returns the page element and the text that takes its language', () => {
    const r = read({ html: { lang: 'en', page: true }, '#q': { lang: 'fr' } }, [
      ['h1', 'Opening hours', 'html'],
      ['#q', 'Bonjour', '#q'],
      ['p', EN, 'html'],
    ]);
    expect(pageTextOf(r)).toEqual({
      el: { selector: 'html', html: '<html>', lang: 'en', page: true },
      texts: ['Opening hours', EN],
    });
  });
});
