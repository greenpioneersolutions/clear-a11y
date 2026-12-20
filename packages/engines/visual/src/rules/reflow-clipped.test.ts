import type { ClipMeasure } from '../lib/clipping.js';
import {
  detectReflowClipped,
  partitionReported,
  REFLOW_TRUNCATED_QUESTION,
  reflowClippedRule,
} from './reflow-clipped.js';

const m = (scrollHeight: number, over: Partial<ClipMeasure> = {}): ClipMeasure => ({
  id: 1,
  selector: '#note',
  clientWidth: 280,
  clientHeight: 48,
  scrollWidth: 280,
  scrollHeight,
  lineHeight: 24,
  boxHeight: 48,
  ...over,
});

describe('visual/reflow-clipped', () => {
  it('has rule metadata', () => {
    expect(reflowClippedRule.id).toBe('visual/reflow-clipped');
    expect(reflowClippedRule.wcag).toEqual(['1.4.10']);
    expect(reflowClippedRule.tier).toBe('violation');
  });

  it('reports text cut off mid-line at 320 px as a violation', () => {
    expect(detectReflowClipped([m(48)], [m(96)])).toEqual([
      expect.objectContaining({ tier: 'violation', truncated: false, extra: { x: 0, y: 48 } }),
    ]);
  });

  it('counts a box that only starts clipping at 320 px (a narrow-screen media query)', () => {
    const after = [m(120, { id: 7, selector: '#delivery' })];
    expect(detectReflowClipped([], after)).toEqual([]);
    expect(detectReflowClipped([], after, { renderedBefore: new Set([7]) })).toEqual([
      expect.objectContaining({ tier: 'violation', startedClipping: true }),
    ]);
  });

  it('asks instead of failing when the text is truncated at a clean edge (ACT 59br37)', () => {
    const ellipsis = (scrollWidth: number) =>
      m(48, { scrollWidth, nowrap: true, ellipsis: true, clientHeight: 24, boxHeight: 24 });
    expect(detectReflowClipped([ellipsis(280)], [ellipsis(500)])[0]).toMatchObject({
      tier: 'needs-review',
      truncated: true,
    });
    const oneLine = (scrollHeight: number) => m(scrollHeight, { clientHeight: 24, boxHeight: 24 });
    expect(detectReflowClipped([oneLine(24)], [oneLine(72)])[0]?.tier).toBe('needs-review');
    expect(REFLOW_TRUNCATED_QUESTION).toMatch(/another way/);
  });

  it('does not flag a box that grows with its text', () => {
    expect(detectReflowClipped([m(48)], [m(48, { clientHeight: 96, boxHeight: 96 })])).toEqual([]);
    // Sub-pixel noise stays under the 2px threshold.
    expect(detectReflowClipped([m(48)], [m(50)])).toEqual([]);
  });

  it('leaves boxes already reported as clipped at 200% zoom to that finding', () => {
    const clips = detectReflowClipped(
      [m(48), m(48, { id: 2, selector: '#other' })],
      [m(96), m(96, { id: 2, selector: '#other' })],
    );
    const { report, alreadyReported } = partitionReported(clips, new Set(['#note']));
    expect(report.map((c) => c.after.selector)).toEqual(['#other']);
    expect(alreadyReported.map((c) => c.after.selector)).toEqual(['#note']);
  });
});
