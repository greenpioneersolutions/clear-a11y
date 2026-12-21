import {
  FocusStyleSampler,
  focusStyleGroups,
  focusStyleKey,
  outlineRemovedBy,
  pickFocusStyleRules,
  removesOutline,
  sheetName,
  type CdpRuleMatch,
} from './focus-style.js';

const stop = (over: Partial<{ focusStyle: string; region: string; frame: boolean }> = {}) => ({
  focusStyle: 'a.nav-link|',
  region: 'nav:body > nav',
  frame: false,
  tag: 'a',
  selector: '#home',
  ...over,
});

describe('focusStyleKey (#192 item 4)', () => {
  it('groups stops with the same style in the same region', () => {
    const measurable = { kind: 'measurable' } as const;
    expect(focusStyleKey(stop(), measurable)).toBe(
      focusStyleKey({ ...stop(), selector: '#pricing' }, measurable),
    );
  });

  it('separates regions, frames and hidden stops', () => {
    const m = { kind: 'measurable' } as const;
    const base = focusStyleKey(stop(), m);
    expect(focusStyleKey(stop({ region: 'footer:body > footer' }), m)).not.toBe(base);
    expect(focusStyleKey(stop({ frame: true }), m)).not.toBe(base);
    expect(focusStyleKey(stop(), { kind: 'hidden', reason: 'off-screen' })).not.toBe(base);
  });

  it('makes a stop without a signature its own group', () => {
    const m = { kind: 'measurable' } as const;
    const a = { ...stop(), focusStyle: undefined };
    expect(focusStyleKey(a, m)).not.toBe(focusStyleKey({ ...a, selector: '#other' }, m));
  });
});

describe('focusStyleGroups', () => {
  it('keeps groups and members in walk order', () => {
    const groups = focusStyleGroups([
      { index: 0, key: 'nav' },
      { index: 1, key: 'body' },
      { index: 2, key: 'nav' },
    ]);
    expect([...groups]).toEqual([
      ['nav', [0, 2]],
      ['body', [1]],
    ]);
  });
});

describe('FocusStyleSampler', () => {
  it('measures two stops of a style, then skips the rest when both were visible', () => {
    const s = new FocusStyleSampler(100);
    for (let i = 0; i < 2; i++) {
      expect(s.decide('nav')).toBe('measure');
      s.record('nav', 'visible');
    }
    expect(s.decide('nav')).toBe('same-style');
    expect(s.decide('nav')).toBe('same-style');
    expect(s.unmeasured()).toEqual({ sameStyle: 2, budget: 0 });
  });

  it('keeps measuring a style that failed or gave mixed results', () => {
    const s = new FocusStyleSampler(100);
    s.decide('footer');
    s.record('footer', 'none');
    s.decide('footer');
    s.record('footer', 'none');
    expect(s.decide('footer')).toBe('measure');
    const mixed = new FocusStyleSampler(100);
    mixed.decide('card');
    mixed.record('card', 'visible');
    mixed.decide('card');
    mixed.record('card', 'weak');
    expect(mixed.decide('card')).toBe('measure');
  });

  it('keeps a reserve for styles first seen late in the walk (a footer)', () => {
    const s = new FocusStyleSampler(10); // reserve: 2
    for (let i = 0; i < 8; i++) {
      expect(s.decide('content')).toBe('measure');
      s.record('content', 'none');
    }
    // The failing style stops at budget - reserve; a new style still gets its two.
    expect(s.decide('content')).toBe('budget');
    expect(s.decide('footer')).toBe('measure');
    s.record('footer', 'none');
    expect(s.decide('footer')).toBe('measure');
    s.record('footer', 'none');
    expect(s.count).toBe(10);
    expect(s.decide('other')).toBe('budget');
    expect(s.unmeasured()).toEqual({ sameStyle: 0, budget: 2 });
  });

  it('spends no budget on stops it could not measure', () => {
    const s = new FocusStyleSampler(1);
    s.decide('tiny');
    s.record('tiny', null);
    expect(s.count).toBe(0);
    expect(s.decide('nav')).toBe('measure');
  });
});

describe('removesOutline', () => {
  it.each([
    ['outline', 'none', true],
    ['outline', '0', true],
    ['outline', '0px solid red', false],
    ['outline', '0 none', true],
    ['outline', '2px solid #1a5fb4', false],
    ['outline-style', 'none', true],
    ['outline-width', '0px', true],
    ['outline-width', '0.0rem', true],
    ['outline-width', '2px', false],
    ['outline-color', 'transparent', true],
    ['box-shadow', 'none', false],
  ])('%s: %s -> %s', (name, value, expected) => {
    expect(removesOutline(name, value)).toBe(expected);
  });

  it('stays fast on a long adversarial value', () => {
    const value = `${'0'.repeat(50_000)}!`;
    const t = Date.now();
    expect(removesOutline('outline-width', value)).toBe(false);
    expect(Date.now() - t).toBeLessThan(200);
  });
});

const match = (
  selector: string,
  props: [string, string][],
  { origin = 'regular', sheet = 'sheet-1', line = 11 } = {},
): CdpRuleMatch => ({
  rule: {
    styleSheetId: sheet,
    origin,
    selectorList: { selectors: [{ text: selector, range: { startLine: line } }], text: selector },
    style: {
      cssProperties: props.map(([name, value]) => ({ name, value, range: { startLine: line } })),
      range: { startLine: line },
    },
  },
  matchingSelectors: [0],
});

describe('pickFocusStyleRules (#192 item 3)', () => {
  const sheets = new Map([
    ['sheet-1', { sourceURL: 'http://localhost/keyboard/page.html', startLine: 5 }],
    ['sheet-2', { sourceURL: 'http://localhost/css/app.css?v=3', startLine: 0 }],
  ]);

  it('names the focus rule that removes the outline, with its sheet and line', () => {
    const rules = pickFocusStyleRules(
      [
        match('a', [['color', '#1a1a1a']]),
        match('nav a:focus', [['outline', 'none']], { line: 6 }),
      ],
      sheets,
    );
    expect(rules).toEqual([
      {
        selector: 'nav a:focus',
        declarations: 'outline: none',
        source: { url: 'http://localhost/keyboard/page.html', line: 12 },
        removesOutline: true,
        focusRule: true,
      },
    ]);
    expect(outlineRemovedBy(rules)).toBe(
      'The outline is removed by `nav a:focus { outline: none }` (page.html, line 12).',
    );
  });

  it('keeps the winning rules first and leaves out user-agent rules', () => {
    const rules = pickFocusStyleRules(
      [
        match(':focus-visible', [['outline', 'auto 1px -webkit-focus-ring-color']], {
          origin: 'user-agent',
        }),
        match('.btn', [['outline', '0']], { sheet: 'sheet-2', line: 211 }),
        match('.btn:focus', [['box-shadow', '0 0 0 1px #eee']], { sheet: 'sheet-2', line: 300 }),
      ],
      sheets,
    );
    expect(rules.map((r) => r.selector)).toEqual(['.btn:focus', '.btn']);
    // A focus rule that draws something wins over the earlier removal: no sentence.
    expect(outlineRemovedBy(rules)).toBe('');
    expect(sheetName(rules[1]?.source?.url ?? '')).toBe('app.css');
  });

  it('skips rules that neither name a focus state nor remove the outline', () => {
    expect(pickFocusStyleRules([match('.card', [['border', '1px solid #ccc']])], sheets)).toEqual(
      [],
    );
  });

  it('gives no source for a rule without a stylesheet', () => {
    const [rule] = pickFocusStyleRules(
      [match('a:focus', [['outline', 'none']], { sheet: 'unknown' })],
      sheets,
    );
    expect(rule?.source).toBeUndefined();
    expect(outlineRemovedBy(rule ? [rule] : [])).toBe(
      'The outline is removed by `a:focus { outline: none }`.',
    );
  });
});

describe('sheetName', () => {
  it('keeps the file name of a URL', () => {
    expect(sheetName('https://example.com/a/b/site.css#x')).toBe('site.css');
    expect(sheetName('https://example.com/')).toBe('https://example.com/');
  });
});
