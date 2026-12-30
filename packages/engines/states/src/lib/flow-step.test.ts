import { FLOW_MAX_STATES, statesLimit, undone } from './discover.js';
import { NoFreshPage, pressableHere, stateLabel, unlessNoFreshPage } from './flow-step.js';

describe('engine-states on flow steps (ADR 0035, Amendment 2)', () => {
  it("labels findings with the step's state, and opened states under it", () => {
    const flow = { state: 'checkout/basket', flowStep: true };
    expect(stateLabel(flow, 'default')).toBe('checkout/basket');
    expect(stateLabel(flow, 'form-empty#signup')).toBe('checkout/basket>form-empty#signup');
    // Off flow steps the engine's own ids are kept.
    expect(stateLabel({ state: 'default' }, 'form-empty#signup')).toBe('form-empty#signup');
  });

  it('never presses a commit-like control on a flow step', () => {
    const items = [{ name: 'Place order' }, { name: 'Show details' }, { name: 'Pay now' }];
    expect(pressableHere(items, true, (i) => i.name).map((i) => i.name)).toEqual(['Show details']);
    expect(pressableHere(items, false, (i) => i.name)).toHaveLength(3);
    // A name that is empty after trimming can't be judged, so it isn't pressed either.
    const blank = [{ name: '' }, { name: '  ' }, { name: 'Next' }];
    expect(pressableHere(blank, true, (i) => i.name).map((i) => i.name)).toEqual(['Next']);
    expect(pressableHere(items, undefined, (i) => i.name)).toHaveLength(3);
  });

  it('stops a check when no fresh page is left, and keeps the fallback for other errors', () => {
    const fallback = unlessNoFreshPage(false);
    expect(fallback(new Error('detached'))).toBe(false);
    expect(() => fallback(new NoFreshPage())).toThrow(NoFreshPage);
  });

  it('keeps at most 3 states on a flow step', () => {
    expect(FLOW_MAX_STATES).toBe(3);
    expect(statesLimit(12, true)).toBe(3);
    expect(statesLimit(2, true)).toBe(2);
    expect(statesLimit(12, false)).toBe(12);
    expect(statesLimit(12, undefined)).toBe(12);
  });

  it('goes on without a reset only when the page shows what it showed before', () => {
    expect(undone({ added: [], removed: [] })).toBe(true);
    expect(undone({ added: [4], removed: [] })).toBe(false);
    expect(undone({ added: [], removed: [2] })).toBe(false);
  });
});
