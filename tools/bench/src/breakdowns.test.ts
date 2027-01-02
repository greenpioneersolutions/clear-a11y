import {
  breakdownsToMarkdown,
  classify412,
  computeBreakdowns,
  insertAfterSection,
  issuesOfPage,
  issuesOfSuite,
  kind412Breakdown,
  outcomesFor,
  technique132Breakdown,
  techniquesOf,
  type BreakdownIssue,
  type BreakdownResult,
} from './breakdowns.js';

const issue = (
  id: string,
  wcag: string[],
  description: string,
  extra: Partial<BreakdownIssue> = {},
) => ({
  id,
  wcag,
  description,
  ...extra,
});

describe('outcomesFor', () => {
  const result: BreakdownResult = {
    matched: [
      { id: 'a', wcag: ['4.1.2'], rules: ['static/button-name'] },
      { id: 'b', wcag: ['2.1.1', '4.1.2'], rules: ['keyboard/click-not-focusable'] },
      { id: 'c', wcag: ['2.1.1', '4.1.2'], rules: ['static/link-name'], uncited: ['4.1.2'] },
      { id: 'd', wcag: ['1.1.1'], rules: ['static/image-alt'] },
    ],
    missed: [{ id: 'e', wcag: ['4.1.2'] }],
  };

  it('counts an issue as found under a criterion only when a matching finding cites it', () => {
    const o = outcomesFor(result, '4.1.2');
    expect([...o.keys()]).toEqual(['a', 'b', 'c', 'e']);
    expect(o.get('a')).toEqual({ clearA11y: true, axeCore: true });
    expect(o.get('b')).toEqual({ clearA11y: true, axeCore: false });
    expect(o.get('c')).toEqual({ clearA11y: false, axeCore: false });
    expect(o.get('e')).toEqual({ clearA11y: false, axeCore: false });
  });

  it('treats a result recorded before `matched` existed as all missed', () => {
    expect(outcomesFor({ missed: [{ id: 'x', wcag: ['1.3.2'] }] }, '1.3.2').get('x')).toEqual({
      clearA11y: false,
      axeCore: false,
    });
  });
});

describe('classify412', () => {
  it('takes the kind tag of an issue whose first criterion is 4.1.2', () => {
    expect(classify412(issue('x', ['4.1.2'], 'The slider has no name', { kind: 'value' }))).toEqual(
      {
        kind: 'value',
        via: 'kind',
      },
    );
  });

  it("ignores a kind that belongs to another criterion (a 1.3.5 token kind isn't a 4.1.2 kind)", () => {
    expect(
      classify412(issue('x', ['1.3.5', '4.1.2'], 'Field has no label', { kind: 'missing' })),
    ).toEqual({ kind: 'name', via: 'description' });
  });

  it.each([
    ['Keyboard Access: Fake button is not keyboard accessible', 'role'],
    ['Keyboard Access: Link with a role=button does not work with space bar', 'role'],
    ['The page body has aria-hidden="true", so screen readers are told nothing is there.', 'role'],
    ['Pay now is a div with a click handler: a keyboard-only user cannot reach it.', 'role'],
    ['Buttons: Uninformative alt attribute value on image button', 'name'],
    ['Links: Blank link text', 'name'],
    ['Links: Image link with no alternative text', 'name'],
    ['The account link is an icon with no accessible name.', 'name'],
    ['The menu button keeps aria-expanded="false" after it opens the menu.', 'state'],
    ['The slider never updates aria-valuenow as it moves, though its name is right.', 'value'],
  ])('reads the kind of a secondary 4.1.2 issue from its description: %s', (text, kind) => {
    expect(classify412(issue('x', ['2.1.1', '4.1.2'], text))).toEqual({
      kind,
      via: 'description',
    });
  });

  it('falls back to the rule id, then to "other"', () => {
    expect(
      classify412(
        issue('x', ['2.1.1', '4.1.2'], 'Save is a span you cannot reach', {
          ruleId: 'keyboard/click-not-focusable',
        }),
      ),
    ).toEqual({ kind: 'role', via: 'rule' });
    expect(
      classify412(
        issue('x', ['2.1.1', '4.1.2'], 'The switch toggles with Enter but not Space', {
          ruleId: 'widgets/custom-control-keyboard',
        }),
      ),
    ).toEqual({ kind: 'other', via: 'none' });
  });

  it('does not match words inside other words ("rename", "username", "statement")', () => {
    expect(
      classify412(issue('x', ['2.1.1', '4.1.2'], 'The username statement rolls over')).kind,
    ).toBe('other');
  });

  it('handles a long adversarial description quickly', () => {
    const text = `${'- '.repeat(50_000)}!${' a'.repeat(50_000)}`;
    expect(classify412(issue('x', ['2.1.1', '4.1.2'], text)).kind).toBe('other');
  });
});

describe('kind412Breakdown', () => {
  const issues = [
    issue('n1', ['4.1.2'], 'Button has no name', { kind: 'name' }),
    issue('n2', ['1.1.1', '4.1.2'], 'Image button has no alt attribute'),
    issue('r1', ['4.1.2'], 'Focusable inside aria-hidden', { kind: 'role' }),
    issue('s1', ['4.1.2'], 'Tab keeps aria-selected false', { kind: 'state' }),
    issue('o1', ['2.1.1', '4.1.2'], 'The switch toggles with Enter but not Space'),
    issue('x1', ['1.4.3'], 'Low contrast'),
  ];
  const result: BreakdownResult = {
    matched: [
      { id: 'n1', wcag: ['4.1.2'], rules: ['static/button-name'] },
      { id: 'n2', wcag: ['1.1.1', '4.1.2'], rules: ['static/input-image-alt'] },
      { id: 'r1', wcag: ['4.1.2'], rules: ['at/role-missing'] },
      { id: 'x1', wcag: ['1.4.3'], rules: ['static/color-contrast'] },
    ],
    missed: [
      { id: 's1', wcag: ['4.1.2'] },
      { id: 'o1', wcag: ['2.1.1', '4.1.2'] },
    ],
  };

  it('splits every 4.1.2 issue by kind, with Clear A11Y and axe-core recall per kind', () => {
    const b = kind412Breakdown(issues, result);
    expect(b?.total).toEqual({
      expected: 5,
      clearA11y: { matched: 3, recall: 0.6 },
      axeCore: { matched: 2, recall: 0.4 },
    });
    expect(Object.keys(b?.byKind ?? {})).toEqual(['name', 'role', 'state', 'other']);
    expect(b?.byKind.name).toEqual({
      expected: 2,
      clearA11y: { matched: 2, recall: 1 },
      axeCore: { matched: 2, recall: 1 },
    });
    expect(b?.byKind.role?.axeCore).toEqual({ matched: 0, recall: 0 });
    expect(b?.classifiedBy).toEqual({ kind: 3, description: 1, rule: 0, none: 1 });
    expect(b?.other).toEqual([
      { id: 'o1', description: 'The switch toggles with Enter but not Space' },
    ]);
  });

  it('only counts issues the result scored (a filtered or sharded run)', () => {
    const b = kind412Breakdown(issues, { matched: [], missed: [{ id: 'r1', wcag: ['4.1.2'] }] });
    expect(b?.total.expected).toBe(1);
    expect(Object.keys(b?.byKind ?? {})).toEqual(['role']);
  });

  it('is undefined when no scored issue lists 4.1.2', () => {
    expect(kind412Breakdown(issues, { missed: [{ id: 'x1', wcag: ['1.4.3'] }] })).toBeUndefined();
  });
});

describe('techniquesOf', () => {
  it('takes the techniques tag first, keeping only known codes', () => {
    expect(
      techniquesOf(issue('x', ['1.3.2'], 'Steps reordered (F49)', { techniques: ['F1', 'G57'] })),
    ).toEqual({ techniques: ['F1'], via: 'tag' });
  });

  it('reads codes the description names, in report order', () => {
    expect(
      techniquesOf(
        issue(
          'w3c-bad/before-home/1.3.2',
          ['1.3.2'],
          '1.3.2 Meaningful Sequence: Failure F49 - layout table; Failure F1 - positioning with CSS',
        ),
      ),
    ).toEqual({ techniques: ['F1', 'F49'], via: 'description' });
    expect(
      techniquesOf(issue('x', ['1.3.2'], '"SALE" typed as S A L E (F32).')).techniques,
    ).toEqual(['F32']);
  });

  it('does not read F10 or F13 as F1', () => {
    expect(techniquesOf(issue('x', ['1.3.2'], 'Failure F10 and F13')).techniques).toEqual([]);
  });

  it('falls back to the rule, then to none', () => {
    expect(
      techniquesOf(issue('x', ['1.3.2'], 'Reversed steps', { ruleId: 'at/reading-order' })),
    ).toEqual({ techniques: ['F1'], via: 'rule' });
    expect(
      techniquesOf(issue('x', ['1.3.2'], 'Mixed text', { ruleId: 'at/mixed-direction-text' }))
        .techniques,
    ).toEqual(['H34', 'H56']);
    expect(techniquesOf(issue('x', ['1.3.2'], '1.3.2 Meaningful Sequence: fail'))).toEqual({
      techniques: [],
      via: 'none',
    });
  });
});

describe('technique132Breakdown', () => {
  const issues = [
    issue('f1', ['1.3.2'], 'Reversed with CSS', { ruleId: 'at/reading-order' }),
    issue('bad', ['1.3.2'], 'Failure F1 ...; Failure F49 ...'),
    issue('f32', ['1.3.2'], 'Spaced letters (F32)'),
    issue('none', ['1.3.2'], '1.3.2 Meaningful Sequence: fail'),
  ];
  const result: BreakdownResult = {
    matched: [
      { id: 'f1', wcag: ['1.3.2'], rules: ['at/reading-order'] },
      { id: 'bad', wcag: ['1.3.2'], rules: ['at/layout-table-reading-order'] },
      { id: 'none', wcag: ['1.3.2'], rules: ['at/reading-order'] },
    ],
    missed: [{ id: 'f32', wcag: ['1.3.2'] }],
  };

  it('counts an issue under each technique it names, and the total once', () => {
    const b = technique132Breakdown(issues, result);
    expect(b?.total.expected).toBe(4);
    expect(b?.total.clearA11y).toEqual({ matched: 3, recall: 0.75 });
    expect(Object.keys(b?.byTechnique ?? {})).toEqual(['F1', 'F32', 'F49', 'other']);
    expect(b?.byTechnique.F1?.expected).toBe(2);
    expect(b?.byTechnique.F49?.clearA11y).toEqual({ matched: 1, recall: 1 });
    expect(b?.byTechnique.F32?.clearA11y).toEqual({ matched: 0, recall: 0 });
    expect(b?.byTechnique.F1?.axeCore).toEqual({ matched: 0, recall: 0 });
    expect(b?.classifiedBy).toEqual({ tag: 0, description: 2, rule: 1, none: 1 });
    expect(b?.other.map((o) => o.id)).toEqual(['none']);
  });
});

describe('markdown', () => {
  const issues = [
    issue('n1', ['4.1.2'], 'Button has no name', { kind: 'name' }),
    issue('o1', ['2.1.1', '4.1.2'], 'Toggles | with `Enter` \\'),
    issue('f1', ['1.3.2'], 'Reversed', { ruleId: 'at/reading-order' }),
  ];
  const result: BreakdownResult = {
    matched: [{ id: 'n1', wcag: ['4.1.2'], rules: ['static/button-name'] }],
    missed: [
      { id: 'o1', wcag: ['2.1.1', '4.1.2'] },
      { id: 'f1', wcag: ['1.3.2'] },
    ],
  };

  it('renders both tables with the unclassified entries listed', () => {
    const md = breakdownsToMarkdown(computeBreakdowns(issues, result));
    expect(md).toContain('## 4.1.2 by kind: Clear A11Y and the axe-core layer');
    expect(md).toContain(
      '| Name or description missing or wrong (`name`) | 1 | 100.0% (1/1) | 100.0% (1/1) |',
    );
    expect(md).toContain('| **All 4.1.2** | 2 | 50.0% (1/2) | 50.0% (1/2) |');
    expect(md).toContain('- `o1`: Toggles with Enter \\\\');
    expect(md).toContain('## 1.3.2 by technique: Clear A11Y and the axe-core layer');
    expect(md).toContain(
      '| F1 | Changing the meaning of content by positioning information with CSS | 1 | 0.0% (0/1) | 0.0% (0/1) |',
    );
  });

  it('renders nothing without breakdowns', () => {
    expect(breakdownsToMarkdown(undefined)).toBe('');
    expect(computeBreakdowns(issues, { missed: [] })).toBeUndefined();
  });
});

describe('insertAfterSection', () => {
  const md = '# Report\n\n## Recall by kind\n\n| a |\n\n## Gaps\n\nnone\n';

  it('puts the extra lines between the section and the next heading', () => {
    expect(insertAfterSection(md, 'Recall by kind', '\n## New\n\nrow\n')).toBe(
      '# Report\n\n## Recall by kind\n\n| a |\n\n## New\n\nrow\n\n## Gaps\n\nnone\n',
    );
  });

  it('appends when the section is missing or last', () => {
    expect(insertAfterSection('# R\n', 'Recall by kind', '\n## New\n')).toBe('# R\n\n## New\n');
    expect(
      insertAfterSection('# R\n\n## Recall by kind\n\nx\n', 'Recall by kind', '\n## N\n'),
    ).toBe('# R\n\n## Recall by kind\n\nx\n\n## N\n');
    expect(insertAfterSection(md, 'Recall by kind', '')).toBe(md);
  });
});

describe('loading expected entries', () => {
  it('keeps the breakdown fields, the optional techniques tag included', () => {
    expect(
      issuesOfPage({
        page: 'wcag/x.html',
        issues: [
          {
            id: 'wcag/x#1',
            wcag: ['1.3.2'],
            selector: '#a',
            layer: 'at',
            description: 'Reordered',
            techniques: ['F1'],
          },
          { id: 'wcag/x#2', wcag: ['4.1.2'], description: 'No name', kind: 'name', ruleId: 'r' },
          { id: 3, wcag: ['4.1.2'] },
          'junk',
        ],
      }),
    ).toEqual([
      { id: 'wcag/x#1', wcag: ['1.3.2'], description: 'Reordered', techniques: ['F1'] },
      { id: 'wcag/x#2', wcag: ['4.1.2'], description: 'No name', ruleId: 'r', kind: 'name' },
    ]);
  });

  it('reads every page of an external suite, and nothing from other shapes', () => {
    expect(
      issuesOfSuite({
        source: { id: 's' },
        pages: [
          { page: 'a.html', issues: [{ id: 's/1', wcag: ['1.3.2'], description: 'F1' }] },
          { page: 'b.html', issues: [] },
        ],
      }).map((i) => i.id),
    ).toEqual(['s/1']);
    expect(issuesOfSuite([])).toEqual([]);
    expect(issuesOfPage(null)).toEqual([]);
  });
});
