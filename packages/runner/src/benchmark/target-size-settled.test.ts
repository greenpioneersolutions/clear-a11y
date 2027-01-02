import {
  createFinding,
  type ExternalSuite,
  type Finding,
  type PassRecord,
  type ResolvedFinding,
} from '@clear-a11y/core';
import {
  addSettledTargetSizes,
  AXE_TARGET_SIZE_RULE,
  externalExpectedPages,
  externalTargetSizeFindings,
  settledTargetSizes,
  targetSizeFindings,
  VISUAL_TARGET_SIZE_RULE,
  type SettledTargetSize,
} from './index.js';

const BASE = 'http://127.0.0.1:4000/';

const finding = (
  ruleId: string,
  selector: string,
  opts: { page?: string; state?: string; viewport?: string; tier?: Finding['tier'] } = {},
) => {
  const tier = opts.tier ?? 'violation';
  return createFinding({
    ruleId,
    wcag: ['2.5.8'],
    tier,
    confidence: 0.9,
    engine: ruleId.startsWith('static/') ? 'engine-static' : 'engine-visual',
    page: {
      url: BASE + (opts.page ?? 'visual/a.html'),
      state: opts.state ?? 'default',
      viewport: opts.viewport ?? 'desktop',
    },
    target: { selector, name: 'Close' },
    message: `${ruleId} on ${selector}`,
    evidence: {},
    ...(tier === 'needs-review' ? { question: 'Is it?' } : {}),
  });
};

const pass = (
  ruleId: string,
  f: Finding,
  data: Record<string, unknown> | undefined,
): PassRecord => ({
  ruleId,
  wcag: ['2.5.8'],
  engine: ruleId.startsWith('static/') ? 'engine-static' : 'engine-visual',
  page: f.page,
  selector: f.target.selector,
  ...(data ? { evidence: { data } } : {}),
});

const settledBy = (
  f: Finding,
  data?: Record<string, unknown>,
  rule = VISUAL_TARGET_SIZE_RULE,
): ResolvedFinding => ({ finding: f, resolvedBy: pass(rule, f, data) });

describe('settledTargetSizes', () => {
  it('keeps the axe-core target-size findings an engine-visual pass settled, with the measurement', () => {
    const axe = finding(AXE_TARGET_SIZE_RULE, 'button.close', { state: 'menu:open' });
    const records = settledTargetSizes([
      settledBy(axe, {
        width: 16,
        height: 16,
        hitWidth: 44,
        hitHeight: 44,
        reason: 'hit-area',
      }),
    ]);
    expect(records).toEqual<SettledTargetSize[]>([
      {
        page: `${BASE}visual/a.html`,
        state: 'menu:open',
        viewport: 'desktop',
        selector: 'button.close',
        name: 'Close',
        tier: 'violation',
        size: { width: 16, height: 16 },
        hitArea: { width: 44, height: 44 },
        reason: 'hit-area',
      },
    ]);
  });

  it('names the equivalent control and maps the page with pageOf', () => {
    const axe = finding(AXE_TARGET_SIZE_RULE, 'a.next', { tier: 'needs-review' });
    const [record] = settledTargetSizes(
      [settledBy(axe, { width: 12, height: 12, reason: 'equivalent-href', equivalent: 'a.big' })],
      (u) => u.slice(BASE.length),
    );
    expect(record).toMatchObject({
      page: 'visual/a.html',
      tier: 'needs-review',
      reason: 'equivalent-href',
      equivalent: 'a.big',
    });
    expect(record?.hitArea).toBeUndefined();
  });

  it('leaves out every other resolved finding', () => {
    const contrast = finding('static/color-contrast', 'p');
    const axe = finding(AXE_TARGET_SIZE_RULE, '#x');
    expect(
      settledTargetSizes([
        // A contrast question settled by a real-pixel pass.
        settledBy(contrast, { reason: 'measured' }, 'visual/contrast-over-background'),
        // An axe-core target-size finding settled by something other than engine-visual.
        settledBy(axe, { reason: 'spacing' }, 'static/other'),
        // engine-visual's own finding resolved by some pass.
        settledBy(finding(VISUAL_TARGET_SIZE_RULE, '#y'), { reason: 'spacing' }),
      ]),
    ).toEqual([]);
  });

  it("says unknown when the pass gives no reason, and skips a size that isn't two numbers", () => {
    const axe = finding(AXE_TARGET_SIZE_RULE, '#x');
    const [bare] = settledTargetSizes([settledBy(axe)]);
    expect(bare).toMatchObject({ reason: 'unknown' });
    expect(bare?.size).toBeUndefined();
    const [partial] = settledTargetSizes([
      settledBy(axe, { width: 10, height: '10', hitWidth: Number.NaN, hitHeight: 30, reason: '' }),
    ]);
    expect(partial?.size).toBeUndefined();
    expect(partial?.hitArea).toBeUndefined();
    expect(partial?.reason).toBe('unknown');
  });
});

describe('addSettledTargetSizes, targetSizeFindings and externalTargetSizeFindings', () => {
  it('groups records by page, keeping their order', () => {
    const byPage = new Map<string, SettledTargetSize[]>();
    const rec = (page: string, selector: string): SettledTargetSize => ({
      page,
      state: 'default',
      viewport: 'desktop',
      selector,
      tier: 'violation',
      reason: 'spacing',
    });
    addSettledTargetSizes(byPage, [rec('a.html', '#1'), rec('b.html', '#2')]);
    addSettledTargetSizes(byPage, [rec('a.html', '#3')]);
    expect([...byPage].map(([p, rs]) => [p, rs.map((r) => r.selector)])).toEqual([
      ['a.html', ['#1', '#3']],
      ['b.html', ['#2']],
    ]);
  });

  it('keeps only the two target-size rules on every page, and prefixes external pages with their source', () => {
    const axe = finding(AXE_TARGET_SIZE_RULE, '#a');
    const visual = finding(VISUAL_TARGET_SIZE_RULE, '#b');
    const other = finding('static/image-alt', 'img');
    const byPage = new Map<string, Finding[]>([
      ['a.html', [axe, other, visual]],
      ['b.html', [other]],
    ]);
    expect([...targetSizeFindings(byPage)]).toEqual([
      ['a.html', [axe, visual]],
      ['b.html', []],
    ]);
    expect([...externalTargetSizeFindings(new Map([['gds', byPage]])).keys()]).toEqual([
      'gds/a.html',
      'gds/b.html',
    ]);
  });
});

describe('externalExpectedPages', () => {
  it("prefixes every scored page with its source's id", () => {
    const suite = (id: string, pages: string[]) =>
      ({
        source: { id },
        excluded: [],
        pages: pages.map((page) => ({ page, title: page, correctPattern: false, issues: [] })),
      }) as unknown as ExternalSuite;
    expect(
      externalExpectedPages([suite('gds', ['a.html', 'b.html']), suite('w3c-bad', ['x/'])]).map(
        (p) => p.page,
      ),
    ).toEqual(['gds/a.html', 'gds/b.html', 'w3c-bad/x/']);
  });
});
