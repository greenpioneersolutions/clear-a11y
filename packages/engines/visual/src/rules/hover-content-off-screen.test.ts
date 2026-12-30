import {
  classifyOffScreen,
  detectHoverContentOffScreen,
  hoverContentOffScreenRule,
} from './hover-content-off-screen.js';

const phone = { width: 320, height: 256 };

describe('visual/hover-content-off-screen', () => {
  it('has rule metadata', () => {
    expect(hoverContentOffScreenRule.id).toBe('visual/hover-content-off-screen');
    expect(hoverContentOffScreenRule.wcag).toEqual(['1.4.13']);
    expect(hoverContentOffScreenRule.tier).toBe('likely');
  });

  it('detects a 360px tooltip that runs past the right edge at 320 px', () => {
    expect(
      detectHoverContentOffScreen({
        ink: { x: 180, y: 90, width: 360, height: 48 },
        viewport: phone,
        axis: 'x',
      }),
    ).toBe(true);
  });

  it('detects a tooltip that opens past the left edge', () => {
    expect(
      detectHoverContentOffScreen({
        ink: { x: -60, y: 90, width: 200, height: 48 },
        viewport: phone,
        axis: 'x',
      }),
    ).toBe(true);
  });

  it('does not flag the correct pattern: a tooltip that wraps inside the screen', () => {
    expect(
      detectHoverContentOffScreen({
        ink: { x: 16, y: 90, width: 288, height: 96 },
        viewport: phone,
        axis: 'x',
      }),
    ).toBe(false);
  });

  it('does not flag content below the fold in horizontal writing (the page scrolls down)', () => {
    expect(
      detectHoverContentOffScreen({
        ink: { x: 16, y: 200, width: 280, height: 300 },
        viewport: phone,
        axis: 'x',
      }),
    ).toBe(false);
  });

  it('measures the block axis in vertical writing', () => {
    expect(
      detectHoverContentOffScreen({
        ink: { x: 16, y: 200, width: 40, height: 300 },
        viewport: phone,
        axis: 'y',
      }),
    ).toBe(true);
  });

  describe('classifyOffScreen', () => {
    it('is likely when part of the content is off screen', () => {
      expect(classifyOffScreen({ cutOff: true })).toBe('likely');
      expect(classifyOffScreen({ cutOff: true, hoverable: 'likely' })).toBe('likely');
    });

    it('is a violation only when the pointer-path proof shows the content closes (F95)', () => {
      expect(classifyOffScreen({ cutOff: true, hoverable: 'violation' })).toBe('violation');
    });

    it('reports nothing when the content fits, whatever the hoverable check found', () => {
      expect(classifyOffScreen({ cutOff: false })).toBeUndefined();
      expect(classifyOffScreen({ cutOff: false, hoverable: 'violation' })).toBeUndefined();
    });
  });
});
