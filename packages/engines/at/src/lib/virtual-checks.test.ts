import { capVirtualTier, virtualFindings } from './virtual-checks.js';
import { toClassicScript, virtualReaderScript, walkInPage } from './virtual-reader.js';
import type { VirtualReading } from './spoken.js';

const ctx = {
  url: 'http://x/',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 800 },
};
const empty: VirtualReading = { items: [], headings: [], landmarks: [], truncated: false };

describe('virtual screen reader', () => {
  it('turns an ES module bundle into a script that sets a window global', () => {
    const script = toClassicScript(
      'var a=1,b=2;export{a as Virtual,b as virtual};\n//# sourceMappingURL=x.map',
      '__vsr',
    );
    const w: Record<string, unknown> = {};
    new Function('window', script)(w);
    expect(w['__vsr']).toEqual({ Virtual: 1, virtual: 2 });
    expect(script).not.toContain('export{');
    expect(script).not.toContain('sourceMappingURL');
  });

  it('fails loudly when the bundle has no export clause', () => {
    expect(() => toClassicScript('var a = 1;', '__vsr')).toThrow(/no export clause/);
  });

  it('only accepts plain identifiers in the export clause, so nothing else becomes code', () => {
    expect(() => toClassicScript('var a=1;export{a as "x-y"};', '__vsr')).toThrow(/identifier/);
    expect(() => toClassicScript('var a=1;export{alert(1)||a as x};', '__vsr')).toThrow(
      /identifier/,
    );
    expect(() => toClassicScript('var a=1;export{a as x};', 'window.x')).toThrow(/identifier/);
  });

  describe('reading a page whose globals are missing', () => {
    afterEach(() => vi.unstubAllGlobals());
    const helpers = { selector: () => '', isVisible: () => true };

    it('throws when the bundle global is missing, instead of an empty reading', async () => {
      vi.stubGlobal('window', { __clearA11y: helpers });
      await expect(walkInPage({ maxStops: 10 })).rejects.toThrow(/bundle is not loaded/);
    });

    it('throws when the page helpers are missing', async () => {
      vi.stubGlobal('window', { __clearA11yVsr: { virtual: {} } });
      await expect(walkInPage({ maxStops: 10 })).rejects.toThrow(/helpers are not installed/);
    });
  });

  it('loads the installed bundle', () => {
    const script = virtualReaderScript();
    expect(script).toContain('window.__clearA11yVsr=');
    expect(script.length).toBeGreaterThan(100_000);
  });

  it('never reports a violation', () => {
    expect(capVirtualTier('violation')).toBe('likely');
    expect(capVirtualTier('likely')).toBe('likely');
    expect(capVirtualTier('needs-review')).toBe('needs-review');
  });

  it('builds findings with the spoken phrase and their source', () => {
    const findings = virtualFindings(ctx, {
      ...empty,
      headings: [
        { phrase: 'heading, Shop, level 1', selector: 'h1' },
        { phrase: 'heading, level 2', selector: '#empty' },
      ],
      landmarks: [
        { phrase: 'navigation', selector: '#a' },
        { phrase: 'navigation', selector: '#b' },
      ],
    });
    expect(findings.map((f) => `${f.ruleId} ${f.target.selector} ${f.tier}`)).toEqual([
      'at/heading-outline #empty likely',
      'at/landmark-navigation #b needs-review',
    ]);
    for (const f of findings) {
      expect(f.evidence.data).toMatchObject({ source: 'virtual-screen-reader' });
      expect(f.evidence.announcement).toBeTruthy();
      expect(f.tier).not.toBe('violation');
    }
    expect(findings[1]?.evidence.data).toMatchObject({ same: ['#a'] });
  });

  it('reports nothing for a page that reads in order', () => {
    expect(
      virtualFindings(ctx, {
        ...empty,
        items: [
          { index: 0, phrase: 'heading, Shop, level 1', selector: 'h1' },
          { index: 1, phrase: 'link, Basket', selector: '#basket' },
        ],
        headings: [{ phrase: 'heading, Shop, level 1', selector: 'h1' }],
        landmarks: [{ phrase: 'main', selector: 'main' }],
      }),
    ).toEqual([]);
  });

  it('asks one outline question per page, not one per heading', () => {
    const findings = virtualFindings(ctx, {
      ...empty,
      items: [
        { index: 0, phrase: 'heading, Help, level 1', selector: 'h1' },
        { index: 1, phrase: 'heading, Section 1, level 2', selector: '#heading-1' },
        {
          index: 2,
          phrase: 'Orders usually arrive in 3 to 5 working days.',
          selector: 'p',
          text: true,
        },
        { index: 3, phrase: 'heading, Section 2, level 2', selector: '#heading-2' },
        { index: 4, phrase: 'You can return unused items.', selector: 'p', text: true },
        { index: 5, phrase: 'heading, More, level 2', selector: '#heading-3' },
        { index: 6, phrase: 'heading, Prices, level 4', selector: '#prices' },
      ],
      headings: [
        { phrase: 'heading, Help, level 1', selector: 'h1' },
        { phrase: 'heading, Section 1, level 2', selector: '#heading-1' },
        { phrase: 'heading, Section 2, level 2', selector: '#heading-2' },
        { phrase: 'heading, More, level 2', selector: '#heading-3' },
        { phrase: 'heading, Prices, level 4', selector: '#prices' },
      ],
    });
    expect(findings.map((f) => `${f.ruleId} ${f.target.selector} ${f.tier} [${f.wcag}]`)).toEqual([
      'at/heading-outline #heading-1 needs-review [1.3.1,2.4.6]',
    ]);
    const [f] = findings;
    expect(f?.question).toMatch(/Does each heading say what its section is about/);
    expect(f?.message).toContain('"Section 1" gives a number, not a topic');
    expect(f?.message).toContain('"More" names no topic');
    expect(f?.message).toContain('h4 "Prices" comes straight after h2 "More"');
    expect(f?.fix).toContain('"Orders usually arrive in 3 to 5 working days."');
    expect(f?.fix).toContain('make "Prices" an h3');
    expect(f?.evidence.data).toMatchObject({
      source: 'virtual-screen-reader',
      problem: 'outline',
      sections: expect.arrayContaining([
        { level: 2, heading: 'Section 1', lead: 'Orders usually arrive in 3 to 5 working days.' },
      ]),
    });
  });

  it('keeps a skipped level alone as a 1.3.1 question on that heading', () => {
    const findings = virtualFindings(ctx, {
      ...empty,
      headings: [
        { phrase: 'heading, Ridge runner, level 1', selector: 'h1' },
        { phrase: 'heading, Description, level 2', selector: '#d' },
        { phrase: 'heading, Specifications, level 4', selector: '#specs-heading' },
      ],
    });
    expect(findings.map((f) => `${f.target.selector} ${f.tier} [${f.wcag}]`)).toEqual([
      '#specs-heading needs-review [1.3.1]',
    ]);
  });

  it('does not ask about vague words alone', () => {
    expect(
      virtualFindings(ctx, {
        ...empty,
        headings: [
          { phrase: 'heading, Clear A11Y, level 1', selector: 'h1' },
          { phrase: 'heading, Results, level 2', selector: '#r' },
          { phrase: 'heading, Details, level 2', selector: '#d' },
        ],
      }),
    ).toEqual([]);
  });

  it('does not ask about a skip to the only heading below the h1', () => {
    expect(
      virtualFindings(ctx, {
        ...empty,
        headings: [
          { phrase: 'heading, Uninformative link text, level 1', selector: 'h1' },
          { phrase: 'heading, Polar bear, level 4', selector: 'h4' },
        ],
      }),
    ).toEqual([]);
  });

  it('lists a lone skip when another problem asks the outline question', () => {
    const findings = virtualFindings(ctx, {
      ...empty,
      headings: [
        { phrase: 'heading, Help, level 1', selector: 'h1' },
        { phrase: 'heading, Section 1, level 4', selector: '#heading-1' },
      ],
    });
    expect(findings.map((f) => `${f.target.selector} ${f.tier} [${f.wcag}]`)).toEqual([
      '#heading-1 needs-review [1.3.1,2.4.6]',
    ]);
    expect(findings[0]?.message).toContain('h4 "Section 1" comes straight after h1 "Help"');
    expect(findings[0]?.evidence.data).toMatchObject({
      problems: expect.arrayContaining([
        {
          kind: 'skipped',
          heading: 'Section 1',
          level: 4,
          selector: '#heading-1',
          from: 1,
          to: 4,
          lone: true,
        },
      ]),
    });
  });
});
