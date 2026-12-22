import {
  analyticsGaps,
  analyticsUnchecked,
  coveredPageKeys,
  coveredPageViews,
  hashPage,
  pageKey,
  pageViewCoverage,
  uncheckedPageKeys,
} from './page-hash.js';

describe('pageKey', () => {
  it('keeps origin and path and drops query and fragment', () => {
    expect(pageKey('https://a.test/cart?session=1#top', 'default', 'desktop')).toBe(
      'desktop default https://a.test/cart',
    );
  });

  it('falls back to the raw string without ? and # when the URL does not parse', () => {
    expect(pageKey('not a url?x=1#y', 'menu', 'mobile')).toBe('mobile menu not a url');
  });
});

describe('pageKey: Storybook stories', () => {
  const story = (id: string, rest = '&viewMode=story') =>
    pageKey(`repo:storybook-static/iframe.html?id=${id}${rest}`, 'default', 'desktop');

  it('keeps the story id so two stories get different keys', () => {
    expect(story('button--primary')).not.toBe(story('button--secondary'));
    expect(story('button--primary')).toBe(
      'desktop default repo:storybook-static/iframe.html?id=button--primary',
    );
  });

  it('ignores viewMode and other parameters', () => {
    expect(story('button--primary', '&viewMode=docs&x=1#top')).toBe(story('button--primary'));
  });

  it('keeps the id on http URLs too and still drops the query elsewhere', () => {
    expect(pageKey('http://127.0.0.1:6006/iframe.html?id=a--b&viewMode=story', 's', 'd')).toBe(
      'd s http://127.0.0.1:6006/iframe.html?id=a--b',
    );
    expect(pageKey('https://a.test/page?id=7#x', 's', 'd')).toBe('d s https://a.test/page');
  });
});

describe('hashPage', () => {
  it('is stable, salt-dependent and 32 lowercase hex characters', () => {
    const key = pageKey('https://a.test/cart', 'default', 'desktop');
    expect(hashPage('salt', key)).toBe(hashPage('salt', key));
    expect(hashPage('salt', key)).not.toBe(hashPage('other', key));
    expect(hashPage('salt', key)).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('coveredPageKeys', () => {
  it('skips load errors and engine-error pages, expands states, dedupes and sorts', () => {
    const keys = coveredPageKeys({
      pages: [
        { url: 'https://a.test/b?x=1', viewport: 'desktop', states: ['default', 'menu'] },
        { url: 'https://a.test/b?x=2', viewport: 'desktop', states: ['default'] },
        { url: 'https://a.test/a', viewport: 'desktop', states: ['default'] },
        { url: 'https://a.test/down', viewport: 'desktop', states: ['default'], error: 'boom' },
        { url: 'https://a.test/c', viewport: 'mobile', states: ['default'] },
      ],
      errors: [
        {
          url: 'https://a.test/c',
          state: 'default',
          viewport: 'mobile',
          engine: 'engine-visual',
          message: 'x',
        },
      ],
    });
    expect(keys).toEqual([
      'desktop default https://a.test/a',
      'desktop default https://a.test/b',
      'desktop menu https://a.test/b',
    ]);
  });
});

describe('coveredPageKeys: time budgets (ADR 0026)', () => {
  it('leaves out page views an engine reported as cut short', () => {
    const keys = coveredPageKeys({
      pages: [
        { url: 'https://a.test/a', viewport: 'desktop', states: ['default', 'menu'] },
        { url: 'https://a.test/b', viewport: 'desktop', states: ['default'] },
      ],
      errors: [],
      incompletePages: [
        {
          url: 'https://a.test/a',
          state: 'menu',
          viewport: 'desktop',
          engine: 'engine-at',
          reason: 'time-budget',
        },
      ],
    });
    expect(keys).toEqual(['desktop default https://a.test/a', 'desktop default https://a.test/b']);
  });

  it('keeps page views only an opt-in engine left unfinished: its family flag covers them', () => {
    const entry = (engine: string) => ({
      url: 'https://a.test/b',
      state: 'default',
      viewport: 'desktop',
      engine,
      reason: 'cap' as const,
      ruleId: 'x/y',
    });
    const pages = [{ url: 'https://a.test/b', viewport: 'desktop', states: ['default'] }];
    for (const engine of ['ai-judges', 'engine-pdf', 'persona'])
      expect(coveredPageKeys({ pages, errors: [], incompletePages: [entry(engine)] })).toEqual([
        'desktop default https://a.test/b',
      ]);
    expect(
      coveredPageKeys({ pages, errors: [], incompletePages: [entry('engine-keyboard')] }),
    ).toEqual([]);
    // A ScanError still leaves the page view out, opt-in engine or not.
    expect(coveredPageKeys({ pages, errors: [{ ...entry('ai-judges'), message: 'x' }] })).toEqual(
      [],
    );
  });

  it('keeps page views a rule had too little text to judge: not a gap (Amendment 1)', () => {
    const pages = [{ url: 'https://a.test/b', viewport: 'desktop', states: ['default'] }];
    const short = {
      url: 'https://a.test/b',
      state: 'default',
      viewport: 'desktop',
      engine: 'engine-at',
      reason: 'too-little-text' as const,
      ruleId: 'at/page-language-mismatch',
    };
    expect(coveredPageKeys({ pages, errors: [], incompletePages: [short] })).toEqual([
      'desktop default https://a.test/b',
    ]);
    expect(
      coveredPageKeys({
        pages,
        errors: [],
        incompletePages: [short, { ...short, reason: 'cap', ruleId: 'at/other' }],
      }),
    ).toEqual([]);
    // The run event lists it as unchecked instead (Amendment 2).
    expect(analyticsUnchecked([short])).toEqual([short]);
    expect(
      uncheckedPageKeys([short], coveredPageViews({ pages, errors: [], incompletePages: [short] })),
    ).toEqual([{ ruleId: 'at/page-language-mismatch', key: 'desktop default https://a.test/b' }]);
    // The event's fallback over its cap counts it as a gap, as before Amendment 1.
    expect(
      coveredPageKeys({ pages, errors: [], incompletePages: [short] }, { uncheckedAsGaps: true }),
    ).toEqual([]);
  });

  it('keeps a too-little-text entry without a rule id a gap: unchecked can only name rules (Amendment 2)', () => {
    const pages = [{ url: 'https://a.test/b', viewport: 'desktop', states: ['default'] }];
    const engineWide = {
      url: 'https://a.test/b',
      state: 'default',
      viewport: 'desktop',
      engine: 'engine-at',
      reason: 'too-little-text' as const,
    };
    expect(analyticsGaps([engineWide])).toEqual([engineWide]);
    expect(analyticsUnchecked([engineWide])).toEqual([]);
    expect(coveredPageKeys({ pages, errors: [], incompletePages: [engineWide] })).toEqual([]);
  });
});

describe('analyticsUnchecked and uncheckedPageKeys (ADR 0026 Amendment 2)', () => {
  const entry = (over: Record<string, unknown> = {}) => ({
    url: 'https://a.test/a',
    state: 'default',
    viewport: 'desktop',
    engine: 'engine-at',
    reason: 'too-little-text' as const,
    ruleId: 'at/page-language-mismatch',
    ...over,
  });

  it('keeps only non-gap entries with a rule id of engines outside the opt-in families', () => {
    const keep = entry();
    expect(
      analyticsUnchecked([
        keep,
        entry({ reason: 'cap' }),
        entry({ reason: 'incomplete' }),
        entry({ ruleId: undefined }),
        entry({ engine: 'ai-judges', ruleId: 'ai/alt-text' }),
        entry({ engine: 'engine-pdf', ruleId: 'pdf/x' }),
      ]),
    ).toEqual([keep]);
    expect(analyticsUnchecked(undefined)).toEqual([]);
    expect(analyticsGaps([keep])).toEqual([]);
    expect(analyticsGaps([keep], { uncheckedAsGaps: true })).toEqual([keep]);
  });

  it('names covered page views only, each rule and page once, sorted', () => {
    const covered = [
      { url: 'https://a.test/a', state: 'default', viewport: 'desktop' },
      { url: 'https://a.test/b?x=1', state: 'default', viewport: 'desktop' },
    ];
    expect(
      uncheckedPageKeys(
        [
          entry({ url: 'https://a.test/b', ruleId: 'at/z' }),
          entry({ url: 'https://a.test/b?x=2' }),
          entry(),
          entry(),
          entry({ viewport: 'mobile' }), // not covered
        ] as ReturnType<typeof analyticsUnchecked>,
        covered,
      ),
    ).toEqual([
      { ruleId: 'at/page-language-mismatch', key: 'desktop default https://a.test/a' },
      { ruleId: 'at/page-language-mismatch', key: 'desktop default https://a.test/b' },
      { ruleId: 'at/z', key: 'desktop default https://a.test/b' },
    ]);
  });

  it('spreads an engine-states entry on default over every covered state of its page view', () => {
    const covered = [
      { url: 'https://a.test/a', state: 'default', viewport: 'desktop' },
      { url: 'https://a.test/a', state: 'form-empty#x', viewport: 'desktop' },
      { url: 'https://a.test/a', state: 'default', viewport: 'mobile' },
    ];
    const states = entry({ engine: 'engine-states', ruleId: 'states/x' });
    expect(
      uncheckedPageKeys([states] as ReturnType<typeof analyticsUnchecked>, covered).map(
        (p) => p.key,
      ),
    ).toEqual(['desktop default https://a.test/a', 'desktop form-empty#x https://a.test/a']);
    // Other engines, or engine-states on another state, name one page view.
    expect(
      uncheckedPageKeys(
        [
          entry({ engine: 'engine-at' }),
          entry({ engine: 'engine-states', state: 'form-empty#x', ruleId: 'states/y' }),
        ] as ReturnType<typeof analyticsUnchecked>,
        covered,
      ).map((p) => p.key),
    ).toEqual(['desktop default https://a.test/a', 'desktop form-empty#x https://a.test/a']);
  });
});

describe('coveredPageKeys: engine-states on default (ADR 0026)', () => {
  const pages = [
    { url: 'https://a.test/a', viewport: 'desktop', states: ['default', 'form-empty#x', 'menu'] },
    { url: 'https://a.test/a', viewport: 'mobile', states: ['default', 'form-empty#x'] },
    { url: 'https://a.test/b', viewport: 'desktop', states: ['default'] },
  ];
  const at = (engine: string, state = 'default') => ({
    url: 'https://a.test/a',
    state,
    viewport: 'desktop',
    engine,
  });

  it('leaves out every state of the page view when engine-states failed on default', () => {
    const keys = coveredPageKeys({
      pages,
      errors: [{ ...at('engine-states'), message: 'x' }],
    });
    expect(keys).toEqual([
      'desktop default https://a.test/b',
      'mobile default https://a.test/a',
      'mobile form-empty#x https://a.test/a',
    ]);
  });

  it('does the same for an engine-states incompletePages entry on default', () => {
    const keys = coveredPageKeys({
      pages,
      errors: [],
      incompletePages: [{ ...at('engine-states'), reason: 'incomplete' }],
    });
    expect(keys).not.toContain('desktop menu https://a.test/a');
    expect(keys).not.toContain('desktop form-empty#x https://a.test/a');
  });

  it('leaves out only the matching state for other engines or other states', () => {
    const keys = coveredPageKeys({
      pages,
      errors: [
        { ...at('engine-keyboard'), message: 'x' },
        { ...at('engine-states', 'menu'), message: 'x' },
      ],
    });
    expect(keys).toEqual([
      'desktop default https://a.test/b',
      'desktop form-empty#x https://a.test/a',
      'mobile default https://a.test/a',
      'mobile form-empty#x https://a.test/a',
    ]);
  });
});

describe('pageViewCoverage', () => {
  it('splits page views into covered and incomplete, keeping the first URL as scanned', () => {
    const coverage = pageViewCoverage({
      pages: [
        { url: 'https://a.test/b?x=1', viewport: 'desktop', states: ['default'] },
        { url: 'https://a.test/b?x=2', viewport: 'desktop', states: ['default'], error: 'x' },
        { url: 'https://a.test/down?x=1', viewport: 'desktop', states: [], error: 'x' },
        { url: 'https://a.test/c', viewport: 'desktop', states: ['default', 'menu'] },
      ],
      errors: [
        {
          url: 'https://a.test/c',
          state: 'menu',
          viewport: 'desktop',
          engine: 'engine-at',
          message: 'x',
        },
      ],
    });
    expect(coverage).toEqual({
      // The key of /b is covered by its first URL, so the failed load of the second isn't listed.
      covered: [
        { url: 'https://a.test/b?x=1', state: 'default', viewport: 'desktop' },
        { url: 'https://a.test/c', state: 'default', viewport: 'desktop' },
      ],
      // A page that failed to load with no states counts as its default state.
      incomplete: [
        { url: 'https://a.test/down?x=1', state: 'default', viewport: 'desktop' },
        { url: 'https://a.test/c', state: 'menu', viewport: 'desktop' },
      ],
    });
    expect(coveredPageViews({ pages: [], errors: [] })).toEqual([]);
  });
});
