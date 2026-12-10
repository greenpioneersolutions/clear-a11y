import type { Page } from '@clear-a11y/browser';
import { resetFocusToTop, type ActiveInfo } from './page-scripts.js';
import { escapesSet, walkFocus } from './walker.js';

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

describe('walkFocus inner presses at the edges', () => {
  it("ends 'wrapped' when the element with built-in controls is the last stop", async () => {
    const { page } = fakePage(['#a', '#video', '#video', null]);
    const walk = await walkFocus(page, { maxStops: 10 });
    expect(walk.end).toBe('wrapped');
    expect(walk.stops.map((s) => s.selector)).toEqual(['#a', '#video']);
  });

  it("ends 'cycle' when the inner presses lead back to an earlier stop", async () => {
    const { page } = fakePage(['#a', '#b', '#b', '#a']);
    const walk = await walkFocus(page, { maxStops: 10 });
    expect(walk.end).toBe('cycle');
  });
});

describe('escapesSet', () => {
  const members = new Set(['#close', '#video']);

  it("doesn't spend the budget on presses inside one element's built-in controls", async () => {
    const { page } = fakePage(['#video', '#video', '#video', '#close', '#outside']);
    expect(await escapesSet(page, members, 'Tab', 3)).toBe(true);
  });

  it('still reports a set that really traps focus', async () => {
    const { page, presses } = fakePage(['#a', '#b', '#a', '#b', '#a', '#b', '#a', '#b']);
    expect(await escapesSet(page, new Set(['#a', '#b']), 'Tab', 4)).toBe(false);
    expect(presses()).toBe(4);
  });

  it('gives up on one element that repeats forever, within budget plus the inner limit', async () => {
    const { page, presses } = fakePage(Array<string>(100).fill('#video'));
    expect(await escapesSet(page, members, 'Tab', 3)).toBe(false);
    expect(presses()).toBeLessThanOrEqual(3 + 20);
  });

  it('returns true at once when focus leaves the document', async () => {
    const { page, presses } = fakePage(['#video', null]);
    expect(await escapesSet(page, members, 'Tab', 5)).toBe(true);
    expect(presses()).toBe(2);
  });
});
