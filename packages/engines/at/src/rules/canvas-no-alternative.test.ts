import {
  canvasNoAlternativeRule,
  canvasUnlabelled,
  detectCanvasNoAlternative,
  type CanvasInput,
} from './canvas-no-alternative.js';

const canvas = (more: Partial<CanvasInput>): CanvasInput => ({
  name: '',
  fallbackText: '',
  hasFallbackElements: false,
  hidden: false,
  drawnText: [],
  nearbyText: '',
  width: 200,
  height: 60,
  ...more,
});

describe('at/canvas-no-alternative', () => {
  it('has rule metadata', () => {
    expect(canvasNoAlternativeRule.id).toBe('at/canvas-no-alternative');
    expect(canvasNoAlternativeRule.wcag).toEqual(['1.1.1']);
    expect(canvasNoAlternativeRule.tier).toBe('needs-review');
  });

  it('detects words drawn on a canvas with no alternative (ACT e88epe)', () => {
    expect(detectCanvasNoAlternative(canvas({ drawnText: ['ACT Rules!'] }))).toEqual([
      'ACT Rules!',
    ]);
    // Repeated frames of an animated chart count once; ticks with no letters still count.
    expect(
      detectCanvasNoAlternative(canvas({ drawnText: ['Q1', 'Q1', '  50 ', 'Orders by quarter'] })),
    ).toEqual(['Q1', '50', 'Orders by quarter']);
    // Some words are not in the text next to it.
    expect(
      detectCanvasNoAlternative(
        canvas({ drawnText: ['Orders by quarter', 'Q4 record'], nearbyText: 'Orders by quarter' }),
      ),
    ).not.toBeNull();
  });

  it('does not flag the correct pattern', () => {
    expect(detectCanvasNoAlternative(canvas({ drawnText: [] }))).toBeNull();
    expect(detectCanvasNoAlternative(canvas({ drawnText: ['', ' '] }))).toBeNull();
    for (const more of [
      { name: 'Orders by quarter, 2025' },
      { fallbackText: 'Orders rose from 50 to 120.' },
      { hasFallbackElements: true },
      { hidden: true },
      { width: 16 },
    ]) {
      expect(detectCanvasNoAlternative(canvas({ drawnText: ['Q1 50'], ...more }))).toBeNull();
    }
    // Every word drawn is also in the text next to it.
    expect(
      detectCanvasNoAlternative(
        canvas({
          drawnText: ['Orders by quarter', 'Q1', 'Q2'],
          nearbyText: 'Figure 2. Orders by quarter: Q1 50, Q2 80.',
        }),
      ),
    ).toBeNull();
    expect(canvasUnlabelled(canvas({ name: 'Chart' }))).toBe(false);
    expect(canvasUnlabelled(canvas({}))).toBe(true);
  });
});
