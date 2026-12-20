import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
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
