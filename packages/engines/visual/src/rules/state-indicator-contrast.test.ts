import {
  detectStateIndicatorContrast,
  MIN_SOLID_SHARE,
  STRONG_NOISE,
  type StateIndicatorContrastInput,
  stateIndicatorContrastRule,
  stateIndicatorTier,
} from './state-indicator-contrast.js';

/** A pale underline under a 40px tall tab: 300 changed pixels, none at 3:1, verified on a peer. */
const faint: StateIndicatorContrastInput = {
  changed: 300,
  strong: 0,
  shortSide: 40,
  adjacentRatio: 1.35,
  solidShare: 1,
  stable: true,
  verified: true,
  imagery: false,
  fill: false,
};

describe('visual/state-indicator-contrast', () => {
  it('has rule metadata', () => {
    expect(stateIndicatorContrastRule.id).toBe('visual/state-indicator-contrast');
    expect(stateIndicatorContrastRule.wcag).toEqual(['1.4.11']);
    expect(stateIndicatorContrastRule.tier).toBe('violation');
  });

  it('is a violation when a flat change has no pixel at 3:1 and the off look was verified', () => {
    expect(stateIndicatorTier(faint)).toBe('violation');
    expect(stateIndicatorTier({ ...faint, strong: STRONG_NOISE })).toBe('violation');
    expect(detectStateIndicatorContrast(faint)).toBe(true);
  });

  it('is likely when the off look could not be checked against a real widget', () => {
    expect(stateIndicatorTier({ ...faint, verified: false })).toBe('likely');
  });

  it('is likely when a few pixels (more than anti-aliasing) reach 3:1', () => {
    expect(stateIndicatorTier({ ...faint, strong: STRONG_NOISE + 1 })).toBe('likely');
    // 40px short side: 20 strong pixels are enough to show the state.
    expect(stateIndicatorTier({ ...faint, strong: 19 })).toBe('likely');
  });

  it('asks a person when the change is a gradient, an image or many colors', () => {
    expect(stateIndicatorTier({ ...faint, imagery: true })).toBe('needs-review');
    expect(stateIndicatorTier({ ...faint, solidShare: MIN_SOLID_SHARE - 0.01 })).toBe(
      'needs-review',
    );
  });

  it('asks a person when only the background color of the whole widget changes', () => {
    // A pressed button that turns from #f3f4f6 to pale blue: Understanding 1.4.11 leans to 1.4.1.
    expect(stateIndicatorTier({ ...faint, fill: true })).toBe('needs-review');
  });

  it('does not report when enough of the change reaches 3:1 (a dark bar, bold text, an icon)', () => {
    expect(stateIndicatorTier({ ...faint, strong: 20 })).toBeUndefined();
    expect(stateIndicatorTier({ ...faint, strong: 280 })).toBeUndefined();
  });

  it('does not report a change of hue between colors that stand out from what is next to them', () => {
    // A switch track that turns from dark gray to dark blue on a white page: 1.4.1, not 1.4.11.
    expect(stateIndicatorTier({ ...faint, adjacentRatio: 5.2 })).toBeUndefined();
    expect(stateIndicatorTier({ ...faint, adjacentRatio: 3 })).toBeUndefined();
  });

  it('does not report when too little changed or the shots were not stable', () => {
    expect(stateIndicatorTier({ ...faint, changed: 5 })).toBeUndefined();
    expect(stateIndicatorTier({ ...faint, changed: 0, adjacentRatio: 1 })).toBeUndefined();
    expect(stateIndicatorTier({ ...faint, stable: false })).toBeUndefined();
    expect(detectStateIndicatorContrast({ ...faint, stable: false })).toBe(false);
  });
});
