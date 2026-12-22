import type { RingContrast } from '../lib/pixels.js';
import {
  detectFocusIndicatorContrast,
  focusIndicatorContrastRule,
  hex,
  ringSides,
  type FocusIndicatorContrastInput,
} from './focus-indicator-contrast.js';

const WHITE = [255, 255, 255] as const;
const GRAY = [0xcc, 0xcc, 0xcc] as const;

const faint: RingContrast = {
  changed: 200,
  contrasting: 0,
  ring: GRAY,
  inside: WHITE,
  outside: WHITE,
  insideRatio: 1.6,
  outsideRatio: 1.6,
};

const input = (over: Partial<FocusIndicatorContrastInput> = {}): FocusIndicatorContrastInput => ({
  ring: faint,
  shortSide: 40,
  outlineAuto: false,
  inFrame: false,
  onlyShift: false,
  ...over,
});

describe('keyboard/focus-indicator-contrast', () => {
  it('has rule metadata', () => {
    expect(focusIndicatorContrastRule.id).toBe('keyboard/focus-indicator-contrast');
    expect(focusIndicatorContrastRule.wcag).toEqual(['1.4.11']);
    expect(focusIndicatorContrastRule.tier).toBe('likely');
  });

  it('detects a ring under 3:1 against both adjacent colors', () => {
    expect(detectFocusIndicatorContrast(input())).toBe(true);
  });

  it('detects a ring with too few contrasting pixels (under half the short side)', () => {
    expect(detectFocusIndicatorContrast(input({ ring: { ...faint, contrasting: 19 } }))).toBe(true);
  });

  it('does not flag a ring with enough pixels at 3:1 against either side', () => {
    expect(detectFocusIndicatorContrast(input({ ring: { ...faint, contrasting: 20 } }))).toBe(
      false,
    );
  });

  it("leaves the browser's own ring alone (1.4.11 exempts the default focus style)", () => {
    expect(detectFocusIndicatorContrast(input({ outlineAuto: true }))).toBe(false);
  });

  it('leaves iframes and content that only moved to keyboard/focus-not-visible', () => {
    expect(detectFocusIndicatorContrast(input({ inFrame: true }))).toBe(false);
    expect(detectFocusIndicatorContrast(input({ onlyShift: true }))).toBe(false);
  });

  it('does not judge a change too small to be an indicator', () => {
    // Needs at least half the short side (20 px here), minimum 6.
    expect(detectFocusIndicatorContrast(input({ ring: { ...faint, changed: 19 } }))).toBe(false);
    expect(
      detectFocusIndicatorContrast(input({ shortSide: 4, ring: { ...faint, changed: 5 } })),
    ).toBe(false);
    expect(
      detectFocusIndicatorContrast(input({ shortSide: 4, ring: { ...faint, changed: 6 } })),
    ).toBe(true);
  });

  it('does not judge when neither adjacent color could be read', () => {
    const ring = { ...faint, inside: null, outside: null, insideRatio: null, outsideRatio: null };
    expect(detectFocusIndicatorContrast(input({ ring }))).toBe(false);
  });

  it('names the measured sides', () => {
    expect(hex([0x1a, 0x5f, 0xb4])).toBe('#1a5fb4');
    expect(ringSides(faint)).toBe(
      '1.6:1 against the #ffffff background outside and 1.6:1 against the #ffffff fill inside',
    );
    expect(ringSides({ ...faint, inside: null, insideRatio: null })).toBe(
      '1.6:1 against the #ffffff background outside',
    );
  });
});
