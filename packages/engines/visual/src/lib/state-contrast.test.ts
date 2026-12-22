import type { StateTextCandidate, StateTextStyle } from './probe.js';
import {
  changedTexts,
  planStateTriggers,
  STATE_MAX_MS,
  STATE_SHARE,
  stateBudgetUntil,
} from './state-contrast.js';

const control = (id: number, styleKey: string): StateTextCandidate => ({
  id,
  selector: `#c${id}`,
  name: `Control ${id}`,
  kind: 'link',
  texts: [id],
  styleKey,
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

describe('planStateTriggers', () => {
  it('measures one control of each resting style first, then the repeats, in page order', () => {
    const plan = planStateTriggers(
      [control(1, 'nav'), control(2, 'nav'), control(3, 'nav'), control(4, 'button')],
      3,
    );
    expect(plan.order.map((c) => c.id)).toEqual([1, 4, 2]);
    expect(plan.groupsLeft).toBe(0);
  });

  it('counts the style groups the cap left out', () => {
    const plan = planStateTriggers([control(1, 'a'), control(2, 'b'), control(3, 'c')], 2);
    expect(plan.order.map((c) => c.id)).toEqual([1, 2]);
    expect(plan.groupsLeft).toBe(1);
  });

  it('measures nothing when the check is off', () => {
    expect(planStateTriggers([control(1, 'a')], 0)).toEqual({ order: [], groupsLeft: 1 });
    expect(planStateTriggers([], 10)).toEqual({ order: [], groupsLeft: 0 });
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
