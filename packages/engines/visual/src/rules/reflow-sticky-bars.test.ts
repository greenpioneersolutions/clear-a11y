import {
  detectStickyBars,
  REFLOW_STICKY_BARS_ACROSS_QUESTION,
  REFLOW_STICKY_BARS_QUESTION,
  reflowStickyBarsRule,
  stickyBars,
  stickyBarsAcross,
  type PinnedBar,
} from './reflow-sticky-bars.js';

const VIEWPORT = { width: 320, height: 256 };
const bar = (top: number, bottom: number, over: Partial<PinnedBar> = {}): PinnedBar => ({
  selector: `#bar-${top}`,
  position: 'fixed',
  top,
  bottom,
  width: 320,
  ...over,
});

describe('visual/reflow-sticky-bars', () => {
  it('has rule metadata', () => {
    expect(reflowStickyBarsRule.id).toBe('visual/reflow-sticky-bars');
    expect(reflowStickyBarsRule.wcag).toEqual(['1.4.10']);
    expect(reflowStickyBarsRule.tier).toBe('needs-review');
    expect(REFLOW_STICKY_BARS_QUESTION).toMatch(/\?$/);
  });

  it('asks when a header and a footer together cover more than half the height', () => {
    const r = stickyBars([bar(0, 80), bar(190, 256, { position: 'sticky' })], VIEWPORT);
    expect(r.covered).toBe(146);
    expect(detectStickyBars(r)).toBe(true);
  });

  it('keeps a docs-style header and "On this page" bar (104px, 41%) quiet', () => {
    // Starlight at 320 px: a 56px fixed header and a 48px table-of-contents bar under it.
    const r = stickyBars([bar(0, 56), bar(55, 103)], VIEWPORT);
    expect(r.covered).toBe(103);
    expect(detectStickyBars(r)).toBe(false);
  });

  it('counts overlapping bars once and clips them to the viewport', () => {
    const r = stickyBars([bar(-20, 100), bar(50, 150)], VIEWPORT);
    expect(r.covered).toBe(150);
  });

  it('ignores narrow floating buttons, full-screen layers and bars in the middle', () => {
    const r = stickyBars(
      [
        bar(200, 248, { width: 56 }), // "back to top" button
        bar(0, 256), // a dialog backdrop or full-height drawer
        bar(80, 200), // a panel floating mid-screen
        bar(300, 360), // below the viewport
      ],
      VIEWPORT,
    );
    expect(r.bars).toEqual([]);
    expect(r.share).toBe(0);
  });

  it('stays quiet at exactly half', () => {
    expect(detectStickyBars(stickyBars([bar(0, 128)], VIEWPORT))).toBe(false);
  });

  describe('pages of vertical text (stickyBarsAcross)', () => {
    const side = (left: number, right: number, height = 256): PinnedBar => ({
      selector: `#side-${left}`,
      position: 'fixed',
      top: 0,
      bottom: height,
      width: right - left,
      left,
      right,
      height,
    });

    it('asks about a bar pinned to the right that covers more than half the width', () => {
      const r = stickyBarsAcross([side(140, 320)], VIEWPORT);
      expect(r.bars.map((b) => b.selector)).toEqual(['#side-140']);
      expect(r.covered).toBe(180);
      expect(detectStickyBars(r)).toBe(true);
      // The bar is returned as measured, with its left and right edges.
      expect(r.bars[0]?.left).toBe(140);
    });

    it('stays quiet for a narrow side bar or a short floating panel', () => {
      expect(detectStickyBars(stickyBarsAcross([side(260, 320)], VIEWPORT))).toBe(false);
      expect(detectStickyBars(stickyBarsAcross([side(0, 200, 80)], VIEWPORT))).toBe(false);
    });

    it('leaves out bars measured without their sides', () => {
      const old: PinnedBar = {
        selector: '#old',
        position: 'fixed',
        top: 0,
        bottom: 256,
        width: 200,
      };
      expect(stickyBarsAcross([old], VIEWPORT).bars).toEqual([]);
    });

    it('puts the question last', () => {
      expect(REFLOW_STICKY_BARS_ACROSS_QUESTION.trim().endsWith('?')).toBe(true);
    });
  });
});
