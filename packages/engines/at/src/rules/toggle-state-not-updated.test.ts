import {
  detectToggleStateNotUpdated,
  toggleStateNotUpdatedRule,
  type ToggleStep,
} from './toggle-state-not-updated.js';

const step = (look: string, value: string | null, over: Partial<ToggleStep> = {}): ToggleStep => ({
  look,
  stable: true,
  name: 'Email me about new orders',
  value,
  ...over,
});

describe('at/toggle-state-not-updated', () => {
  it('has rule metadata', () => {
    expect(toggleStateNotUpdatedRule.id).toBe('at/toggle-state-not-updated');
    expect(toggleStateNotUpdatedRule.wcag).toEqual(['4.1.2']);
    expect(toggleStateNotUpdatedRule.tier).toBe('violation');
  });

  it('detects a switch whose look flips while aria-checked stays false', () => {
    expect(
      detectToggleStateNotUpdated({
        attribute: 'aria-checked',
        steps: [step('off', 'false'), step('on', 'false'), step('off', 'false')],
      }),
    ).toEqual({ press: 1, value: 'false' });
  });

  it('detects a state that changes once and then sticks', () => {
    expect(
      detectToggleStateNotUpdated({
        attribute: 'aria-pressed',
        steps: [step('off', 'false'), step('on', 'true'), step('off', 'true')],
      }),
    ).toEqual({ press: 2, value: 'true' });
  });

  it('detects a mixed checkbox that looks checked but stays mixed', () => {
    expect(
      detectToggleStateNotUpdated({
        attribute: 'aria-checked',
        steps: [step('dash', 'mixed'), step('tick', 'mixed'), step('empty', 'mixed')],
      }),
    ).toEqual({ press: 1, value: 'mixed' });
  });

  it('does not flag a toggle whose state follows its look (including a mixed cycle)', () => {
    expect(
      detectToggleStateNotUpdated({
        attribute: 'aria-checked',
        steps: [step('off', 'false'), step('on', 'true'), step('off', 'false')],
      }),
    ).toBeNull();
    expect(
      detectToggleStateNotUpdated({
        attribute: 'aria-checked',
        steps: [step('dash', 'mixed'), step('tick', 'true'), step('empty', 'false')],
      }),
    ).toBeNull();
  });

  it('leaves out a control with no visible change, or a one-off change', () => {
    expect(
      detectToggleStateNotUpdated({
        attribute: 'aria-pressed',
        steps: [step('a', 'false'), step('a', 'false'), step('a', 'false')],
      }),
    ).toBeNull();
    // Changed once (became disabled, say) and then stayed.
    expect(
      detectToggleStateNotUpdated({
        attribute: 'aria-pressed',
        steps: [step('a', 'false'), step('b', 'false'), step('b', 'false')],
      }),
    ).toBeNull();
  });

  it('leaves out an unstable look (still animating)', () => {
    expect(
      detectToggleStateNotUpdated({
        attribute: 'aria-checked',
        steps: [step('off', 'false'), step('on', 'false', { stable: false }), step('off', 'false')],
      }),
    ).toBeNull();
  });

  it('leaves a missing attribute to axe-core', () => {
    expect(
      detectToggleStateNotUpdated({
        attribute: 'aria-checked',
        steps: [step('off', null), step('on', null), step('off', null)],
      }),
    ).toBeNull();
  });

  it('leaves out a control whose name changes with its look', () => {
    expect(
      detectToggleStateNotUpdated({
        attribute: 'aria-pressed',
        steps: [
          step('a', 'false', { name: 'Mute' }),
          step('b', 'false', { name: 'Unmute' }),
          step('a', 'false', { name: 'Mute' }),
        ],
      }),
    ).toBeNull();
  });

  it('needs all three reads', () => {
    expect(
      detectToggleStateNotUpdated({
        attribute: 'aria-checked',
        steps: [step('off', 'false'), step('on', 'false')],
      }),
    ).toBeNull();
  });
});
