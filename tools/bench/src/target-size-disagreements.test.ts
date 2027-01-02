import { createFinding, type ExpectedPage, type Finding } from '@clear-a11y/core';
import type { SettledTargetSize } from '@clear-a11y/runner';
import {
  alsoReportedBy,
  AXE_TARGET_SIZE,
  cell,
  listTargetSizeDisagreements,
  passReasonText,
  targetSizeDisagreementsLine,
  targetSizeDisagreementsToMarkdown,
  targetsOf,
  VISUAL_TARGET_SIZE,
} from './target-size-disagreements.js';

const BASE = 'http://127.0.0.1:4000/';

const finding = (
  ruleId: string,
  selector: string,
  opts: {
    page?: string;
    tier?: Finding['tier'];
    data?: Record<string, unknown>;
    state?: string;
    engine?: string;
  } = {},
) => {
  const tier = opts.tier ?? 'violation';
  return createFinding({
    ruleId,
    wcag: ['2.5.8'],
    tier,
    confidence: 0.9,
    engine: opts.engine ?? (ruleId.startsWith('static/') ? 'engine-static' : 'engine-visual'),
    page: { url: BASE + (opts.page ?? 'visual/a.html'), state: opts.state ?? 'default' },
    target: { selector },
    message: `${ruleId} on ${selector}`,
    evidence: opts.data ? { data: opts.data } : {},
    ...(tier === 'needs-review' ? { question: 'Is it?' } : {}),
  });
};

describe('alsoReportedBy and targetsOf', () => {
  it('reads the merged rule ids, ignoring anything that is not a string', () => {
    expect(alsoReportedBy(finding(VISUAL_TARGET_SIZE, '#a'))).toEqual([]);
    expect(
      alsoReportedBy(
        finding(VISUAL_TARGET_SIZE, '#a', { data: { alsoReportedBy: [AXE_TARGET_SIZE, 3] } }),
      ),
    ).toEqual([AXE_TARGET_SIZE]);
  });

  it("lists a grouped question's targets and how many it counts but doesn't list", () => {
    const f = finding(VISUAL_TARGET_SIZE, '#a', {
      tier: 'needs-review',
      data: {
        reason: 'default-size',
        targetCount: 23,
        targets: [{ selector: '#a', width: 20, height: 18, name: 'A' }, { selector: '#b' }, 'junk'],
      },
    });
    expect(targetsOf(f)).toEqual({
      targets: [{ selector: '#a', name: 'A', size: { width: 20, height: 18 } }, { selector: '#b' }],
      unlisted: 21,
    });
  });

  it('uses the finding itself when it is about one target', () => {
    expect(
      targetsOf(finding(VISUAL_TARGET_SIZE, '#x', { data: { width: 16, height: 16 } })),
    ).toEqual({ targets: [{ selector: '#x', size: { width: 16, height: 16 } }], unlisted: 0 });
  });
});

describe('listTargetSizeDisagreements', () => {
  const byPage = new Map<string, Finding[]>([
    [
      'visual/a.html',
      [
        // Both rules reported #both: the runner merged them into the visual finding.
        finding(VISUAL_TARGET_SIZE, '#both', { data: { alsoReportedBy: [AXE_TARGET_SIZE] } }),
        // Only engine-visual reported #visual.
        finding(VISUAL_TARGET_SIZE, '#visual', {
          data: { width: 14, height: 14, reason: 'measured' },
        }),
        // Only axe-core reported #axe.
        finding(AXE_TARGET_SIZE, '#axe', { tier: 'needs-review' }),
        // Other rules are ignored.
        finding('visual/reflow', '#both'),
      ],
    ],
    [
      'visual/b-ok.html',
      [
        finding(AXE_TARGET_SIZE, '#ok', { page: 'visual/b-ok.html', tier: 'needs-review' }),
        // An AI engine's finding is not one of the two rules being compared.
        finding(VISUAL_TARGET_SIZE, '#ai', { page: 'visual/b-ok.html', engine: 'ai-judge' }),
      ],
    ],
    ['visual/empty.html', []],
  ]);

  it('lists targets only one rule reported and counts the ones both did', () => {
    const list = listTargetSizeDisagreements(byPage);
    expect(list).toMatchObject({
      pages: 3,
      agreed: 1,
      axeOnly: 2,
      visualOnly: 1,
      resolved: 0,
      unknown: 0,
    });
    expect(list.disagreements.map((d) => [d.page, d.selector, d.axeCore, d.visual])).toEqual([
      ['visual/a.html', '#axe', 'reported', 'not reported'],
      ['visual/a.html', '#visual', 'not reported', 'reported'],
      ['visual/b-ok.html', '#ok', 'reported', 'not reported'],
    ]);
    expect(list.disagreements[1]).toMatchObject({
      tier: 'violation',
      size: { width: 14, height: 14 },
      reason: 'measured',
    });
    expect(list.disagreements[0]?.expected).toBeUndefined();
  });

  it('says what the seeded expected files list for each target', () => {
    const expected: ExpectedPage[] = [
      {
        page: 'visual/a.html',
        title: 'A',
        correctPattern: false,
        issues: [
          {
            id: 'visual/a#1',
            wcag: ['2.5.8'],
            selector: '#visual',
            layer: 'visual',
            description: 'Small icon',
          },
        ],
      },
      { page: 'visual/b-ok.html', title: 'B', correctPattern: true, issues: [] },
    ];
    const list = listTargetSizeDisagreements(byPage, expected);
    expect(list.disagreements.map((d) => [d.selector, d.expected])).toEqual([
      ['#axe', 'not listed'],
      ['#visual', 'barrier'],
      ['#ok', 'correct-pattern page'],
    ]);
  });

  it('marks grouped default-size targets unknown when axe-core reported some of them', () => {
    const grouped = (also: string[]) =>
      finding(VISUAL_TARGET_SIZE, '#l1', {
        tier: 'needs-review',
        data: {
          reason: 'default-size',
          targetCount: 3,
          targets: [{ selector: '#l1' }, { selector: '#l2' }],
          alsoReportedBy: also,
        },
      });
    const unknown = listTargetSizeDisagreements({ 'visual/g.html': [grouped([AXE_TARGET_SIZE])] });
    expect(unknown).toMatchObject({ unknown: 2, visualOnly: 0, unlisted: 1 });
    expect(unknown.disagreements.every((d) => d.axeCore === 'unknown')).toBe(true);
    const visualOnly = listTargetSizeDisagreements({ 'visual/g.html': [grouped([])] });
    expect(visualOnly).toMatchObject({ unknown: 0, visualOnly: 2 });
  });

  it('lists a target once per page view, and apart per state', () => {
    const list = listTargetSizeDisagreements({
      'visual/a.html': [
        finding(AXE_TARGET_SIZE, '#x', { tier: 'needs-review' }),
        finding(AXE_TARGET_SIZE, '#x', { tier: 'needs-review' }),
        finding(AXE_TARGET_SIZE, '#x', { tier: 'needs-review', state: 'menu:open' }),
      ],
    });
    expect(list.disagreements.map((d) => d.state)).toEqual(['default', 'menu:open']);
  });
});

const settled = (selector: string, opts: Partial<SettledTargetSize> = {}): SettledTargetSize => ({
  page: 'visual/a.html',
  state: 'default',
  viewport: 'desktop',
  selector,
  tier: 'violation',
  size: { width: 16, height: 16 },
  hitArea: { width: 44, height: 44 },
  reason: 'hit-area',
  ...opts,
});

describe('listTargetSizeDisagreements with the resolved record', () => {
  it('lists axe-core findings engine-visual measured and passed, with the size and reason', () => {
    const list = listTargetSizeDisagreements(
      { 'visual/a.html': [finding(AXE_TARGET_SIZE, '#axe', { tier: 'needs-review' })] },
      undefined,
      {
        'visual/a.html': [settled('button.close', { name: 'Close' })],
        // A page with no target-size findings still counts as read.
        'visual/c.html': [
          settled('a.next', {
            page: 'visual/c.html',
            tier: 'needs-review',
            reason: 'equivalent-href',
            equivalent: 'a.big',
          }),
        ],
      },
    );
    expect(list).toMatchObject({ pages: 2, axeOnly: 1, resolved: 2 });
    expect(list.disagreements.map((d) => [d.page, d.selector, d.axeCore, d.visual])).toEqual([
      ['visual/a.html', '#axe', 'reported', 'not reported'],
      ['visual/a.html', 'button.close', 'reported', 'passed'],
      ['visual/c.html', 'a.next', 'reported', 'passed'],
    ]);
    expect(list.disagreements[1]).toEqual({
      page: 'visual/a.html',
      state: 'default',
      viewport: 'desktop',
      selector: 'button.close',
      name: 'Close',
      axeCore: 'reported',
      visual: 'passed',
      tier: 'violation',
      size: { width: 16, height: 16 },
      hitArea: { width: 44, height: 44 },
      reason: 'hit-area',
    });
    expect(list.disagreements[2]).toMatchObject({ equivalent: 'a.big', tier: 'needs-review' });
  });

  it('lists a resolved target once per page view, and never again if a finding already listed it', () => {
    const list = listTargetSizeDisagreements(
      { 'visual/a.html': [finding(AXE_TARGET_SIZE, '#x', { tier: 'needs-review' })] },
      undefined,
      new Map([
        [
          'visual/a.html',
          [settled('#x'), settled('#y'), settled('#y'), settled('#y', { viewport: 'phone' })],
        ],
      ]),
    );
    expect(list.resolved).toBe(2);
    expect(list.disagreements.map((d) => [d.selector, d.viewport, d.visual])).toEqual([
      ['#x', 'desktop', 'not reported'],
      ['#y', 'desktop', 'passed'],
      ['#y', 'phone', 'passed'],
    ]);
  });

  it('says what the expected files list for a resolved target', () => {
    const expected: ExpectedPage[] = [
      {
        page: 'visual/a.html',
        title: 'A',
        correctPattern: false,
        issues: [
          {
            id: 'visual/a#1',
            wcag: ['2.5.8'],
            selector: '#tiny',
            layer: 'visual',
            description: 'Small icon',
          },
        ],
      },
      { page: 'visual/b-ok.html', title: 'B', correctPattern: true, issues: [] },
    ];
    const list = listTargetSizeDisagreements({}, expected, {
      'visual/a.html': [settled('#tiny'), settled('#other')],
      'visual/b-ok.html': [settled('#ok', { page: 'visual/b-ok.html' })],
    });
    expect(list.disagreements.map((d) => [d.selector, d.expected])).toEqual([
      ['#other', 'not listed'],
      ['#tiny', 'barrier'],
      ['#ok', 'correct-pattern page'],
    ]);
  });
});

describe('passReasonText', () => {
  it("puts engine-visual's pass reason in words, with its code", () => {
    expect(passReasonText('hit-area')).toBe('click area measured 24 × 24 or more (hit-area)');
    expect(passReasonText('user-agent')).toBe('user-agent exception (user-agent)');
    expect(passReasonText('equivalent-href', 'a.big|x')).toBe(
      'equivalent: a large enough link to the same address (equivalent-href), `a.big\\|x`',
    );
    expect(passReasonText('odd|reason')).toBe('odd\\|reason');
    expect(passReasonText('constructor')).toBe('constructor');
    expect(passReasonText(undefined)).toBe('');
  });
});

describe('targetSizeDisagreementsToMarkdown', () => {
  it('writes a table with pipes in selectors escaped', () => {
    const md = targetSizeDisagreementsToMarkdown(
      listTargetSizeDisagreements({
        'visual/a.html': [
          finding(VISUAL_TARGET_SIZE, 'a[title="x|y"]', { data: { width: 14.4, height: 9.6 } }),
        ],
      }),
    );
    expect(md).toContain('# Target size: where axe-core and engine-visual disagree');
    expect(md).toContain('engine-visual only: 1');
    expect(md).toContain(
      '| visual/a.html | default | desktop | `a[title="x\\|y"]` | not reported | reported | violation | 14 × 10 |  |',
    );
  });

  it('escapes backslashes before pipes, so a selector cannot break out of its cell', () => {
    const md = targetSizeDisagreementsToMarkdown(
      listTargetSizeDisagreements({
        'visual/a.html': [finding(VISUAL_TARGET_SIZE, 'a[data-x="c:\\d|e\\"]')],
      }),
    );
    expect(md).toContain('`a[data-x="c:\\\\d\\|e\\\\"]`');
    expect(cell('x\\|y')).toBe('x\\\\\\|y');
  });

  it('writes the resolved targets in their own table, after the reported ones', () => {
    const list = listTargetSizeDisagreements(
      { 'visual/a.html': [finding(AXE_TARGET_SIZE, '#axe', { tier: 'needs-review' })] },
      undefined,
      { 'visual/a.html': [settled('button.close', { hitArea: { width: 44.4, height: 43.6 } })] },
    );
    const md = targetSizeDisagreementsToMarkdown(list);
    expect(md).toContain('axe-core reported, engine-visual passed (resolved): 1');
    const heading = md.indexOf(
      '## axe-core reported, engine-visual measured and passed (resolved)',
    );
    expect(heading).toBeGreaterThan(md.indexOf('| visual/a.html | default | desktop | `#axe` |'));
    expect(md).toContain(
      '| visual/a.html | default | desktop | `button.close` | violation | 16 × 16 | 44 × 44 | click area measured 24 × 24 or more (hit-area) |',
    );
    expect(targetSizeDisagreementsLine(list)).toContain(
      'axe-core reported, engine-visual passed 1',
    );
  });

  it('writes only the resolved table when nothing else disagrees', () => {
    const md = targetSizeDisagreementsToMarkdown(
      listTargetSizeDisagreements({}, undefined, {
        'visual/a.html': [settled('#x', { reason: 'spacing', hitArea: undefined })],
      }),
    );
    expect(md).not.toContain('| axe-core | engine-visual |');
    expect(md).toContain(
      '| visual/a.html | default | desktop | `#x` | violation | 16 × 16 |  | spacing exception: its 24 px circle touches no other target (spacing) |',
    );
  });

  it('says so when nothing disagrees', () => {
    expect(targetSizeDisagreementsToMarkdown(listTargetSizeDisagreements({}))).toContain(
      'No disagreements.',
    );
  });
});
