import type { Page } from '@clear-a11y/browser';
import { resetFocusToTop, type ActiveInfo } from './page-scripts.js';
import { walkFocus } from './walker.js';

const info = (selector: string): ActiveInfo => ({
  selector,
  name: selector,
  role: 'link',
  tag: 'a',
  rect: { x: 0, y: 0, width: 10, height: 10 },
  client: { x: 0, y: 0, width: 10, height: 10 },
  visible: true,
  tiny: false,
  fixed: false,
  region: '',
  rtl: false,
  frame: false,
  inOverlay: false,
  hits: [],
});

/** A page whose Tab order is `order`; `null` means focus left the document. */
function fakePage(order: readonly (string | null)[]) {
  let presses = 0;
  const page = {
    keyboard: {
      press: async () => {
        presses++;
      },
    },
    evaluate: async (fn: unknown) => {
      if (fn === resetFocusToTop) return true;
      const selector = order[presses - 1];
      return selector === undefined || selector === null ? null : info(selector);
    },
  };
  return { page: page as unknown as Page, presses: () => presses };
}

describe('walkFocus end', () => {
  it('walks on through an element that keeps focus for a few presses (built-in controls)', async () => {
    const { page } = fakePage(['#a', '#video', '#video', '#video', '#b', null]);
    const walk = await walkFocus(page, { maxStops: 10 });
    expect(walk.end).toBe('wrapped');
    expect(walk.stops.map((s) => s.selector)).toEqual(['#a', '#video', '#b']);
    expect(walk.sequence).toEqual(['#a', '#video', '#b', null]);
  });

  it("still ends 'cycle' when one element keeps focus past the inner-press limit", async () => {
    const { page, presses } = fakePage(['#a', ...Array<string>(40).fill('#trap')]);
    const walk = await walkFocus(page, { maxStops: 10 });
    expect(walk.end).toBe('cycle');
    expect(walk.stops.map((s) => s.selector)).toEqual(['#a', '#trap']);
    expect(presses()).toBe(23); // #a, #trap, the repeat, then 20 inner presses
  });

  it("ends 'max' only after using every press", async () => {
    const { page, presses } = fakePage(['#a', '#b', '#c', '#d', '#e']);
    const walk = await walkFocus(page, { maxStops: 3 });
    expect(walk.end).toBe('max');
    expect(presses()).toBe(3);
    expect(walk.stops.map((s) => s.selector)).toEqual(['#a', '#b', '#c']);
  });

  it("ends 'wrapped' when focus leaves the document before the limit", async () => {
    const { page } = fakePage(['#a', '#b', null]);
    const walk = await walkFocus(page, { maxStops: 10 });
    expect(walk.end).toBe('wrapped');
    expect(walk.stops).toHaveLength(2);
  });

  it("ends 'cycle' when a stop repeats before the limit", async () => {
    const { page } = fakePage(['#a', '#b', '#a']);
    const walk = await walkFocus(page, { maxStops: 10 });
    expect(walk.end).toBe('cycle');
  });

  it("ends 'wrapped' on an empty Tab order", async () => {
    const { page } = fakePage([null]);
    const walk = await walkFocus(page, { maxStops: 10 });
    expect(walk.end).toBe('wrapped');
    expect(walk.stops).toEqual([]);
  });
});
