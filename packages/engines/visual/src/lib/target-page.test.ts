import {
  delegatedKinds,
  frameTargetBox,
  hasActionAttribute,
  TARGET_PAGE_SCRIPT,
  type TargetPage,
} from './target-page.js';

describe('frameTargetBox (#562)', () => {
  const scroll = { x: 0, y: 0 };

  it('moves a box of the top document by the scroll only', () => {
    expect(
      frameTargetBox({ x: 10, y: 20, width: 16, height: 16 }, { x: 0, y: 0 }, { x: 5, y: 300 }),
    ).toEqual({ x: 15, y: 320, width: 16, height: 16 });
  });

  it("adds the frame's offset (border and padding included) and the top page's scroll", () => {
    // A frame at (100, 50) in the top viewport with a 2px border and 8px padding: its content
    // box starts at (110, 60), and the top page is scrolled 200px down.
    const frame = { x: 110, y: 60, bounds: { x: 110, y: 60, width: 300, height: 120 } };
    expect(frameTargetBox({ x: 4, y: 6, width: 16, height: 16 }, frame, { x: 0, y: 200 })).toEqual({
      x: 114,
      y: 266,
      width: 16,
      height: 16,
    });
  });

  it("keeps the frame's own scroll, which its viewport boxes already count", () => {
    // Scrolled 40px inside the frame: a target at y = 30 in the frame's document has a viewport
    // box at y = -10 (out of view), while one at y = 60 is shown at y = 20.
    const frame = { x: 0, y: 100, bounds: { x: 0, y: 100, width: 200, height: 100 } };
    expect(frameTargetBox({ x: 0, y: -10, width: 16, height: 16 }, frame, scroll)).toBeUndefined();
    expect(frameTargetBox({ x: 0, y: 20, width: 16, height: 16 }, frame, scroll)).toEqual({
      x: 0,
      y: 120,
      width: 16,
      height: 16,
    });
  });

  it('places a target of a nested frame by the combined offset and the cut bounds', () => {
    // An outer frame at (20, 20), an inner one at (30, 40) inside it: composed.frame() adds the
    // offsets and cuts the inner bounds by the outer ones.
    const nested = { x: 50, y: 60, bounds: { x: 50, y: 60, width: 100, height: 40 } };
    expect(frameTargetBox({ x: 10, y: 10, width: 16, height: 16 }, nested, scroll)).toEqual({
      x: 60,
      y: 70,
      width: 16,
      height: 16,
    });
    // Below the part of the inner frame the outer one shows.
    expect(frameTargetBox({ x: 10, y: 30, width: 16, height: 16 }, nested, scroll)).toBeUndefined();
  });

  it('leaves out a target the frame cuts on any side, within half a pixel', () => {
    const frame = { x: 0, y: 0, bounds: { x: 0, y: 0, width: 100, height: 100 } };
    const at = (x: number, y: number) =>
      frameTargetBox({ x, y, width: 20, height: 20 }, frame, scroll);
    expect(at(-2, 10)).toBeUndefined();
    expect(at(10, -2)).toBeUndefined();
    expect(at(85, 10)).toBeUndefined();
    expect(at(10, 85)).toBeUndefined();
    expect(at(-0.4, 80.4)).toEqual({ x: -0.4, y: 80.4, width: 20, height: 20 });
  });

  it('leaves out every target of a frame that shows nothing', () => {
    const frame = { x: 0, y: 0, bounds: { x: 0, y: 0, width: 0, height: 100 } };
    expect(frameTargetBox({ x: 0, y: 0, width: 0, height: 0 }, frame, scroll)).toBeUndefined();
  });
});

describe('hasActionAttribute (#562)', () => {
  it('takes data attributes whose last word names an action', () => {
    for (const name of [
      'data-action',
      'data-cmd',
      'data-command',
      'data-click',
      'data-handler',
      'data-trigger',
      'data-op',
      'data-nav-action',
      'DATA-ACTION',
    ])
      expect(hasActionAttribute(['class', name])).toBe(true);
  });

  it('leaves out data attributes that only say what the child is, and other attributes', () => {
    expect(hasActionAttribute(['data-id', 'data-value', 'data-index', 'class', 'id'])).toBe(false);
    expect(hasActionAttribute(['action', 'aria-action', 'data-actions', 'data-'])).toBe(false);
  });

  it('reads a long adversarial attribute name quickly and says no', () => {
    const long = `data-${'-'.repeat(50_000)}x`;
    expect(hasActionAttribute([long, `data-${'a-'.repeat(20_000)}`])).toBe(false);
  });
});

describe('delegatedKinds (#562)', () => {
  it('takes every child with an action sign, with or without a pointer cursor', () => {
    expect(delegatedKinds(true, [kid(true, true), kid(true, false), kid(false, true)])).toEqual([
      'action',
      'action',
      undefined,
    ]);
  });

  it('takes pointer-only children when two or more show a cursor the parent lacks', () => {
    expect(delegatedKinds(false, [kid(false, true), kid(false, true), kid(false, false)])).toEqual([
      'cursor',
      'cursor',
      undefined,
    ]);
  });

  it('leaves a lone pointer child out, and all of them when the parent shows the pointer too', () => {
    expect(delegatedKinds(false, [kid(false, true), kid(false, false)])).toEqual([
      undefined,
      undefined,
    ]);
    expect(delegatedKinds(true, [kid(false, true), kid(false, true)])).toEqual([
      undefined,
      undefined,
    ]);
  });

  it('counts only pointer children without an action sign toward the two', () => {
    expect(delegatedKinds(false, [kid(true, true), kid(false, true)])).toEqual([
      'action',
      undefined,
    ]);
  });

  it('takes nothing from an empty list', () => {
    expect(delegatedKinds(false, [])).toEqual([]);
  });
});

describe('TARGET_PAGE_SCRIPT', () => {
  it('installs the same functions in a page window, once', () => {
    const win: { __ca11yTargetPage?: TargetPage } = {};
    // The script reads `window`; give it a plain object instead of a browser.
    const run = new Function('window', `return ${TARGET_PAGE_SCRIPT};`) as (w: object) => void;
    run(win);
    const first = win.__ca11yTargetPage;
    expect(first?.hasActionAttribute(['data-action'])).toBe(true);
    expect(first?.delegatedKinds(false, [kid(false, true), kid(false, true)])).toEqual([
      'cursor',
      'cursor',
    ]);
    expect(
      first?.frameTargetBox(
        { x: 1, y: 2, width: 3, height: 4 },
        { x: 10, y: 20, bounds: { x: 10, y: 20, width: 50, height: 50 } },
        { x: 0, y: 0 },
      ),
    ).toEqual({ x: 11, y: 22, width: 3, height: 4 });
    run(win);
    expect(win.__ca11yTargetPage).toBe(first);
  });
});

function kid(action: boolean, pointer: boolean) {
  return { action, pointer };
}
