import {
  hoverZoomLayouts,
  isCutOff,
  MIN_HIDDEN_PX,
  offScreenPart,
  onScreenPart,
  pickZoomedCut,
  triggersForLayout,
  type ZoomedCut,
} from './hover-zoom.js';

const reflow = { width: 320, height: 256 };

describe('hoverZoomLayouts', () => {
  it('opens the content at 200% zoom of the scan window, at 320 × 256, then at 512 × 320', () => {
    expect(hoverZoomLayouts({ width: 1280, height: 800 }, reflow)).toEqual([
      { kind: 'zoom', width: 640, height: 400, window: { width: 1280, height: 800 } },
      { kind: 'reflow', width: 320, height: 256 },
      {
        kind: 'zoom',
        width: 512,
        height: 320,
        window: { width: 1024, height: 640 },
        extra: true,
      },
    ]);
  });

  it('reuses the 512 × 320 layout text resize checks, and marks only it extra', () => {
    const layouts = hoverZoomLayouts({ width: 1440, height: 900 }, reflow);
    expect(layouts.map((l) => `${l.width}x${l.height}`)).toEqual(['720x450', '320x256', '512x320']);
    expect(layouts.map((l) => !!l.extra)).toEqual([false, false, true]);
  });

  it('has no 512 × 320 layout when the first zoom layout is no wider than it', () => {
    // 1024 × 640: 200% zoom gives 512 × 320 already.
    expect(hoverZoomLayouts({ width: 1024, height: 640 }, reflow)).toEqual([
      { kind: 'zoom', width: 512, height: 320, window: { width: 1024, height: 640 } },
      { kind: 'reflow', width: 320, height: 256 },
    ]);
  });

  it('keeps only the reflow viewport below the 1024 px zoom baseline', () => {
    expect(hoverZoomLayouts({ width: 800, height: 600 }, reflow)).toEqual([
      { kind: 'reflow', width: 320, height: 256 },
    ]);
  });

  it('has nothing to add for a viewport 320 px wide or narrower', () => {
    expect(hoverZoomLayouts({ width: 320, height: 640 }, reflow)).toEqual([]);
  });
});

describe('triggersForLayout', () => {
  const zoom = { kind: 'zoom' as const, width: 640, height: 400 };
  const small = { kind: 'zoom' as const, width: 512, height: 320, extra: true };
  const cut = new Set(['b']);

  it('opens every trigger in the main layouts', () => {
    expect(triggersForLayout(zoom, ['a', 'b', 'c'], (t) => cut.has(t))).toEqual(['a', 'b', 'c']);
  });

  it('opens only content that fit so far in the extra 512 × 320 layout', () => {
    expect(triggersForLayout(small, ['a', 'b', 'c'], (t) => cut.has(t))).toEqual(['a', 'c']);
    expect(triggersForLayout(small, ['b'], (t) => cut.has(t))).toEqual([]);
  });
});

describe('offScreenPart', () => {
  const vp = { width: 320, height: 256 };

  it('measures the part past the right edge, and content wider than the viewport', () => {
    expect(offScreenPart({ x: 16, y: 40, width: 360, height: 40 }, vp, 'x')).toEqual({
      before: 0,
      after: 56,
      hidden: 56,
      size: 360,
      span: 320,
      larger: true,
    });
  });

  it('measures the part before the left edge', () => {
    const p = offScreenPart({ x: -24.04, y: 40, width: 200, height: 40 }, vp, 'x');
    expect(p).toMatchObject({ before: 24, after: 0, hidden: 24, larger: false });
  });

  it('adds both sides, never more than the content itself', () => {
    expect(offScreenPart({ x: -50, y: 0, width: 500, height: 10 }, vp, 'x').hidden).toBe(180);
    expect(offScreenPart({ x: 400, y: 0, width: 100, height: 10 }, vp, 'x').hidden).toBe(100);
  });

  it('ignores the block axis: content below the fold is reached by scrolling down', () => {
    expect(offScreenPart({ x: 16, y: 200, width: 200, height: 400 }, vp, 'x').hidden).toBe(0);
  });

  it('measures the vertical axis in vertical writing', () => {
    const p = offScreenPart({ x: 16, y: 200, width: 40, height: 100 }, vp, 'y');
    expect(p).toMatchObject({ after: 44, span: 256, larger: false });
  });

  it('does not count a box that fits exactly, or a pixel of rounding, as larger', () => {
    expect(offScreenPart({ x: 0, y: 0, width: 320.6, height: 10 }, vp, 'x').larger).toBe(false);
  });
});

describe('isCutOff', () => {
  const vp = { width: 320, height: 256 };

  it(`needs at least ${MIN_HIDDEN_PX}px off screen`, () => {
    expect(isCutOff(offScreenPart({ x: 16, y: 0, width: 312, height: 20 }, vp, 'x'))).toBe(true);
    expect(isCutOff(offScreenPart({ x: 16, y: 0, width: 310, height: 20 }, vp, 'x'))).toBe(false);
    expect(isCutOff(offScreenPart({ x: -3, y: 0, width: 100, height: 20 }, vp, 'x'))).toBe(false);
  });
});

describe('onScreenPart', () => {
  const vp = { width: 320, height: 256 };

  it('cuts a box that runs past the right edge to the viewport', () => {
    expect(onScreenPart({ x: 200, y: 100, width: 360, height: 60 }, vp)).toEqual({
      x: 200,
      y: 100,
      width: 120,
      height: 60,
    });
  });

  it('cuts a box that starts before the left and top edges', () => {
    expect(onScreenPart({ x: -40, y: -10, width: 100, height: 40 }, vp)).toEqual({
      x: 0,
      y: 0,
      width: 60,
      height: 30,
    });
  });

  it('is undefined when less than 4px is on screen', () => {
    expect(onScreenPart({ x: 318, y: 10, width: 200, height: 40 }, vp)).toBeUndefined();
    expect(onScreenPart({ x: 400, y: 10, width: 200, height: 40 }, vp)).toBeUndefined();
  });
});

describe('pickZoomedCut', () => {
  const cut = (kind: ZoomedCut['kind'], hidden: number, tier: number) => ({
    kind,
    tier,
    part: { before: 0, after: hidden, hidden, size: 300, span: 320, larger: false },
  });

  it('takes the most severe tier first', () => {
    const picked = pickZoomedCut([cut('zoom', 200, 1), cut('reflow', 40, 0)], (c) => c.tier);
    expect(picked?.kind).toBe('reflow');
  });

  it('then the most content off screen, then the first layout', () => {
    expect(pickZoomedCut([cut('zoom', 40, 1), cut('reflow', 120, 1)], (c) => c.tier)?.kind).toBe(
      'reflow',
    );
    expect(pickZoomedCut([cut('zoom', 40, 1), cut('reflow', 40, 1)], (c) => c.tier)?.kind).toBe(
      'zoom',
    );
  });

  it('is undefined for no measurements', () => {
    expect(pickZoomedCut([], () => 0)).toBeUndefined();
  });
});
