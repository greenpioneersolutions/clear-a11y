import { KNOWLEDGE } from '@clear-a11y/knowledge';
import { searchIndex } from '@clear-a11y/ui';
import { reportData } from '../../test/report-data.js';
import { hostileFinding, sampleResult, XSS } from '../../test/sample.js';
import { jsonForScript } from './app-data.js';
import { toHtml } from './to-html.js';

describe('jsonForScript', () => {
  it('escapes everything that could end the script element or a JavaScript string', () => {
    const value = { a: XSS.script, b: XSS.style, c: '\u2028\u2029', d: '&<>' };
    const out = jsonForScript(value);
    expect(out).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(out)).toEqual(value);
  });
});

describe('report app data', () => {
  const data = reportData(toHtml(sampleResult()));

  it('lists findings in report order with what the app needs', () => {
    expect(data.v).toBe(1);
    expect(data.findings.map((f) => f.n)).toEqual([1, 2, 3]);
    expect(data.findings[0]).toEqual({
      n: 1,
      tier: 'violation',
      ruleId: 'static/image-alt',
      title: expect.any(String),
      // Our image-alt page's fix summary, shown instead of axe-core's one-line description.
      fix: KNOWLEDGE.rules.find((r) => r.id === 'static/image-alt')?.fix,
      source: 'src/pages/Home.tsx:12',
      url: 'http://127.0.0.1:4173/a.html',
      pageLabel: '127.0.0.1:4173/a.html',
      state: 'default',
      viewport: 'desktop',
      selector: '#hero',
      wcag: ['1.1.1'],
      focusPath: false,
      readingOrder: false,
      question: false,
    });
    expect(data.findings[1]).toMatchObject({
      ruleId: 'keyboard/focus-order-backward',
      focusPath: true,
    });
    expect(data.findings[2]).toMatchObject({
      ruleId: 'keyboard/skip-link-missing',
      question: true,
    });
    expect(data.sc['1.1.1']).toBe('1.1.1 Non-text Content');
    expect(Object.keys(data.sc)).toEqual(['1.1.1', '1.3.2', '2.4.1', '2.4.3']);
    expect(data.pageViews).toBe(2);
  });

  it('indexes problems, pages, criteria, findings and views', () => {
    const first = (q: string) => searchIndex(data.search, q)[0];
    expect(first('image')).toMatchObject({
      kind: 'problem',
      href: '#findings/problem/static%2Fimage-alt',
    });
    expect(searchIndex(data.search, 'form.html').map((h) => h.kind)).toContain('page');
    expect(
      searchIndex(data.search, '2.4.1').some(
        (h) => h.kind === 'wcag' && h.href === '#findings/wcag/2.4.1',
      ),
    ).toBe(true);
    expect(searchIndex(data.search, 'hero').some((h) => h.href === '#finding-1')).toBe(true);
    expect(first('review')).toMatchObject({ kind: 'view', href: '#review-queue' });
    expect(first('focus paths')).toMatchObject({ kind: 'view', href: '#focus-paths' });
  });

  it('keeps hostile page text as data', () => {
    const hostile = reportData(toHtml(sampleResult([hostileFinding()])));
    expect(hostile.findings[0]?.selector).toBe(`#${XSS.attr}`);
    expect(hostile.findings[0]?.url).toBe(XSS.js);
  });
});
