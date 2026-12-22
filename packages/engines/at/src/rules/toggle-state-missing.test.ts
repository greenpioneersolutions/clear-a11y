import {
  detectToggleStateMissing,
  toggleStateMissingRule,
  type PlainButtonStep,
  type ToggleStateMissingInput,
} from './toggle-state-missing.js';

const step = (look: string, over: Partial<PlainButtonStep> = {}): PlainButtonStep => ({
  look,
  stable: true,
  name: 'Favourite',
  text: '',
  state: '',
  page: 'light',
  ...over,
});

const input = (
  steps: PlainButtonStep[],
  over: Partial<ToggleStateMissingInput> = {},
): ToggleStateMissingInput => ({ declaresState: false, revealsContent: false, steps, ...over });

describe('at/toggle-state-missing', () => {
  it('has rule metadata', () => {
    expect(toggleStateMissingRule.id).toBe('at/toggle-state-missing');
    expect(toggleStateMissingRule.wcag).toEqual(['4.1.2']);
    expect(toggleStateMissingRule.tier).toBe('likely');
  });

  it('detects a button whose look toggles on and off with no state', () => {
    expect(
      detectToggleStateMissing(input([step('outline'), step('filled'), step('outline')])),
    ).toBe(true);
  });

  it('does not flag a button that already declares a state, or reveals a section', () => {
    const steps = [step('outline'), step('filled'), step('outline')];
    expect(detectToggleStateMissing(input(steps, { declaresState: true }))).toBe(false);
    expect(detectToggleStateMissing(input(steps, { revealsContent: true }))).toBe(false);
  });

  it('does not flag a change that does not revert, or no change at all', () => {
    expect(detectToggleStateMissing(input([step('a'), step('b'), step('b')]))).toBe(false);
    expect(detectToggleStateMissing(input([step('a'), step('a'), step('a')]))).toBe(false);
  });

  it('does not flag a button whose name or text says the new state', () => {
    expect(
      detectToggleStateMissing(
        input([
          step('a', { text: 'Follow', name: 'Follow' }),
          step('b', { text: 'Following', name: 'Following' }),
          step('a', { text: 'Follow', name: 'Follow' }),
        ]),
      ),
    ).toBe(false);
  });

  it('does not flag a button that adds a state attribute such as aria-current', () => {
    expect(
      detectToggleStateMissing(
        input([step('a'), step('b', { state: 'aria-current=page' }), step('a')]),
      ),
    ).toBe(false);
  });

  it('does not flag a theme switch that restyles the whole page', () => {
    expect(
      detectToggleStateMissing(
        input([step('a'), step('b', { page: 'dark' }), step('a', { page: 'light' })]),
      ),
    ).toBe(false);
  });

  it('does not flag a look that was still animating', () => {
    expect(
      detectToggleStateMissing(input([step('a'), step('b', { stable: false }), step('a')])),
    ).toBe(false);
  });
});
