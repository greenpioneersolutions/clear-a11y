import type { StateTextCandidate, StateTextStyle } from './probe.js';
import {
  changedTexts,
  groupsToMeasure,
  mayMeasureGroup,
  planStateGroups,
  type PrepassVerdict,
  STATE_MAX_MS,
  STATE_SHARE,
  stateBudgetUntil,
  stateCapGap,
} from './state-contrast.js';

const control = (id: number, styleKey: string, listened = false): StateTextCandidate => ({
  id,
  selector: `#c${id}`,
  name: `Control ${id}`,
  kind: 'link',
  texts: [id],
  styleKey,
  listened,
});

const text = (look: string) => ({
  look,
  color: 'rgb(11, 87, 208)',
  opacity: 1,
  fontSize: 16,
  fontWeight: 400,
});

const style = (looks: string[], more: Partial<StateTextStyle> = {}): StateTextStyle => ({
  hovered: false,
  focusVisible: false,
  texts: looks.map(text),
  ...more,
});

describe('planStateGroups', () => {
  it('groups controls by resting style, in the page order of their first control', () => {
    const groups = planStateGroups([
      control(1, 'nav'),
      control(2, 'nav'),
      control(3, 'button'),
      control(4, 'nav'),
    ]);
    expect(groups.map((g) => [g.key, g.first.id, g.size])).toEqual([
      ['nav', 1, 3],
      ['button', 3, 1],
    ]);
  });

  it('keeps controls with their own hover or focus listener in a group of their own', () => {
    const groups = planStateGroups([control(1, 'nav'), control(2, 'nav', true)]);
    expect(groups.map((g) => [g.first.id, g.first.listened])).toEqual([
      [1, false],
      [2, true],
    ]);
  });

  it('has no groups without controls', () => {
    expect(planStateGroups([])).toEqual([]);
  });
});

describe('groupsToMeasure', () => {
  const verdicts = (entries: [string, PrepassVerdict][]) => new Map(entries);

  it('measures only the groups whose look changes, or may change, in a forced state', () => {
    const groups = planStateGroups(
      Array.from({ length: 14 }, (_, i) => control(i + 1, `style-${i + 1}`)),
    );
    const v = verdicts(groups.map((g) => [g.key, g.key === 'style-12' ? 'changed' : 'same']));
    const plan = groupsToMeasure(groups, v);
    expect(plan.measure.map((g) => g.first.id)).toEqual([12]);
    expect(plan.unchecked).toBe(0);
  });

  it('measures groups the pre-pass could not tell about', () => {
    const groups = planStateGroups([control(1, 'a'), control(2, 'b')]);
    const plan = groupsToMeasure(
      groups,
      verdicts([
        ['a', 'unknown'],
        ['b', 'same'],
      ]),
    );
    expect(plan.measure.map((g) => g.first.id)).toEqual([1]);
  });

  it('always measures controls with a listener, whatever the pre-pass found', () => {
    const groups = planStateGroups([control(1, 'a'), control(2, 'a', true)]);
    const plan = groupsToMeasure(groups, verdicts([['a', 'same']]));
    expect(plan.measure.map((g) => g.first.id)).toEqual([2]);
    expect(plan.unchecked).toBe(0);
  });

  it('counts the groups the pre-pass did not reach', () => {
    const groups = planStateGroups([control(1, 'a'), control(2, 'b'), control(3, 'c')]);
    const plan = groupsToMeasure(groups, verdicts([['a', 'same']]));
    expect(plan.measure).toEqual([]);
    expect(plan.unchecked).toBe(2);
  });
});

describe('mayMeasureGroup', () => {
  it('measures up to the configured number of groups, inside the time share', () => {
    expect(mayMeasureGroup(0, 40, 100, 200)).toBe(true);
    expect(mayMeasureGroup(39, 40, 100, 200)).toBe(true);
    expect(mayMeasureGroup(40, 40, 100, 200)).toBe(false);
    expect(mayMeasureGroup(0, 40, 200, 200)).toBe(false);
  });

  it('measures nothing when the check is off', () => {
    expect(mayMeasureGroup(0, 0, 0, 1_000)).toBe(false);
  });
});

describe('stateCapGap', () => {
  const base = { truncated: false, unchecked: 0, toMeasure: 3, measured: 3 };

  it('is no gap when every group whose look changes was measured', () => {
    expect(stateCapGap(base)).toBe(false);
    // Twenty styles that look as at rest: covered by the pre-pass, nothing to measure.
    expect(stateCapGap({ ...base, toMeasure: 0, measured: 0 })).toBe(false);
  });

  it('is a gap when a changed group was left unmeasured', () => {
    expect(stateCapGap({ ...base, measured: 2 })).toBe(true);
  });

  it('is a gap when the pre-pass did not reach a group, or the probe stopped early', () => {
    expect(stateCapGap({ ...base, unchecked: 1 })).toBe(true);
    expect(stateCapGap({ ...base, truncated: true })).toBe(true);
  });
});

describe('changedTexts', () => {
  it('lists the text elements whose look the state changed', () => {
    const rest = style(['blue|1|white', 'gray|1|white']);
    const hover = style(['pale-blue|1|white', 'gray|1|white'], { hovered: true });
    expect(changedTexts(rest, hover)).toEqual([0]);
  });

  it('finds a background change behind unchanged text color', () => {
    const rest = style(['white|1|rgb(0, 0, 0)']);
    const focus = style(['white|1|rgb(200, 200, 200)'], { focusVisible: true });
    expect(changedTexts(rest, focus)).toEqual([0]);
  });

  it('lists nothing when the state only adds an underline or an outline', () => {
    const rest = style(['blue|1|white']);
    expect(changedTexts(rest, style(['blue|1|white'], { hovered: true }))).toEqual([]);
  });

  it('ignores text elements that are not in both reads', () => {
    expect(changedTexts(style([]), style(['blue|1|white']))).toEqual([]);
  });
});

describe('stateBudgetUntil', () => {
  it('takes a share of the time left, up to a ceiling', () => {
    expect(stateBudgetUntil(1_000, 10_000)).toBe(1_000 + 10_000 * STATE_SHARE);
    expect(stateBudgetUntil(0, 10_000_000)).toBe(STATE_MAX_MS);
    expect(stateBudgetUntil(500, -1)).toBe(500);
  });
});
