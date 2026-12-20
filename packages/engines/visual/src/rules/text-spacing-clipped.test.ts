import type { ClipMeasure } from '../lib/clipping.js';
import type { TextBox } from '../lib/geometry.js';
import {
  detectTextSpacingClipped,
  TEXT_SPACING_TRUNCATED_QUESTION,
  textSpacingClippedRule,
} from './text-spacing-clipped.js';

const clip = (scrollHeight: number): ClipMeasure => ({
  id: 1,
  selector: '#card-text',
  clientWidth: 260,
  clientHeight: 72,
  scrollWidth: 260,
  scrollHeight,
});
const text = (id: number, y: number, height: number): TextBox => ({
  id,
  selector: `#t${id}`,
  kind: 'text',
  rects: [{ x: 0, y, width: 200, height }],
  ancestors: [],
});

describe('visual/text-spacing-clipped', () => {
  it('has rule metadata', () => {
    expect(textSpacingClippedRule.id).toBe('visual/text-spacing-clipped');
    expect(textSpacingClippedRule.wcag).toEqual(['1.4.12']);
  });

  it('detects new clipping and new overlap', () => {
    const r = detectTextSpacingClipped(
      { clips: [clip(72)], boxes: [text(1, 0, 20), text(2, 24, 20)] },
      { clips: [clip(96)], boxes: [text(1, 0, 30), text(2, 24, 20)] },
    );
    expect(r.clipped.map((c) => c.after.selector)).toEqual(['#card-text']);
    expect(r.overlaps).toHaveLength(1);
  });

  it('does not flag a layout that adapts to the spacing', () => {
    const r = detectTextSpacingClipped(
      { clips: [clip(72)], boxes: [text(1, 0, 20), text(2, 24, 20)] },
      { clips: [clip(72)], boxes: [text(1, 0, 22), text(2, 26, 20)] },
    );
    expect(r).toEqual({ clipped: [], overlaps: [] });
  });

  it('reports text cut off mid-line as a violation', () => {
    const r = detectTextSpacingClipped(
      { clips: [{ ...clip(72), lineHeight: 24, boxHeight: 72 }], boxes: [] },
      { clips: [{ ...clip(120), lineHeight: 24, boxHeight: 72 }], boxes: [] },
    );
    expect(r.clipped[0]).toMatchObject({ tier: 'violation', truncated: false });
  });

  it('asks instead of failing when an ellipsis hides more of one line (as for 1.4.4)', () => {
    const label = (scrollWidth: number): ClipMeasure => ({
      ...clip(72),
      clientHeight: 24,
      scrollHeight: 24,
      scrollWidth,
      nowrap: true,
      ellipsis: true,
    });
    const r = detectTextSpacingClipped(
      { clips: [label(300)], boxes: [] },
      { clips: [label(380)], boxes: [] },
    );
    expect(r.clipped[0]).toMatchObject({ tier: 'needs-review', truncated: true });
    expect(TEXT_SPACING_TRUNCATED_QUESTION).toMatch(/another way/);
  });

  it('asks about a one-line box that still shows its whole first line', () => {
    const oneLine = (scrollHeight: number): ClipMeasure => ({
      ...clip(scrollHeight),
      clientHeight: 24,
      lineHeight: 24,
      boxHeight: 24,
    });
    const r = detectTextSpacingClipped(
      { clips: [oneLine(24)], boxes: [] },
      { clips: [oneLine(48)], boxes: [] },
    );
    expect(r.clipped[0]).toMatchObject({ tier: 'needs-review', truncated: true });
  });

  it('keeps a violation when the spaced line is taller than its one-line box', () => {
    // #shipping-note: height 1.2em (19.2px), line height 1.1 grows to 1.5 (24px): the glyphs of
    // the only line are cut, which is not a clean edge.
    const note = (scrollHeight: number, lineHeight: number): ClipMeasure => ({
      ...clip(scrollHeight),
      clientHeight: 19,
      lineHeight,
      boxHeight: 19.2,
    });
    const r = detectTextSpacingClipped(
      { clips: [note(19, 17.6)], boxes: [] },
      { clips: [note(24, 24)], boxes: [] },
    );
    expect(r.clipped[0]).toMatchObject({ tier: 'violation', truncated: false });
  });

  it('counts a box that only starts clipping once the spacing is applied', () => {
    const after = { clips: [clip(120)], boxes: [] };
    expect(detectTextSpacingClipped({ clips: [], boxes: [] }, after).clipped).toEqual([]);
    const r = detectTextSpacingClipped({ clips: [], boxes: [] }, after, {
      renderedBefore: new Set([1]),
    });
    expect(r.clipped[0]).toMatchObject({ tier: 'violation', startedClipping: true });
  });
});
