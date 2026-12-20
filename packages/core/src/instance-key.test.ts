import { createFinding, type Finding, type FindingInput } from './finding.js';
import {
  groupByInstance,
  htmlSignature,
  INSTANCE_KEY_VERSION,
  instanceKey,
  instanceKeyOf,
  normalizeSelector,
  normalizeSourceFile,
} from './instance-key.js';

const finding = (overrides: Partial<FindingInput> = {}): Finding =>
  createFinding({
    ruleId: 'static/button-name',
    wcag: ['4.1.2'],
    tier: 'likely',
    confidence: 0.8,
    engine: 'engine-static',
    page: { url: 'https://shop.test/' },
    target: { selector: 'button' },
    message: 'The button has no accessible name.',
    ...overrides,
  });

const SEARCH_BUTTON = (id: string, label: string) =>
  `<button id="${id}" class="icon-btn icon-btn--ghost" type="button" aria-label="${label}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M1 2"></path></svg></button>`;

describe('instanceKeyOf: the same problem repeated across pages', () => {
  it('gives one key for the same component on different pages, states and viewports', () => {
    const home = finding({
      page: { url: 'https://shop.test/' },
      target: { selector: '#hdr-1 > button', role: 'button' },
      evidence: { html: SEARCH_BUTTON('hdr-1-btn', 'Search') },
    });
    const product = finding({
      page: { url: 'https://shop.test/products/42', state: 'menu:open', viewport: 'mobile' },
      target: { selector: 'div:nth-child(4) > header > button', role: 'button' },
      evidence: { html: SEARCH_BUTTON(':r7:', 'Search the shop') },
      tier: 'violation',
      confidence: 0.95,
      message: 'Another message.',
    });
    const a = instanceKeyOf(home);
    const b = instanceKeyOf(product);
    expect(a.basis).toBe('html');
    expect(a.key).toBe(b.key);
    expect(a.signature).toBe(b.signature);
    expect(instanceKey(home)).toBe(a.key);
  });

  it('gives different keys to different components that break the same rule', () => {
    const search = finding({ evidence: { html: SEARCH_BUTTON('a', 'Search') } });
    const close = finding({
      evidence: {
        html: '<button class="modal__close" type="button"><svg aria-hidden="true"></svg></button>',
      },
    });
    expect(instanceKey(search)).not.toBe(instanceKey(close));
  });

  it('gives different keys to the same component under different rules', () => {
    const html = SEARCH_BUTTON('a', 'Search');
    const name = finding({ evidence: { html } });
    const size = finding({ ruleId: 'visual/target-size', wcag: ['2.5.8'], evidence: { html } });
    expect(instanceKey(name)).not.toBe(instanceKey(size));
  });

  it('gives different keys when the role differs', () => {
    const html = '<div class="tile" tabindex="0">A</div>';
    const asButton = finding({ target: { selector: '.tile', role: 'button' }, evidence: { html } });
    const asLink = finding({ target: { selector: '.tile', role: 'link' }, evidence: { html } });
    expect(instanceKey(asButton)).not.toBe(instanceKey(asLink));
  });

  it('does not depend on id, tier, confidence, engine message, page, state or viewport', () => {
    const base = finding({ evidence: { html: SEARCH_BUTTON('x', 'Search') } });
    const other = finding({
      id: 'custom-id',
      tier: 'needs-review',
      question: 'Is it named?',
      confidence: 0.4,
      message: 'Different words.',
      fix: 'Add a name.',
      page: { url: 'https://other.test/a', state: 'modal:open', viewport: 'tablet' },
      evidence: { html: SEARCH_BUTTON('y', 'Find'), screenshot: 'crop.png', data: { n: 1 } },
    });
    expect(instanceKey(other)).toBe(instanceKey(base));
  });

  it('is a hex hash and states its version', () => {
    expect(INSTANCE_KEY_VERSION).toBe(1);
    expect(instanceKey(finding())).toMatch(/^[0-9a-f]{14}$/);
  });

  it('accepts a minimal object with only the fields it reads', () => {
    const k = instanceKeyOf({ ruleId: 'r/x', target: { selector: 'main  >  a' } });
    expect(k).toMatchObject({ ruleId: 'r/x', basis: 'selector' });
    expect(k.signature).toContain('sel:main > a');
  });
});

describe('instanceKeyOf: source location first', () => {
  const src = (file: string, line: number, column?: number) => ({
    file,
    line,
    ...(column ? { column } : {}),
  });

  it('groups findings that map to the same file and line, whatever the page', () => {
    const a = finding({
      page: { url: 'https://shop.test/' },
      target: { selector: '#a' },
      source: src('src/components/Card.tsx', 12, 5),
    });
    const b = finding({
      page: { url: 'https://shop.test/sale' },
      target: { selector: 'main > div:nth-child(9) > a' },
      source: src('./src\\components\\Card.tsx', 12, 5),
    });
    expect(instanceKeyOf(a).basis).toBe('source');
    expect(instanceKey(a)).toBe(instanceKey(b));
  });

  it('separates different lines, columns and files', () => {
    const at = (s: ReturnType<typeof src>) => instanceKey(finding({ source: s }));
    const base = at(src('src/Card.tsx', 12, 5));
    expect(at(src('src/Card.tsx', 13, 5))).not.toBe(base);
    expect(at(src('src/Card.tsx', 12, 9))).not.toBe(base);
    expect(at(src('src/Tile.tsx', 12, 5))).not.toBe(base);
  });

  it('keeps two different elements apart when both map to the same ancestor location', () => {
    const source = src('src/Card.tsx', 3);
    const link = finding({ source, evidence: { html: '<a class="card__link" href="/a">A</a>' } });
    const cta = finding({ source, evidence: { html: '<button class="card__cta">Buy</button>' } });
    expect(instanceKey(link)).not.toBe(instanceKey(cta));
    // The same element on another page still groups.
    const link2 = finding({
      source,
      page: { url: 'https://shop.test/b' },
      evidence: { html: '<a class="card__link" href="/b">B</a>' },
    });
    expect(instanceKey(link2)).toBe(instanceKey(link));
  });

  it('ignores the selector when the source is known', () => {
    const source = src('src/Nav.tsx', 8);
    const a = finding({ source, target: { selector: '#nav-1 > a' } });
    const b = finding({ source, target: { selector: 'footer > a' } });
    expect(instanceKey(a)).toBe(instanceKey(b));
  });
});

describe('instanceKeyOf: html and selector fallbacks', () => {
  it('falls back to the selector when the html says too little about the element', () => {
    const nav = finding({
      target: { selector: 'nav > a' },
      evidence: { html: '<a href="/about">About</a>' },
    });
    const footer = finding({
      target: { selector: 'footer > a' },
      evidence: { html: '<a href="/terms">Terms</a>' },
    });
    expect(instanceKeyOf(nav).basis).toBe('selector');
    expect(instanceKey(nav)).not.toBe(instanceKey(footer));
    const navOnOtherPage = finding({
      page: { url: 'https://shop.test/other' },
      target: { selector: 'nav  >  a' },
      evidence: { html: '<a href="/help">Help</a>' },
    });
    expect(instanceKey(navOnOtherPage)).toBe(instanceKey(nav));
  });

  it('uses the selector when there is no html, and treats blank html as none', () => {
    expect(instanceKeyOf(finding({ target: { selector: '#q' } })).basis).toBe('selector');
    const blank = finding({ target: { selector: '#q' }, evidence: { html: '   ' } });
    expect(instanceKeyOf(blank).basis).toBe('selector');
    expect(instanceKey(blank)).toBe(instanceKey(finding({ target: { selector: '#q' } })));
  });

  it('groups selector-only findings whose positions differ', () => {
    const a = finding({ target: { selector: 'ul.menu > li:nth-child(2) > a' } });
    const b = finding({ target: { selector: 'ul.menu>li:nth-child(7)>a' } });
    expect(instanceKey(a)).toBe(instanceKey(b));
  });

  it('keeps selector ids, so different elements stay apart', () => {
    const a = finding({ target: { selector: '#search' } });
    const b = finding({ target: { selector: '#menu' } });
    expect(instanceKey(a)).not.toBe(instanceKey(b));
  });
});

describe('htmlSignature', () => {
  it('strips text, ids and attribute values other than class, role and type', () => {
    const a = htmlSignature(
      '<a id="x1" class="btn primary" role="button" href="/a" aria-label="Go">Go <b>now</b></a>',
    );
    const b = htmlSignature(
      '<a id="y2" class="primary btn btn" role="BUTTON" href="/b" aria-label="Leave">Bye <b>!</b></a>',
    );
    expect(a).toBe(b);
    expect(a).toBe('a.btn.primary[aria-label][href][role=button](b)');
  });

  it('keeps attribute names, so a variant with an extra attribute is a different signature', () => {
    expect(htmlSignature('<img class="logo" src="a.png" alt="Logo">')).not.toBe(
      htmlSignature('<img class="logo" src="a.png">'),
    );
  });

  it('keeps class tokens exactly, so different utility classes stay apart', () => {
    expect(htmlSignature('<p class="text-gray-400">a</p>')).not.toBe(
      htmlSignature('<p class="text-gray-600">a</p>'),
    );
  });

  it('is case-insensitive for tag and attribute names', () => {
    expect(htmlSignature('<BUTTON CLASS="x" TYPE="Submit">Go</BUTTON>')).toBe(
      htmlSignature('<button class="x" type="submit">Go</button>'),
    );
  });

  it('counts a run of identical siblings once, so lists of different length match', () => {
    const list = (n: number) =>
      `<ul class="crumbs">${Array.from({ length: n }, (_, i) => `<li class="crumb"><a href="/${i}">${i}</a></li>`).join('')}</ul>`;
    expect(htmlSignature(list(3))).toBe(htmlSignature(list(5)));
    expect(htmlSignature(list(3))).toBe('ul.crumbs(li.crumb(a[href]))');
  });

  it('keeps the order of different children', () => {
    expect(htmlSignature('<div class="c"><img src="a"><span>x</span></div>')).not.toBe(
      htmlSignature('<div class="c"><span>x</span><img src="a"></div>'),
    );
  });

  it('handles void and self-closing elements', () => {
    expect(htmlSignature('<label class="f">Name <input type="text" name="n"> <br></label>')).toBe(
      'label.f(input[name][type=text],br)',
    );
    expect(htmlSignature('<svg class="i"><path d="M0"/><circle r="1"/></svg>')).toBe(
      'svg.i(path[d],circle[r])',
    );
  });

  it('ignores comments and the contents of script, style and textarea', () => {
    expect(
      htmlSignature(
        '<div class="w"><!-- <span class="x"> --><script>if (a<b) {}</script><textarea class="t"><b>hi</b></textarea></div>',
      ),
    ).toBe('div.w(script,textarea.t)');
  });

  it('tolerates truncated snippets and stray end tags', () => {
    expect(
      htmlSignature('<div class="card"><p class="card__body">Some long text that was cu…'),
    ).toBe('div.card(p.card__body)');
    expect(htmlSignature('<span class="s"></b>x</span>')).toBe('span.s');
    expect(() => htmlSignature('<a class="x" href="/very/long/pa…')).not.toThrow();
  });

  it('keeps attribute values in either quote style and unquoted', () => {
    expect(htmlSignature(`<input type='checkbox' class=box>`)).toBe('input.box[type=checkbox]');
  });

  it('keeps an unclosed script, style or textarea start tag as written', () => {
    expect(htmlSignature('<div class="w"><script src="a.js"')).toBe('div.w(script[src])');
    expect(htmlSignature('<div class="w"><style>p { color: red }')).toBe('div.w(style)');
  });

  it('runs in linear time on hostile markup', () => {
    // Page content is untrusted: a run of start tags that never close must not take quadratic time.
    const hostile = [
      '<script'.repeat(100_000),
      '<textarea>'.repeat(100_000),
      '<style></style '.repeat(100_000),
    ];
    for (const html of hostile) {
      const start = performance.now();
      htmlSignature(html);
      expect(performance.now() - start).toBeLessThan(1000);
    }
  });

  it('returns undefined when there is no element', () => {
    expect(htmlSignature('')).toBeUndefined();
    expect(htmlSignature('just text')).toBeUndefined();
    expect(htmlSignature('<!-- only a comment -->')).toBeUndefined();
  });
});

describe('normalizeSelector', () => {
  it('collapses whitespace around combinators', () => {
    expect(normalizeSelector('  main>div   +  p ~a  b ')).toBe('main > div + p ~ a b');
  });

  it('replaces positional indexes with *', () => {
    expect(normalizeSelector('li:nth-child(3) > a:nth-of-type(2n+1), p:NTH-LAST-CHILD( 2 )')).toBe(
      'li:nth-child(*) > a:nth-of-type(*), p:nth-last-child(*)',
    );
  });

  it('leaves combinator characters inside attribute selectors and strings alone', () => {
    expect(normalizeSelector('a[class~="x"]>b[title="a > b"]')).toBe(
      'a[class~="x"] > b[title="a > b"]',
    );
  });

  it('leaves an unclosed positional pseudo-class as written', () => {
    expect(normalizeSelector('li:nth-child(2) > a:nth-of-type(3')).toBe(
      'li:nth-child(*) > a:nth-of-type(3',
    );
  });

  it('runs in linear time on hostile selectors', () => {
    // Selectors can echo untrusted page markup: unclosed :nth-child( runs must not be quadratic.
    const hostile = [':nth-child('.repeat(100_000), ':NTH-LAST-OF-TYPE(x'.repeat(100_000)];
    for (const selector of hostile) {
      const start = performance.now();
      normalizeSelector(selector);
      expect(performance.now() - start).toBeLessThan(1000);
    }
  });

  it('keeps the shadow-root separator', () => {
    expect(normalizeSelector('my-app>>>div:nth-child(2)>button')).toBe(
      'my-app >>> div:nth-child(*) > button',
    );
  });
});

describe('normalizeSourceFile', () => {
  it('uses forward slashes and drops a leading ./', () => {
    expect(normalizeSourceFile('.\\src\\App.tsx')).toBe('src/App.tsx');
    expect(normalizeSourceFile('./src//App.tsx')).toBe('src/App.tsx');
    expect(normalizeSourceFile(' src/App.tsx ')).toBe('src/App.tsx');
  });
});

describe('groupByInstance', () => {
  it('groups repeated problems and counts their pages', () => {
    const header = (url: string, viewport = 'desktop') =>
      finding({
        page: { url, viewport },
        evidence: { html: SEARCH_BUTTON(url, 'Search') },
      });
    const other = finding({
      page: { url: 'https://shop.test/b' },
      evidence: { html: '<button class="modal__close"></button>' },
    });
    const findings = [
      header('https://shop.test/a'),
      other,
      header('https://shop.test/b'),
      header('https://shop.test/a', 'mobile'),
    ];
    const groups = groupByInstance(findings);
    expect(groups).toHaveLength(2);
    const [first, second] = groups;
    expect(first?.findings).toEqual([findings[0], findings[2], findings[3]]);
    expect(first?.pages).toEqual(['https://shop.test/a', 'https://shop.test/b']);
    expect(first?.ruleId).toBe('static/button-name');
    expect(first?.basis).toBe('html');
    expect(first?.key).toBe(instanceKey(findings[0] as Finding));
    expect(second?.findings).toEqual([other]);
    expect(second?.pages).toEqual(['https://shop.test/b']);
  });

  it('returns no groups for no findings', () => {
    expect(groupByInstance([])).toEqual([]);
  });
});
