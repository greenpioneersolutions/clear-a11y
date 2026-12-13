import { judgeLanguageRead, type RawLanguageRead, type RawSegment } from './language-checks.js';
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
