import type { StateTextCandidate, StateTextStyle } from './probe.js';
import type { GlyphContrast } from './pixels.js';
import {
  changedTexts,
  groupsToMeasure,
  isNavigationError,
  mayMeasureGroup,
  orderGroupsToMeasure,
  planStateGroups,
  type PrepassResult,
  type PrepassVerdict,
  STATE_FLOOR_SHARE,
  STATE_MAX_MS,
  STATE_MIN_MS,
  STATE_SHARE,
  stateBudgetUntil,
  stateCapGap,
  stateMeasureKey,
  statePassed,
  statesToMeasure,
  type StateGroup,
  type StateKeys,
  walkStateGroups,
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
    expect(stateBudgetUntil(1_000, 60_000)).toBe(1_000 + 60_000 * STATE_SHARE);
    expect(stateBudgetUntil(0, 10_000_000)).toBe(STATE_MAX_MS);
    expect(stateBudgetUntil(500, -1)).toBe(500);
  });

  it('gives the check a floor when the share is small, as on a slow runner', () => {
    // 15 s left: a fifth is 3 s, the floor is 5 s.
    expect(stateBudgetUntil(0, 15_000)).toBe(STATE_MIN_MS);
  });

  it('never lets the floor take more than its share of the time left', () => {
    // 8 s left: the floor is cut to 3.2 s, so the checks after it keep the rest.
    expect(stateBudgetUntil(0, 8_000)).toBe(8_000 * STATE_FLOOR_SHARE);
    expect(stateBudgetUntil(0, 0)).toBe(0);
  });
});

describe('orderGroupsToMeasure', () => {
  const groups = (n: number): StateGroup[] =>
    planStateGroups(Array.from({ length: n }, (_, i) => control(i + 1, `style-${i + 1}`)));

  it('measures first the groups whose look the most groups share, then the cheapest', () => {
    // W3C BAD after/home: most links turn white on the same dark red when focused.
    const keyOf = new Map<number, StateKeys | undefined>([
      [1, { hover: 'own|1', focus: 'own|1' }],
      [2, undefined],
      [3, { hover: 'own|3', focus: 'solid|red' }],
      [4, { focus: 'solid|red' }],
      [5, { hover: 'solid|blue' }],
      [6, { hover: 'solid|blue', focus: 'solid|red' }],
    ]);
    const order = orderGroupsToMeasure(groups(6), (g) => keyOf.get(g.first.id));
    // 'solid|red' is shared by 3 groups (4 first: one state), 'solid|blue' by 2, then the rest.
    expect(order.map((g) => g.first.id)).toEqual([4, 3, 6, 5, 1, 2]);
  });

  it('puts controls with a listener of their own last: their handlers may load another page', () => {
    const groups3 = planStateGroups([control(1, 'a', true), control(2, 'b'), control(3, 'c')]);
    const keyOf = new Map<number, StateKeys>([
      [2, { hover: 'own|b', focus: 'own|b2' }],
      [3, { focus: 'own|c' }],
    ]);
    const order = orderGroupsToMeasure(groups3, (g) => keyOf.get(g.first.id));
    expect(order.map((g) => g.first.id)).toEqual([3, 2, 1]);
  });

  it('keeps page order when nothing is shared and every group costs the same', () => {
    const order = orderGroupsToMeasure(groups(3), () => undefined);
    expect(order.map((g) => g.first.id)).toEqual([1, 2, 3]);
  });

  it('measures fewer groups for real when a shared pass comes first', async () => {
    const keyOf = new Map<number, StateKeys>([
      [1, { hover: 'own|1' }],
      [2, { focus: 'solid|red' }],
      [3, { focus: 'solid|red' }],
      [4, { focus: 'solid|red' }],
    ]);
    const keysOf = (g: StateGroup) => keyOf.get(g.first.id);
    const progress = { done: 0 };
    const measuredIds: number[] = [];
    // Time for one measurement only. In page order it would go to group 1, and groups 2 to 4
    // would be a gap; measured first, group 2's pass covers groups 3 and 4.
    await walkStateGroups(orderGroupsToMeasure(groups(4), keysOf), progress, {
      keysOf,
      mayStart: (measured) => measured < 1,
      measure: async (g, states, k, passed) => {
        measuredIds.push(g.first.id);
        for (const s of states) if (k?.[s]) passed.add(k[s]);
      },
      leftPage: () => false,
    });
    expect(measuredIds).toEqual([2]);
    expect(progress.done).toBe(3);
  });
});

describe('isNavigationError', () => {
  it('knows the errors a page that loads another page causes', () => {
    expect(
      isNavigationError(
        new Error(
          'page.evaluate: Execution context was destroyed, most likely because of a navigation',
        ),
      ),
    ).toBe(true);
    expect(
      isNavigationError(new Error('Protocol error: Cannot find context with specified id')),
    ).toBe(true);
    expect(isNavigationError(new Error('frame.evaluate: Frame was detached'))).toBe(true);
    expect(isNavigationError(new Error('Target page, context or browser has been closed'))).toBe(
      true,
    );
    expect(isNavigationError('Inspected target navigated or closed')).toBe(true);
  });

  it('treats other errors as a failed measurement on a page still there', () => {
    expect(isNavigationError(new Error('page.screenshot: Timeout 5000ms exceeded'))).toBe(false);
    expect(isNavigationError(new TypeError('Cannot read properties of undefined'))).toBe(false);
    expect(isNavigationError(undefined)).toBe(false);
  });

  it('reads a long message quickly', () => {
    expect(isNavigationError(new Error('a'.repeat(100_000)))).toBe(false);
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

describe('walkStateGroups', () => {
  const groups = (n: number): StateGroup[] =>
    planStateGroups(Array.from({ length: n }, (_, i) => control(i + 1, `style-${i + 1}`)));

  it('counts a group as done when its measurement starts, even when the page navigates away', async () => {
    // keyboard/context-change-on-focus-navigation.html: focusing the link loads another page, so
    // the next page evaluation throws. That is not a cap gap.
    const progress = { done: 0 };
    const walk = walkStateGroups(groups(1), progress, {
      keysOf: () => undefined,
      mayStart: () => true,
      measure: () => Promise.reject(new Error('Execution context was destroyed')),
      leftPage: isNavigationError,
    });
    await expect(walk).rejects.toThrow('Execution context was destroyed');
    expect(progress.done).toBe(1);
    expect(stateCapGap({ truncated: false, unchecked: 0, toMeasure: 1, done: progress.done })).toBe(
      false,
    );
  });

  it('counts a group as done when the page changed, whatever the error says', async () => {
    // The new page has no probe, so the next evaluation fails with a TypeError.
    const progress = { done: 0 };
    const walk = walkStateGroups(groups(1), progress, {
      keysOf: () => undefined,
      mayStart: () => true,
      measure: () => Promise.reject(new TypeError('Cannot read properties of undefined')),
      leftPage: async () => true,
    });
    await expect(walk).rejects.toThrow(TypeError);
    expect(progress.done).toBe(1);
  });

  it('leaves a group unmeasured when its measurement fails on a page still there', async () => {
    const progress = { done: 0 };
    const failed: number[] = [];
    const measuredIds: number[] = [];
    await walkStateGroups(groups(3), progress, {
      keysOf: () => undefined,
      mayStart: () => true,
      measure: async (g) => {
        if (g.first.id === 2) throw new Error('page.screenshot: Timeout 5000ms exceeded');
        measuredIds.push(g.first.id);
      },
      leftPage: isNavigationError,
      onFailed: (g) => failed.push(g.first.id),
    });
    // The walk goes on past the failure, and the failed group is reported as a gap.
    expect(measuredIds).toEqual([1, 3]);
    expect(failed).toEqual([2]);
    expect(progress.done).toBe(2);
    expect(stateCapGap({ truncated: false, unchecked: 0, toMeasure: 3, done: progress.done })).toBe(
      true,
    );
  });

  it('covers groups whose keys passed, and skips them without measuring', async () => {
    const progress = { done: 0 };
    const measuredIds: number[] = [];
    const keys: StateKeys = { focus: 'solid|white|4.5|red' };
    await walkStateGroups(groups(3), progress, {
      keysOf: () => keys,
      mayStart: () => true,
      measure: async (g, _states, k, passed) => {
        measuredIds.push(g.first.id);
        if (k?.focus) passed.add(k.focus);
      },
      leftPage: () => false,
    });
    expect(measuredIds).toEqual([1]);
    expect(progress.done).toBe(3);
  });

  it('stops measuring at the cap, but still counts later groups a passed key covers', async () => {
    const progress = { done: 0 };
    const keyOf = new Map<number, StateKeys>([
      [1, { hover: 'a' }],
      [2, { hover: 'b' }],
      [3, { hover: 'a' }],
    ]);
    const measuredIds: number[] = [];
    await walkStateGroups(groups(3), progress, {
      keysOf: (g) => keyOf.get(g.first.id),
      mayStart: (measured) => measured < 1,
      measure: async (g, _states, k, passed) => {
        measuredIds.push(g.first.id);
        if (k?.hover) passed.add(k.hover);
      },
      leftPage: () => false,
    });
    expect(measuredIds).toEqual([1]);
    // Group 2 was left unmeasured (a gap); group 3 shares group 1's passing key (covered).
    expect(progress.done).toBe(2);
  });
});
