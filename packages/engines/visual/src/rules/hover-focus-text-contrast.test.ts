import {
  controlTier,
  detectHoverFocusTextContrast,
  hoverFocusTextContrastRule,
} from './hover-focus-text-contrast.js';

const g = (median: number, p10 = median, samples = 500) => ({
  samples,
  median,
  p10,
  worst: p10,
});

describe('visual/hover-focus-text-contrast', () => {
  it('has rule metadata', () => {
    expect(hoverFocusTextContrastRule.id).toBe('visual/hover-focus-text-contrast');
    expect(hoverFocusTextContrastRule.wcag).toEqual(['1.4.3']);
    expect(hoverFocusTextContrastRule.tier).toBe('violation');
  });

  it('is a violation when the median fails in the state and the text passes at rest', () => {
    // A link that turns from #0b57d0 (6.5:1) to #9db8e8 (about 2:1) on hover.
    expect(
      detectHoverFocusTextContrast({
        state: g(2.1),
        threshold: 4.5,
        rest: g(6.5),
        restThreshold: 4.5,
      }),
    ).toBe('violation');
  });

  it('is likely when only the worst 10% fails in the state', () => {
    expect(
      detectHoverFocusTextContrast({
        state: g(5.4, 4.1),
        threshold: 4.5,
        rest: g(7),
        restThreshold: 4.5,
      }),
    ).toBe('likely');
  });

  it('reports a state the text could not be measured in at rest (a link shown only on focus)', () => {
    expect(
      detectHoverFocusTextContrast({
        state: g(1.9),
        threshold: 4.5,
        rest: undefined,
        restThreshold: 4.5,
      }),
    ).toBe('violation');
  });

  it('leaves text that already fails at rest to the default-state rules', () => {
    expect(
      detectHoverFocusTextContrast({
        state: g(2),
        threshold: 4.5,
        rest: g(2.5),
        restThreshold: 4.5,
      }),
    ).toBeUndefined();
    // Only part of it failed at rest, all of it fails on hover: the state made it worse.
    expect(
      detectHoverFocusTextContrast({
        state: g(2),
        threshold: 4.5,
        rest: g(5, 4),
        restThreshold: 4.5,
      }),
    ).toBe('violation');
  });

  it('uses the threshold of each state (bold large text on hover needs 3:1)', () => {
    expect(
      detectHoverFocusTextContrast({
        state: g(3.4),
        threshold: 3,
        rest: g(8),
        restThreshold: 4.5,
      }),
    ).toBeUndefined();
  });

  it('passes readable states and ignores tiny samples', () => {
    expect(
      detectHoverFocusTextContrast({
        state: g(8.6),
        threshold: 4.5,
        rest: g(6),
        restThreshold: 4.5,
      }),
    ).toBeUndefined();
    expect(
      detectHoverFocusTextContrast({
        state: g(1.2, 1.2, 5),
        threshold: 4.5,
        rest: g(6),
        restThreshold: 4.5,
      }),
    ).toBeUndefined();
    expect(
      detectHoverFocusTextContrast({
        state: undefined,
        threshold: 4.5,
        rest: undefined,
        restThreshold: 4.5,
      }),
    ).toBeUndefined();
  });

  it('gives a control the most severe tier of its states', () => {
    expect(
      controlTier([
        { state: 'hover', tier: 'likely' },
        { state: 'focus', tier: 'violation' },
      ]),
    ).toBe('violation');
    expect(controlTier([{ state: 'focus', tier: 'likely' }])).toBe('likely');
    expect(controlTier([])).toBeUndefined();
  });
});
