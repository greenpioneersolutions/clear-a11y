import type { StateTextCandidate, StateTextStyle } from './probe.js';
import type { GlyphContrast } from './pixels.js';
import {
  changedTexts,
  groupsToMeasure,
  mayMeasureGroup,
  planStateGroups,
  type PrepassResult,
  type PrepassVerdict,
  STATE_MAX_MS,
  STATE_SHARE,
  stateBudgetUntil,
  stateCapGap,
  stateMeasureKey,
  statePassed,
  statesToMeasure,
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
  const verdicts = (entries: [string, PrepassVerdict][]) =>
    new Map(entries.map(([k, verdict]): [string, PrepassResult] => [k, { verdict }]));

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
  const base = { truncated: false, unchecked: 0, toMeasure: 3, done: 3 };

  it('is no gap when every group whose look changes was measured or covered', () => {
    expect(stateCapGap(base)).toBe(false);
    // Twenty styles that look as at rest: covered by the pre-pass, nothing to measure.
    expect(stateCapGap({ ...base, toMeasure: 0, done: 0 })).toBe(false);
  });

  it('is a gap when a changed group was left unmeasured', () => {
    expect(stateCapGap({ ...base, done: 2 })).toBe(true);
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

describe('stateMeasureKey', () => {
  const t = (look: string, more: Partial<StateTextStyle['texts'][number]> = {}) => ({
    ...text(look),
    ...more,
  });
  const read = (texts: StateTextStyle['texts'], more: Partial<StateTextStyle> = {}) => ({
    hovered: false,
    focusVisible: false,
    texts,
    ...more,
  });
  const RED = 'rgb(186, 39, 16)';

  it('has no key when the state leaves every text as at rest', () => {
    expect(stateMeasureKey('a.nav', style(['blue|white']), style(['blue|white']))).toBeUndefined();
  });

  it('keys text on a solid background by color, threshold and background, not by class', () => {
    const rest = read([t('blue|white')]);
    const focus = (size: number) =>
      read([
        t(`white|${RED}|${size}`, { color: 'rgb(255, 255, 255)', fontSize: size, solid: RED }),
      ]);
    const nav = stateMeasureKey('a.nav[]', rest, focus(12));
    const footer = stateMeasureKey('a.footer[]', rest, focus(14.4));
    expect(nav).toBe(`solid|rgb(255, 255, 255)|4.5|${RED}`);
    // Another class and size, the same 4.5:1 threshold: the same measurement.
    expect(footer).toBe(nav);
    // Large text needs 3:1: another key.
    expect(stateMeasureKey('a.big[]', rest, focus(24))).toBe(`solid|rgb(255, 255, 255)|3|${RED}`);
  });

  it('keys on every changed text, in any order', () => {
    const rest = read([t('a'), t('b')]);
    const solid = (color: string) => t(`${color}|${RED}`, { color, solid: RED });
    const one = stateMeasureKey('x', rest, read([solid('rgb(1, 1, 1)'), solid('rgb(2, 2, 2)')]));
    const two = stateMeasureKey('y', rest, read([solid('rgb(2, 2, 2)'), solid('rgb(1, 1, 1)')]));
    expect(one).toBe(two);
  });

  it("keeps the group's own key when a changed text has no solid background or is translucent", () => {
    const rest = read([t('blue|white')]);
    const image = read([t('red|url(icon.png)')]);
    expect(stateMeasureKey('a.nav[]', rest, image)).toBe('own|a.nav[]|red|url(icon.png)');
    expect(stateMeasureKey('a.other[]', rest, image)).not.toBe(
      stateMeasureKey('a.nav[]', rest, image),
    );
    const faded = read([t('blue|0.5|white', { opacity: 0.5, solid: 'rgb(255, 255, 255)' })]);
    expect(stateMeasureKey('a.nav[]', rest, faded)).toMatch(/^own\|/);
  });

  it('gives hover and focus of one group the same own key when they look the same', () => {
    const rest = read([t('blue|white')]);
    const shown = [t('white|url(arrow.png)|red')];
    expect(stateMeasureKey('a.page[]', rest, read(shown, { hovered: true }))).toBe(
      stateMeasureKey('a.page[]', rest, read(shown, { focusVisible: true })),
    );
  });
});

describe('statesToMeasure', () => {
  it('measures both states of a group without keys (a listener, or the pre-pass could not tell)', () => {
    expect(statesToMeasure(undefined, new Set(['k']))).toEqual(['hover', 'focus']);
  });

  it('measures only the states whose look changes', () => {
    expect(statesToMeasure({ focus: 'f' }, new Set())).toEqual(['focus']);
    expect(statesToMeasure({}, new Set())).toEqual([]);
  });

  it('skips a state whose key already passed elsewhere on the page', () => {
    const keys = { hover: 'h', focus: 'f' };
    expect(statesToMeasure(keys, new Set(['f']))).toEqual(['hover']);
    expect(statesToMeasure(keys, new Set(['h', 'f']))).toEqual([]);
  });
});

describe('statePassed', () => {
  const glyphs = (median: number, p10 = median): GlyphContrast => ({
    samples: 100,
    median,
    p10,
    worst: p10,
  });

  const r = (g: GlyphContrast | undefined, threshold = 4.5, verified = true) => ({
    glyphs: g,
    threshold,
    verified,
  });

  it('passes when every changed text was measured whole above its threshold', () => {
    expect(statePassed(1, [r(glyphs(6.2))])).toBe(true);
    expect(statePassed(2, [r(glyphs(6.2)), r(glyphs(3.2), 3)])).toBe(true);
  });

  it('stands for nothing when a text fails, even only in its worst 10%', () => {
    expect(statePassed(1, [r(glyphs(2.1))])).toBe(false);
    expect(statePassed(1, [r(glyphs(5, 3))])).toBe(false);
  });

  it('stands for nothing when a changed text went unmeasured or was cut off', () => {
    expect(statePassed(2, [r(glyphs(6.2))])).toBe(false);
    expect(statePassed(1, [r(undefined)])).toBe(false);
    // Part of the text off screen, or too few glyph pixels: not a verified pass.
    expect(statePassed(1, [r(glyphs(6.2), 4.5, false)])).toBe(false);
    expect(statePassed(0, [])).toBe(false);
  });
});
