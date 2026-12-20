import {
  evaluateUnmarked,
  unmarkedWidgetKeyboardRule,
  type RevealResult,
  type UnmarkedKind,
} from './unmarked-widget-keyboard.js';

const result = (trigger: string, o: Partial<RevealResult> = {}): RevealResult => ({
  trigger,
  click: true,
  focusable: true,
  keys: true,
  ...o,
});

const run = (kind: UnmarkedKind, results: RevealResult[]) =>
  evaluateUnmarked({ kind, selector: '#group', results });

describe('widgets/unmarked-widget-keyboard', () => {
  it('has rule metadata', () => {
    expect(unmarkedWidgetKeyboardRule.id).toBe('widgets/unmarked-widget-keyboard');
    expect(unmarkedWidgetKeyboardRule.wcag).toEqual(['2.1.1']);
    expect(unmarkedWidgetKeyboardRule.tier).toBe('likely');
  });

  it('accepts unmarked tabs whose links work from the keyboard', () => {
    expect(run('unmarked-tabs', [result('#t2'), result('#t3')])).toEqual([]);
  });

  it('reports nothing when no click showed anything (not really a widget)', () => {
    expect(
      run('unmarked-accordion', [
        result('#h1', { click: false, keys: false }),
        result('#h2', { click: false, focusable: false, keys: false }),
      ]),
    ).toEqual([]);
  });

  it('is likely when focusable controls show content on click but not on Enter or Space', () => {
    const [p, ...rest] = run('unmarked-tabs', [
      result('#t2', { keys: false }),
      result('#t3', { keys: false }),
      result('#t4'),
    ]);
    expect(rest).toEqual([]);
    expect(p).toMatchObject({
      ruleId: 'widgets/unmarked-widget-keyboard',
      wcag: ['2.1.1'],
      tier: 'likely',
      selector: '#group',
      data: { kind: 'unmarked-tabs', triggers: ['#t2', '#t3'] },
    });
    expect(p?.message).toContain('Clicking 2 of 3 tabs shows their panels');
  });

  it('asks when the controls cannot take focus (GDS concertina)', () => {
    const [p] = run('unmarked-accordion', [
      result('dt:nth-of-type(1)', { focusable: false, keys: false }),
      result('dt:nth-of-type(2)', { focusable: false, keys: false }),
    ]);
    expect(p).toMatchObject({ tier: 'needs-review', wcag: ['2.1.1'] });
    expect(p?.message).toContain('accordion');
    expect(p?.question).toBeDefined();
  });

  it('never reports a violation, the pattern is inferred', () => {
    const problems = run('unmarked-menu', [
      result('#m', { keys: false }),
      result('#n', { focusable: false, keys: false }),
    ]);
    expect(problems.map((p) => p.tier).sort()).toEqual(['likely', 'needs-review']);
  });

  it('words a single menu trigger in the singular', () => {
    const [p] = run('unmarked-menu', [result('#account', { keys: false })]);
    expect(p?.message).toContain('Clicking its trigger shows its list of links');
  });
});
