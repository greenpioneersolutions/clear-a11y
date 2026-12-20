import type { ClipMeasure } from '../lib/clipping.js';
import {
  detectTextResizeClipped,
  TEXT_RESIZE_TRUNCATED_QUESTION,
  textResizeClippedRule,
} from './text-resize-clipped.js';

const m = (scrollHeight: number): ClipMeasure => ({
  id: 1,
  selector: '#buy',
  clientWidth: 120,
  clientHeight: 32,
  scrollWidth: 120,
  scrollHeight,
});

describe('visual/text-resize-clipped', () => {
  it('has rule metadata', () => {
    expect(textResizeClippedRule.id).toBe('visual/text-resize-clipped');
    expect(textResizeClippedRule.wcag).toEqual(['1.4.4']);
  });

  it('detects text clipped after resize: violation for zoom, likely for text-only', () => {
    expect(detectTextResizeClipped([m(32)], [m(64)], 'zoom')[0]?.tier).toBe('violation');
    expect(detectTextResizeClipped([m(32)], [m(64)], 'text-only')[0]?.tier).toBe('likely');
  });

  it('asks instead of failing when the text is truncated at a clean edge (ACT 59br37)', () => {
    const ellipsis = (scrollWidth: number): ClipMeasure => ({
      ...m(32),
      scrollWidth,
      nowrap: true,
      ellipsis: true,
    });
    for (const mode of ['zoom', 'text-only'] as const) {
      const [c] = detectTextResizeClipped([ellipsis(120)], [ellipsis(400)], mode);
      expect(c).toMatchObject({ tier: 'needs-review', truncated: true });
    }
    const oneLine = (scrollHeight: number): ClipMeasure => ({
      ...m(scrollHeight),
      lineHeight: 32,
      boxHeight: 32,
    });
    expect(detectTextResizeClipped([oneLine(32)], [oneLine(96)], 'zoom')[0]?.tier).toBe(
      'needs-review',
    );
    expect(TEXT_RESIZE_TRUNCATED_QUESTION).toMatch(/another way/);
  });

  it('keeps text cut off mid-line a violation', () => {
    const card = (scrollHeight: number): ClipMeasure => ({
      ...m(scrollHeight),
      lineHeight: 16,
      boxHeight: 32,
    });
    expect(detectTextResizeClipped([card(32)], [card(64)], 'zoom')[0]).toMatchObject({
      tier: 'violation',
      truncated: false,
    });
  });

  it('counts a box that only clips in the zoomed layout (ACT 59br37 Failed Example 3)', () => {
    const card = { ...m(64), lineHeight: 16, boxHeight: 32 };
    expect(detectTextResizeClipped([], [card], 'zoom')).toEqual([]);
    expect(
      detectTextResizeClipped([], [card], 'zoom', { renderedBefore: new Set([1]) })[0],
    ).toMatchObject({ tier: 'violation', truncated: false, startedClipping: true });
  });

  it('does not flag a box that still fits', () => {
    expect(detectTextResizeClipped([m(32)], [m(32)], 'zoom')).toEqual([]);
  });
});
