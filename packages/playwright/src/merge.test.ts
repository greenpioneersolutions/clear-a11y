import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import {
  finalizeFindings,
  incomingLinkTitlePass,
  linkDestinationPass,
  repeatedBlockPass,
  siteTitlePass,
  type PageControlNames,
  type PageTitleView,
} from '@clear-a11y/runner';
import {
  describeFailures,
  emptyPayload,
  failingFindings,
  mergePages,
  mergePayloads,
  type ScanPayload,
} from './merge.js';

const finding = (
  selector: string,
  tier: Tier = 'violation',
  extra: Partial<Parameters<typeof createFinding>[0]> = {},
): Finding =>
  createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier,
    confidence: 0.9,
    engine: 'engine-static',
    page: { url: 'http://localhost:3000/', state: 'default', viewport: '1280x720' },
    target: { selector },
    message: 'Image has no text alternative.',
    ...(tier === 'needs-review' ? { question: 'Is it decorative?' } : {}),
    ...extra,
  });

const payload = (p: Partial<ScanPayload>): ScanPayload => ({ ...emptyPayload(), ...p });

describe('mergePayloads', () => {
  it('deduplicates findings across tests by id, keeping the most confident copy', () => {
    const a = finding('#hero');
    const sure = { ...a, confidence: 1 };
    const b = finding('#logo');
    const merged = mergePayloads([
      payload({ findings: [a, b] }),
      payload({ findings: [sure] }),
      payload({ findings: [b] }),
    ]);
    expect(merged.findings.map((f) => f.target.selector).sort()).toEqual(['#hero', '#logo']);
    expect(merged.findings.find((f) => f.id === a.id)?.confidence).toBe(1);
  });

  it('dedupes incompletePages, unions families and accepts payloads without them', () => {
    const cap = {
      url: 'http://a/',
      state: 'default',
      viewport: 'd',
      engine: 'engine-keyboard',
      reason: 'cap' as const,
      ruleId: 'keyboard/x',
    };
    const merged = mergePayloads([
      payload({ incompletePages: [cap], incompleteFamilies: ['persona'] }),
      payload({ incompletePages: [cap], incompleteFamilies: ['ai', 'persona'] }),
      payload({}),
    ]);
    expect(merged.incompletePages).toEqual([cap]);
    expect(merged.incompleteFamilies).toEqual(['ai', 'persona']);
    const none = mergePayloads([payload({})]);
    expect(none).not.toHaveProperty('incompletePages');
    expect(none).not.toHaveProperty('incompleteFamilies');
  });

  it('merges pages by URL and viewport and keeps every state', () => {
    expect(
      mergePages([
        { url: 'http://a/', viewport: 'desktop', states: ['default'] },
        { url: 'http://a/', viewport: 'desktop', states: ['menu-open', 'default'], title: 'A' },
        { url: 'http://a/', viewport: 'mobile', states: ['default'] },
      ]),
    ).toEqual([
      { url: 'http://a/', viewport: 'desktop', states: ['default', 'menu-open'], title: 'A' },
      { url: 'http://a/', viewport: 'mobile', states: ['default'] },
    ]);
  });

  it('keeps a page error only when no scan of that page succeeded', () => {
    expect(
      mergePages([
        { url: 'http://a/', viewport: 'd', states: [], error: 'timeout' },
        { url: 'http://a/', viewport: 'd', states: ['default'] },
      ]),
    ).toEqual([{ url: 'http://a/', viewport: 'd', states: ['default'] }]);
  });

  it('deduplicates errors, baseline ids and artifacts', () => {
    const error = { url: 'http://a/', state: 'default', viewport: 'd', engine: 'x', message: 'm' };
    const merged = mergePayloads([
      payload({ errors: [error], known: ['1'], artifacts: { 'artifacts/a.png': 'AA==' } }),
      payload({
        errors: [{ ...error }],
        known: ['1', '2'],
        artifacts: { 'artifacts/a.png': 'AA==' },
      }),
    ]);
    expect(merged.errors).toEqual([error]);
    expect(merged.known).toEqual(['1', '2']);
    expect(Object.keys(merged.artifacts)).toEqual(['artifacts/a.png']);
  });
});

describe('failingFindings', () => {
  const v = finding('#v', 'violation');
  const l = finding('#l', 'likely');
  const r = finding('#r', 'needs-review');

  it('fails on violations by default and on lower tiers when asked', () => {
    expect(failingFindings([v, l, r], 'violation')).toEqual([v]);
    expect(failingFindings([v, l, r], 'likely')).toEqual([v, l]);
    expect(failingFindings([v, l, r], 'needs-review')).toEqual([v, l, r]);
    expect(failingFindings([v, l, r], 'off')).toEqual([]);
  });

  it('never fails on findings the baseline already has', () => {
    expect(failingFindings([v, l], 'likely', new Set([v.id]))).toEqual([l]);
  });
});

describe('describeFailures', () => {
  it('lists each finding with its tier, rule, SCs, element, message and page', () => {
    const text = describeFailures([finding('#hero')], 'violation');
    expect(text).toBe(
      [
        'Clear A11Y found 1 accessibility violation:',
        '  - [violation] static/image-alt (WCAG 1.1.1) #hero',
        '    Image has no text alternative.',
        '    on http://localhost:3000/',
      ].join('\n'),
    );
  });

  it('names the threshold below violation, the state, and caps the list', () => {
    const many = Array.from({ length: 3 }, (_, i) =>
      finding(`#i${i}`, 'likely', {
        page: { url: 'http://a/', state: 'menu-open', viewport: 'd' },
      }),
    );
    const text = describeFailures(many, 'likely', 2);
    expect(text).toMatch(/^Clear A11Y found 3 accessibility findings at "likely" or above:/);
    expect(text).toContain('#i0 [menu-open]');
    expect(text).toMatch(/\.\.\.and 1 more\.$/);
  });
});

describe('mergePayloads title views (2.4.2)', () => {
  const view = (path: string, title: string, heading: string) => ({
    url: `http://localhost:3000${path}`,
    viewport: '1280x720',
    title,
    heading,
  });

  it('compares the titles of every test and reports a title shared by different pages once', () => {
    const merged = mergePayloads([
      payload({ titleViews: [view('/returns', 'Help – Shop', 'Returns')] }),
      payload({ titleViews: [view('/delivery', 'Help – Shop', 'Delivery')] }),
      payload({ titleViews: [view('/returns', 'Help – Shop', 'Returns')] }),
    ]);
    const shared = merged.findings.filter((f) => f.ruleId === 'at/page-title-duplicate');
    expect(shared).toHaveLength(1);
    // Pages in address order, whatever order the tests finished in.
    expect(shared[0]?.page.url).toBe('http://localhost:3000/delivery');
    expect(shared[0]?.evidence.data?.['pageCount']).toBe(2);
    expect(merged.titleViews).toBeUndefined();
  });

  it('adds nothing without title views or when the titles differ', () => {
    expect(mergePayloads([payload({}), payload({})]).findings).toEqual([]);
    const merged = mergePayloads([
      payload({ titleViews: [view('/returns', 'Returns – Shop', 'Returns')] }),
      payload({ titleViews: [view('/delivery', 'Delivery – Shop', 'Delivery')] }),
    ]);
    expect(merged.findings).toEqual([]);
  });
});

describe('mergePayloads incoming link text (2.4.2, #203 lead 2)', () => {
  const url = (path: string) => `http://localhost:3000${path}`;
  const view = (path: string, title: string, heading: string) => ({
    url: url(path),
    viewport: '1280x720',
    title,
    heading,
  });
  const nav = (path: string) => ({
    url: url(path),
    links: [
      { href: url('/'), text: 'Help centre' },
      { href: url('/delivery'), text: 'Delivery' },
      { href: url('/returns'), text: 'Returns and refunds' },
    ],
  });
  // Three tests, one page each: the returns page's title shares no word with the links to it.
  const tests = [
    payload({
      titleViews: [view('/', 'Help centre – Northwind', 'Help centre')],
      pageLinks: [nav('/')],
    }),
    payload({
      titleViews: [view('/delivery', 'Delivery – Northwind', 'Delivery')],
      pageLinks: [nav('/delivery')],
    }),
    payload({
      titleViews: [view('/returns', 'Our promise – Northwind', 'Returns and refunds')],
      pageLinks: [nav('/returns')],
    }),
  ];

  it('asks about a title unlike the links on other tests’ pages, with those links as evidence', () => {
    const merged = mergePayloads(tests);
    const unlike = merged.findings.filter((f) => f.ruleId === 'at/page-title-unlike-links');
    expect(unlike.map((f) => f.page.url)).toEqual([url('/returns')]);
    expect(unlike[0]?.tier).toBe('needs-review');
    expect(unlike[0]?.question).toMatch(/"Returns and refunds".*\?$/);
    expect(unlike[0]?.evidence.data?.['incomingLinks']).toEqual([
      {
        page: url('/returns'),
        links: [
          {
            text: 'Returns and refunds',
            from: [url('/'), url('/delivery')],
            pageCount: 2,
          },
        ],
      },
    ]);
    expect(merged.pageLinks).toBeUndefined();
  });

  it('gives the same findings whatever order the tests finished in', () => {
    const ids = (ps: ScanPayload[]) =>
      mergePayloads(ps).findings.map((f) => [f.id, f.question, f.evidence.data]);
    expect(ids([...tests].reverse())).toEqual(ids(tests));
  });

  it('adds link text to the title questions of other rules, without changing their tier', () => {
    const merged = mergePayloads([
      ...tests.slice(0, 2),
      payload({
        titleViews: [view('/returns', 'Help centre – Northwind', 'Returns and refunds')],
        pageLinks: [nav('/returns')],
      }),
    ]);
    const shared = merged.findings.filter((f) => f.ruleId === 'at/page-title-duplicate');
    expect(shared).toHaveLength(1);
    expect(shared[0]?.tier).toBe('needs-review');
    expect(shared[0]?.question).toMatch(/^Links on other pages of this scan call /);
    expect(shared[0]?.evidence.data?.['incomingLinks']).toBeDefined();
    expect(merged.findings.some((f) => f.ruleId === 'at/page-title-unlike-links')).toBe(false);
  });

  it('adds nothing without links, or with links but no title views', () => {
    const noLinks = tests.map(({ pageLinks: _l, ...p }) => payload(p));
    expect(mergePayloads(noLinks).findings).toEqual([]);
    const noViews = tests.map(({ titleViews: _t, ...p }) => payload(p));
    expect(mergePayloads(noViews).findings).toEqual([]);
  });
});

describe('mergePayloads repeated blocks and link destinations (2.4.1, 2.4.4, #206)', () => {
  const SITE = 'https://shop.test';
  const url = (path: string) => `${SITE}${path}`;
  const MENU = ['Shoes', 'Clothing', 'Accessories', 'Sale', 'Stores', 'Blog', 'Help'];
  const OFFERS = ['Half-price boots', 'Free delivery', 'Gift cards', 'Student discount'];

  const stop = (name: string, index: number) => ({
    index,
    selector: `#block a:nth-child(${index + 1})`,
    name,
    rect: { x: 0, y: 0, width: 10, height: 10 },
  });
  // engine-keyboard's question: the block's stops, then the first stop after it.
  const skipMissing = (path: string, names: readonly string[]): Finding =>
    createFinding({
      ruleId: 'keyboard/skip-link-missing',
      wcag: ['2.4.1'],
      tier: 'needs-review',
      confidence: 0.5,
      engine: 'engine-keyboard',
      page: { url: url(path), state: 'default', viewport: 'desktop' },
      target: { selector: '#site-header' },
      message: `Keyboard users must press Tab ${names.length} times to get past this block.`,
      question: 'Can keyboard users skip this block of links some other way?',
      evidence: {
        focusPath: [...names, 'First product'].map(stop),
        data: { leadingNavStops: names.length },
      },
    });
  // engine-at's question about links with one name and context that go to different addresses.
  const sameName = (selector: string, name: string, destinations: string[]): Finding =>
    createFinding({
      ruleId: 'at/link-same-name-different-destination',
      wcag: ['2.4.4'],
      tier: 'needs-review',
      confidence: 0.5,
      engine: 'engine-at',
      page: { url: url('/offices'), state: 'default', viewport: 'desktop' },
      target: { selector, role: 'link', name },
      message: `2 links are all named "${name}", have the same context, and go to 2 different URLs.`,
      question: `Do the 2 links named "${name}" lead to pages that serve the same purpose?`,
      fix: 'Name each link for where it goes.',
      evidence: { data: { linkText: name, destinations: destinations.map(url) } },
    });
  const names = (path: string, list: readonly string[]): PageControlNames => ({
    url: url(path),
    names: list.map((n) => n.toLowerCase()),
  });
  const view = (path: string, title: string, heading: string, contentKey?: string) => ({
    url: url(path),
    viewport: 'desktop',
    title,
    heading,
    ...(contentKey ? { contentKey } : {}),
  });

  // Three tests. The shoes page's menu is on the clothing and offers pages too (it repeats); the
  // offers page's block of offers is on no other page of the site (its own content). On the offices
  // page, two "Contact us" links open one page, and two "Visit" links open two store pages.
  const tests = [
    payload({
      controlNames: [names('/clothing', [...MENU, 'Jeans', 'Shirts'])],
      titleViews: [
        view('/clothing', 'Clothing – Shop', 'Clothing'),
        view('/contact', 'Contact us – Shop', 'Contact us', 'c0ffee'),
      ],
    }),
    payload({
      findings: [
        skipMissing('/offers', OFFERS),
        sameName('#contact-1', 'Contact us', ['/contact', '/help/contact']),
        sameName('#visit-1', 'Visit', ['/stores/ghent', '/stores/leeds']),
      ],
      controlNames: [names('/offers', [...OFFERS, ...MENU])],
      titleViews: [
        view('/help/contact', 'Contact us – Shop', 'Contact us', 'c0ffee'),
        view('/offers', 'Offers – Shop', 'Offers'),
        view('/offices', 'Offices – Shop', 'Offices'),
      ],
    }),
    payload({
      findings: [skipMissing('/shoes', MENU)],
      controlNames: [names('/shoes', [...MENU, 'First product'])],
      titleViews: [
        view('/shoes', 'Shoes – Shop', 'Shoes'),
        view('/stores/ghent', 'Ghent store – Shop', 'Ghent store'),
        view('/stores/leeds', 'Leeds store – Shop', 'Leeds store'),
      ],
    }),
  ];
  const byRule = (fs: readonly Finding[], ruleId: string) => fs.filter((f) => f.ruleId === ruleId);

  it('raises a block that repeats on other tests’ pages to likely, with those pages', () => {
    const merged = mergePayloads(tests);
    const skip = byRule(merged.findings, 'keyboard/skip-link-missing');
    expect(skip.map((f) => f.page.url)).toEqual([url('/shoes')]);
    expect(skip[0]?.tier).toBe('likely');
    expect(skip[0]?.engine).toBe('engine-keyboard');
    expect(skip[0]?.question).toBeUndefined();
    expect(skip[0]?.evidence.data?.['repeatedOn']).toEqual([url('/clothing'), url('/offers')]);
  });

  it('settles a block on none of the other pages of the site, with a runner pass record', () => {
    const merged = mergePayloads(tests);
    const settled = merged.resolved.filter(
      (r) => r.finding.ruleId === 'keyboard/skip-link-missing',
    );
    expect(settled.map((r) => r.finding.page.url)).toEqual([url('/offers')]);
    expect(settled[0]?.resolvedBy.engine).toBe('runner');
    expect(settled[0]?.resolvedBy.evidence?.data?.['mechanism']).toBe('not-repeated');
    expect(merged.controlNames).toBeUndefined();
  });

  it('settles same-name links that open one page and names the headings of different pages', () => {
    const merged = mergePayloads(tests);
    const settled = merged.resolved.filter(
      (r) => r.finding.ruleId === 'at/link-same-name-different-destination',
    );
    expect(settled.map((r) => r.finding.target.selector)).toEqual(['#contact-1']);
    expect(settled[0]?.resolvedBy.evidence?.data?.['mechanism']).toBe('same-destination-page');
    const kept = byRule(merged.findings, 'at/link-same-name-different-destination');
    expect(kept.map((f) => f.target.selector)).toEqual(['#visit-1']);
    expect(kept[0]?.tier).toBe('needs-review');
    expect(kept[0]?.question).toMatch(/"Ghent store".*"Leeds store".*\?$/);
  });

  it('gives the same findings and resolved findings as the runner passes over the same views', () => {
    const findings = tests.flatMap((t) => t.findings);
    const titleViews: PageTitleView[] = tests
      .flatMap((t) => t.titleViews ?? [])
      .sort((a, b) => a.url.localeCompare(b.url));
    const controlNames = tests
      .flatMap((t) => t.controlNames ?? [])
      .sort((a, b) => a.url.localeCompare(b.url));
    // The order collectScan runs them in.
    const titled = incomingLinkTitlePass(siteTitlePass(findings, titleViews), titleViews, []);
    const bypass = repeatedBlockPass(titled, controlNames);
    const linked = linkDestinationPass(bypass.findings, titleViews);
    const resolvedIds = [...bypass.resolved, ...linked.resolved].map((r) => r.finding.id).sort();

    const merged = mergePayloads(tests);
    expect(merged.findings).toEqual(finalizeFindings(linked.findings));
    expect(merged.resolved.map((r) => r.finding.id)).toEqual(resolvedIds);
    expect(merged.resolved).toEqual(
      expect.arrayContaining([...bypass.resolved, ...linked.resolved]),
    );
  });

  it('gives the same result whatever order the tests finished in', () => {
    const forward = mergePayloads(tests);
    const reversed = mergePayloads([...tests].reverse());
    expect(reversed.findings).toEqual(forward.findings);
    expect(reversed.resolved).toEqual(forward.resolved);
  });

  it('keeps the bypass question when the tests read no control names (older attachments)', () => {
    const merged = mergePayloads(tests.map(({ controlNames: _c, ...p }) => payload(p)));
    const skip = byRule(merged.findings, 'keyboard/skip-link-missing');
    expect(skip.map((f) => [f.page.url, f.tier])).toEqual([
      [url('/offers'), 'needs-review'],
      [url('/shoes'), 'needs-review'],
    ]);
    expect(merged.resolved.map((r) => r.finding.ruleId)).toEqual([
      'at/link-same-name-different-destination',
    ]);
  });

  it('keeps the link questions when the tests recorded no title views', () => {
    const merged = mergePayloads(tests.map(({ titleViews: _t, ...p }) => payload(p)));
    expect(byRule(merged.findings, 'at/link-same-name-different-destination')).toHaveLength(2);
    expect(merged.resolved.map((r) => r.finding.ruleId)).toEqual(['keyboard/skip-link-missing']);
  });
});
