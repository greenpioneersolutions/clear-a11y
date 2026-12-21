import {
  detectStateChangeContrast,
  MIN_STATE_CHANGE_PIXELS,
  minStrongPixels,
  stateChangeContrastRule,
} from './state-change-contrast.js';

describe('visual/state-change-contrast', () => {
  it('has rule metadata', () => {
    expect(stateChangeContrastRule.id).toBe('visual/state-change-contrast');
    expect(stateChangeContrastRule.wcag).toEqual(['1.4.11']);
    expect(stateChangeContrastRule.tier).toBe('likely');
  });

  it('reports a checked state drawn only with a faint fill (no pixel reaches 3:1)', () => {
    expect(detectStateChangeContrast({ changed: 196, strong: 0, shortSide: 18 })).toBe(true);
  });

  it('reports a state with only a few strong pixels (anti-aliasing, not a mark)', () => {
    expect(detectStateChangeContrast({ changed: 120, strong: 3, shortSide: 18 })).toBe(true);
  });

  it('passes a dark check mark or a dark fill', () => {
    expect(detectStateChangeContrast({ changed: 60, strong: 40, shortSide: 18 })).toBe(false);
    expect(detectStateChangeContrast({ changed: 196, strong: 196, shortSide: 18 })).toBe(false);
  });

  it('does not measure a state that draws nothing the engine can see', () => {
    expect(detectStateChangeContrast({ changed: 0, strong: 0, shortSide: 18 })).toBe(false);
    expect(
      detectStateChangeContrast({ changed: MIN_STATE_CHANGE_PIXELS - 1, strong: 0, shortSide: 18 }),
    ).toBe(false);
  });

  it('asks for at least 4 strong pixels, more on bigger boxes', () => {
    expect(minStrongPixels(4)).toBe(4);
    expect(minStrongPixels(18)).toBe(9);
    expect(minStrongPixels(40)).toBe(20);
  });
});
