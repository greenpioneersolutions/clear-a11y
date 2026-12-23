import type { Page } from '@clear-a11y/browser';
import {
  clearFocusLog,
  focusedSelector,
  installFocusLog,
  resetFocusToTop,
  startBefore,
  type ActiveInfo,
} from './page-scripts.js';
import {
  beforeResume,
  escapesSet,
  invisibleFocusStop,
  lateReturn,
  nextAfterLoop,
  walkFocus,
  walkSegments,
  type WalkResult,
} from './walker.js';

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

/**
 * A page whose Tab order is `order`; `null` means focus left the document, and `{ dropped }` an
 * element that received focus and lost it again at once (nothing has focus).
 */
function fakePage(
  order: readonly (
    string | null | { dropped: string } | { frame: string } | { back: [string | null, string] }
  )[],
  /** What has focus a moment after press n (1-based), as `focusedSelector` reads it. */
  focusLater: Record<number, string | null> = {},
  /** What has focus right before press n (1-based), as `clearFocusLog` reports it. */
  focusBefore: Record<number, string | null> = {},
  /** Whether `startBefore` can move the place Tab continues from to just before the target. */
  canMove: (target: string) => boolean = () => true,
) {
  let presses = 0;
  let reads = 0;
  const page = {
    keyboard: {
      press: async () => {
        presses++;
        reads = 0;
      },
    },
    evaluate: async (fn: unknown, arg?: unknown) => {
      if (fn === resetFocusToTop) return true;
      if (fn === installFocusLog) return undefined;
      if (fn === clearFocusLog) return focusBefore[presses + 1];
      if (fn === focusedSelector) return focusLater[presses];
      if (fn === startBefore) return canMove(arg as string);
      reads++;
      const entry = order[presses - 1];
      // `back`: the first read sees the first element, later reads the second (a script put
      // focus back a moment after the press).
      if (entry && typeof entry === 'object' && 'back' in entry) {
        const shown = reads === 1 ? entry.back[0] : entry.back[1];
        return shown === null ? null : info(shown);
      }
      if (entry === undefined || entry === null) return null;
      if (typeof entry === 'string') return info(entry);
      if ('frame' in entry) return { ...info(entry.frame), frame: true };
      // Only the walker's after-press read asks for the element that last received focus.
      const lastFocused = typeof arg === 'object' && arg !== null && 'lastFocused' in arg;
      return lastFocused ? { ...info(entry.dropped), dropped: true } : null;
    },
  };
  return { page: page as unknown as Page, presses: () => presses };
}

describe('walkFocus when a script removes focus (F55)', () => {
  it('records the stop as dropped and walks on to the rest of the page', async () => {
    const { page } = fakePage(['#a', { dropped: '#blurs' }, '#b', null]);
    const measured: string[] = [];
    const walk = await walkFocus(page, {
      pressGapMs: 0,
      maxStops: 10,
      onStop: async (s) => {
        measured.push(s.selector);
      },
    });
    expect(walk.end).toBe('wrapped');
    expect(walk.stops.map((s) => [s.selector, s.dropped ?? false])).toEqual([
      ['#a', false],
      ['#blurs', true],
      ['#b', false],
    ]);
    expect(walk.sequence).toEqual(['#a', '#blurs', '#b', null]);
    // onStop runs only while a stop has focus: a dropped stop has nothing to measure.
    expect(measured).toEqual(['#a', '#b']);
  });

  it('passes the dropped stop to onPress', async () => {
    const { page } = fakePage([{ dropped: '#blurs' }, null]);
    const pressed: (string | null)[] = [];
    await walkFocus(page, {
      pressGapMs: 0,
      maxStops: 10,
      onPress: async (i) => {
        pressed.push(i ? `${i.selector}${i.dropped ? ' (dropped)' : ''}` : null);
      },
    });
    expect(pressed).toEqual(['#blurs (dropped)', null]);
  });

  it('walks on after a dropped stop that follows an iframe or an element with its own controls', async () => {
    const { page } = fakePage([
      { frame: '#frame' },
      { frame: '#frame' },
      { dropped: '#after-frame' },
      '#video',
      '#video',
      { dropped: '#after-video' },
      '#end',
      null,
    ]);
    const walk = await walkFocus(page, { pressGapMs: 0, maxStops: 20 });
    expect(walk.end).toBe('wrapped');
    expect(walk.stops.map((s) => [s.selector, s.dropped ?? false])).toEqual([
      ['#frame', false],
      ['#after-frame', true],
      ['#video', false],
      ['#after-video', true],
      ['#end', false],
    ]);
  });

  it("ends 'cycle' when Tab comes back to a dropped stop", async () => {
    const { page } = fakePage([{ dropped: '#blurs' }, '#a', { dropped: '#blurs' }]);
    const walk = await walkFocus(page, { pressGapMs: 0, maxStops: 10 });
    expect(walk.end).toBe('cycle');
  });
});

describe('walkFocus end', () => {
  it('walks on through an element that keeps focus for a few presses (built-in controls)', async () => {
    const { page } = fakePage(['#a', '#video', '#video', '#video', '#b', null]);
    const walk = await walkFocus(page, { pressGapMs: 0, maxStops: 10 });
    expect(walk.end).toBe('wrapped');
    expect(walk.stops.map((s) => s.selector)).toEqual(['#a', '#video', '#b']);
    expect(walk.sequence).toEqual(['#a', '#video', '#b', null]);
  });

  it("still ends 'cycle' when one element keeps focus past the inner-press limit", async () => {
    const { page, presses } = fakePage(['#a', ...Array<string>(40).fill('#trap')]);
    const walk = await walkFocus(page, { pressGapMs: 0, maxStops: 10 });
    expect(walk.end).toBe('cycle');
    expect(walk.stops.map((s) => s.selector)).toEqual(['#a', '#trap']);
    expect(presses()).toBe(23); // #a, #trap, the repeat, then 20 inner presses
  });

  it("ends 'max' only after using every press", async () => {
    const { page, presses } = fakePage(['#a', '#b', '#c', '#d', '#e']);
    const walk = await walkFocus(page, { pressGapMs: 0, maxStops: 3 });
    expect(walk.end).toBe('max');
    expect(presses()).toBe(3);
    expect(walk.stops.map((s) => s.selector)).toEqual(['#a', '#b', '#c']);
  });

  it("ends 'wrapped' when focus leaves the document before the limit", async () => {
    const { page } = fakePage(['#a', '#b', null]);
    const walk = await walkFocus(page, { pressGapMs: 0, maxStops: 10 });
    expect(walk.end).toBe('wrapped');
    expect(walk.stops).toHaveLength(2);
  });

  it("ends 'cycle' when a stop repeats before the limit", async () => {
    const { page } = fakePage(['#a', '#b', '#a']);
    const walk = await walkFocus(page, { pressGapMs: 0, maxStops: 10 });
    expect(walk.end).toBe('cycle');
  });

  it("ends 'wrapped' on an empty Tab order", async () => {
    const { page } = fakePage([null]);
    const walk = await walkFocus(page, { pressGapMs: 0, maxStops: 10 });
    expect(walk.end).toBe('wrapped');
    expect(walk.stops).toEqual([]);
  });
});

describe('walkFocus inner presses at the edges', () => {
  it("ends 'wrapped' when the element with built-in controls is the last stop", async () => {
    const { page } = fakePage(['#a', '#video', '#video', null]);
    const walk = await walkFocus(page, { pressGapMs: 0, maxStops: 10 });
    expect(walk.end).toBe('wrapped');
    expect(walk.stops.map((s) => s.selector)).toEqual(['#a', '#video']);
  });

  it("ends 'cycle' when the inner presses lead back to an earlier stop", async () => {
    const { page } = fakePage(['#a', '#b', '#b', '#a']);
    const walk = await walkFocus(page, { pressGapMs: 0, maxStops: 10 });
    expect(walk.end).toBe('cycle');
  });
});

describe('escapesSet', () => {
  const members = new Set(['#close', '#video']);

  it("doesn't spend the budget on presses inside one element's built-in controls", async () => {
    const { page } = fakePage(['#video', '#video', '#video', '#close', '#outside']);
    expect(await escapesSet(page, members, 'Tab', 3, { gap: 0 })).toBe(true);
  });

  it('still reports a set that really traps focus', async () => {
    const { page, presses } = fakePage(['#a', '#b', '#a', '#b', '#a', '#b', '#a', '#b']);
    expect(await escapesSet(page, new Set(['#a', '#b']), 'Tab', 4, { gap: 0 })).toBe(false);
    expect(presses()).toBe(4);
  });

  it('gives up on one element that repeats forever, within budget plus the inner limit', async () => {
    const { page, presses } = fakePage(Array<string>(100).fill('#video'));
    expect(await escapesSet(page, members, 'Tab', 3, { gap: 0 })).toBe(false);
    expect(presses()).toBeLessThanOrEqual(3 + 20);
  });

  it('returns true at once when focus leaves the document', async () => {
    const { page, presses } = fakePage(['#video', null]);
    expect(await escapesSet(page, members, 'Tab', 5, { gap: 0, lateMs: 0 })).toBe(true);
    expect(presses()).toBe(2);
  });
});

describe('focus that a script puts back after the read (W3C ACT 80af7b)', () => {
  it('lateReturn names a visited stop that took focus back after the read', () => {
    const seen = new Set(['#a', '#b']);
    expect(lateReturn({ selector: '#b', frame: false }, '#a', seen)).toBe('#a');
    expect(lateReturn({ selector: '#b', frame: false }, '#b', seen)).toBeNull();
    expect(lateReturn({ selector: '#b', frame: false }, '#new', seen)).toBeNull();
    expect(lateReturn({ selector: '#b', frame: false }, null, seen)).toBeNull();
    expect(lateReturn({ selector: '#b', frame: false }, undefined, seen)).toBeNull();
    expect(lateReturn({ selector: '#b', frame: true }, '#a', seen)).toBeNull();
    expect(lateReturn({ selector: '#b', frame: false, dropped: true }, '#a', seen)).toBeNull();
    expect(lateReturn(null, '#a', seen)).toBeNull();
  });

  it("ends 'cycle' when focus is back on an earlier stop a moment after the press", async () => {
    // Tab reaches #link2, then #button's blur handler puts focus back on #button.
    const { page, presses } = fakePage(['#link1', '#button', '#link2', '#link2'], {
      1: '#link1',
      2: '#button',
      3: '#button',
    });
    const measured: string[] = [];
    const walk = await walkFocus(page, {
      pressGapMs: 0,
      maxStops: 10,
      onStop: async (s) => {
        measured.push(s.selector);
      },
    });
    expect(walk.end).toBe('cycle');
    expect(walk.sequence).toEqual(['#link1', '#button', '#link2', '#button']);
    expect(walk.stops.map((s) => s.selector)).toEqual(['#link1', '#button', '#link2']);
    expect(walk.lateReturn).toEqual({ from: '#link2', to: '#button' });
    expect(presses()).toBe(3);
    expect(measured).toEqual(['#link1', '#button']); // #link2 lost focus before it could be measured
  });

  it('does not read focus changes made while onStop ran (the engine blurs and refocuses)', async () => {
    const later: Record<number, string | null> = { 1: '#link1', 2: '#button', 3: '#link2' };
    const { page } = fakePage(['#link1', '#button', '#link2', '#after', null], later);
    const walk = await walkFocus(page, {
      pressGapMs: 0,
      maxStops: 10,
      onStop: async (s) => {
        // A menu that closes on blur and focuses its trigger, during the focus measurement.
        if (s.selector === '#link2') later[3] = '#button';
      },
    });
    expect(walk.end).toBe('wrapped');
    expect(walk.sequence).toEqual(['#link1', '#button', '#link2', '#after', null]);
    expect(walk.lateReturn).toBeUndefined();
  });

  it('ignores focus a script moved to an element the walk has not seen', async () => {
    const { page } = fakePage(['#a', '#b', '#c', null], { 3: '#elsewhere' });
    const walk = await walkFocus(page, { pressGapMs: 0, maxStops: 10 });
    expect(walk.end).toBe('wrapped');
    expect(walk.sequence).toEqual(['#a', '#b', '#c', null]);
  });

  it('leaves at least pressGapMs between presses', async () => {
    const { page } = fakePage(['#a', '#b', null]);
    const start = Date.now();
    await walkFocus(page, { pressGapMs: 30, maxStops: 10 });
    expect(Date.now() - start).toBeGreaterThanOrEqual(55); // two gaps before the 2nd and 3rd press
  });

  it('escapesSet: a press that seems to leave is not a way out when focus comes back', async () => {
    const members = new Set(['#button', '#link2']);
    // Every Shift+Tab reaches #link1 and focus comes back to #button: each press counts.
    const back: { back: [string, string] } = { back: ['#link1', '#button'] };
    const { page, presses } = fakePage(Array(30).fill(back));
    expect(await escapesSet(page, members, 'Shift+Tab', 3, { lateMs: 0, gap: 0 })).toBe(false);
    expect(presses()).toBe(3);
  });

  it('escapesSet: focus that stays outside is still a way out', async () => {
    const { page } = fakePage([{ back: ['#link1', '#link1'] }]);
    expect(
      await escapesSet(page, new Set(['#button']), 'Shift+Tab', 3, { lateMs: 0, gap: 0 }),
    ).toBe(true);
  });

  it('escapesSet: a member that drops focus as Tab reaches it (F55) is not a way out', async () => {
    const { page } = fakePage([{ dropped: '#blurs' }, '#a', { dropped: '#blurs' }, '#a']);
    expect(await escapesSet(page, new Set(['#a', '#blurs']), 'Tab', 4, { lateMs: 0, gap: 0 })).toBe(
      false,
    );
  });

  it('escapesSet: after focus left the document, only the element it left from can take it back', async () => {
    const members = new Set(['#one', '#two']);
    // ACT 80af7b failed 2: the first button takes focus straight back from the browser UI.
    const back: { back: [null, string] } = { back: [null, '#one'] };
    const self = fakePage(Array(5).fill(back), {}, { 1: '#one', 2: '#one', 3: '#one' });
    expect(await escapesSet(self.page, members, 'Shift+Tab', 3, { lateMs: 0, gap: 0 })).toBe(false);
    // ACT 80af7b passed 7 with a link after it: Shift+Tab from #one leaves the page, and #one's
    // blur handler focusing #two doesn't bring the keyboard back.
    const other = fakePage([{ back: [null, '#two'] }], {}, { 1: '#one' });
    expect(await escapesSet(other.page, members, 'Shift+Tab', 3, { lateMs: 0, gap: 0 })).toBe(true);
  });
});

describe('walkFocus past a Tab loop (#196)', () => {
  it('moves past the loop and walks on to the end of the page', async () => {
    // #b and #c loop; #d comes after them.
    const { page } = fakePage(['#a', '#b', '#c', '#b', '#d', null]);
    const asked: WalkResult[] = [];
    let moved = 0;
    const measured: string[] = [];
    const walk = await walkFocus(page, {
      pressGapMs: 0,
      maxStops: 10,
      afterCycle: async (sofar) => {
        asked.push(sofar);
        return '#d';
      },
      onResumed: async () => {
        moved++;
      },
      onStop: async (s) => {
        measured.push(s.selector);
      },
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ end: 'cycle', sequence: ['#a', '#b', '#c', '#b'] });
    expect(asked[0]?.stops.map((s) => s.selector)).toEqual(['#a', '#b', '#c']);
    expect(moved).toBe(1);
    expect(walk.end).toBe('wrapped');
    expect(walk.stops.map((s) => [s.selector, s.index])).toEqual([
      ['#a', 0],
      ['#b', 1],
      ['#c', 2],
      ['#d', 3],
    ]);
    expect(walk.sequence).toEqual(['#a', '#b', '#c', '#b', '#d', null]);
    expect(walk.resumed).toEqual({ at: 3, sequenceAt: 4, target: '#d' });
    expect(measured).toEqual(['#a', '#b', '#c', '#d']);
  });

  it("ends 'cycle' as before when afterCycle gives nothing to go on from", async () => {
    const { page, presses } = fakePage(['#a', '#b', '#a', '#c', null]);
    let asked = 0;
    const walk = await walkFocus(page, {
      pressGapMs: 0,
      maxStops: 10,
      afterCycle: async () => {
        asked++;
        return null;
      },
    });
    expect(asked).toBe(1);
    expect(walk.end).toBe('cycle');
    expect(walk.resumed).toBeUndefined();
    expect(presses()).toBe(3);
  });

  it("ends 'cycle' when the place Tab continues from can't be moved", async () => {
    const { page } = fakePage(['#a', '#b', '#a', '#c', null], {}, {}, () => false);
    const walk = await walkFocus(page, {
      pressGapMs: 0,
      maxStops: 10,
      afterCycle: async () => '#c',
    });
    expect(walk.end).toBe('cycle');
    expect(walk.resumed).toBeUndefined();
  });

  it('walks past one loop only: a second loop ends the walk', async () => {
    const { page } = fakePage(['#a', '#b', '#a', '#c', '#d', '#c', '#e', null]);
    let asked = 0;
    const walk = await walkFocus(page, {
      pressGapMs: 0,
      maxStops: 20,
      afterCycle: async () => {
        asked++;
        return '#c';
      },
    });
    expect(asked).toBe(1);
    expect(walk.end).toBe('cycle');
    expect(walk.resumed).toEqual({ at: 2, sequenceAt: 3, target: '#c' });
    expect(walk.stops.map((s) => s.selector)).toEqual(['#a', '#b', '#c', '#d']);
  });

  it('goes on past focus a script put back a moment later (ACT 80af7b), keeping lateReturn', async () => {
    // Tab reaches #link2, then #button's blur handler puts focus back on #button.
    const { page } = fakePage(['#link1', '#button', '#link2', '#after', null], {
      1: '#link1',
      2: '#button',
      3: '#button',
    });
    const walk = await walkFocus(page, {
      pressGapMs: 0,
      maxStops: 10,
      afterCycle: async (sofar) => {
        expect(sofar.lateReturn).toEqual({ from: '#link2', to: '#button' });
        return '#after';
      },
    });
    expect(walk.end).toBe('wrapped');
    expect(walk.lateReturn).toEqual({ from: '#link2', to: '#button' });
    expect(walk.sequence).toEqual(['#link1', '#button', '#link2', '#button', '#after', null]);
    expect(walk.resumed).toEqual({ at: 3, sequenceAt: 4, target: '#after' });
  });

  it('walks as before without afterCycle', async () => {
    const { page } = fakePage(['#a', '#b', '#a', '#c', null]);
    const walk = await walkFocus(page, { pressGapMs: 0, maxStops: 10 });
    expect(walk.end).toBe('cycle');
    expect(walk.resumed).toBeUndefined();
  });
});

describe('nextAfterLoop', () => {
  const order = ['#a', '#b', '#c', '#d', '#e'];

  it('gives the first element after the last loop member in document order', () => {
    expect(nextAfterLoop(order, ['#c', '#b'], new Set(['#a', '#b', '#c']))).toBe('#d');
    // Members that Tab visits out of document order: the loop ends at the last one in the page.
    expect(nextAfterLoop(order, ['#d', '#b'], new Set(['#a', '#b', '#d']))).toBe('#e');
  });

  it('skips elements the walk already reached', () => {
    // ACT 80af7b failed 1: Tab reached the link after the button before focus was put back.
    expect(nextAfterLoop(order, ['#b', '#c'], new Set(['#a', '#b', '#c', '#d']))).toBe('#e');
  });

  it('gives null when nothing is left after the loop', () => {
    expect(nextAfterLoop(order, ['#d', '#e'], new Set(order))).toBeNull();
    expect(nextAfterLoop(order, ['#e'], new Set(['#e']))).toBeNull();
  });

  it('gives null when no loop member is in the list (a frame or shadow root element)', () => {
    expect(nextAfterLoop(order, ['#host >>> #inner'], new Set())).toBeNull();
    expect(nextAfterLoop([], ['#a'], new Set())).toBeNull();
  });
});

describe('walkSegments and beforeResume', () => {
  const stops = ['#a', '#b', '#c', '#d'];

  it('gives one run without a move past a loop, two with one', () => {
    expect(walkSegments(stops)).toEqual([stops]);
    expect(walkSegments(stops, null)).toEqual([stops]);
    expect(walkSegments(stops, { at: 3 })).toEqual([['#a', '#b', '#c'], ['#d']]);
    expect(walkSegments(stops, { at: 4 })).toEqual([stops, []]);
  });

  it('keeps only the part Tab alone reached from the top', () => {
    const at = (selector: string, index: number) => ({ ...info(selector), index });
    const walk: WalkResult = {
      stops: [at('#a', 0), at('#b', 1), at('#c', 2), at('#d', 3)],
      sequence: ['#a', '#b', '#c', '#b', '#d', null],
      end: 'wrapped',
      fromTop: true,
      resumed: { at: 3, sequenceAt: 4, target: '#d' },
    };
    const before = beforeResume(walk);
    expect(before.end).toBe('cycle');
    expect(before.resumed).toBeUndefined();
    expect(before.stops.map((s) => s.selector)).toEqual(['#a', '#b', '#c']);
    expect(before.sequence).toEqual(['#a', '#b', '#c', '#b']);
    const plain: WalkResult = {
      stops: walk.stops,
      sequence: ['#a', '#b', null],
      end: 'wrapped',
      fromTop: true,
    };
    expect(beforeResume(plain)).toBe(plain);
  });
});

describe('invisibleFocusStop', () => {
  const viewport = { width: 1280, height: 720 };
  const at = (client: ActiveInfo['client'], extra: Partial<ActiveInfo> = {}): ActiveInfo => ({
    ...info('#stop'),
    name: 'Skip to main content',
    client,
    ...extra,
  });

  it('measures an ordinary control on screen', () => {
    expect(invisibleFocusStop(at({ x: 10, y: 10, width: 80, height: 24 }), viewport)).toEqual({
      kind: 'measurable',
    });
  });

  it('finds a visually hidden skip link that stays clipped on focus', () => {
    const stop = at({ x: 0, y: 0, width: 1, height: 1 }, { tiny: true, clipped: true });
    expect(invisibleFocusStop(stop, viewport)).toEqual({ kind: 'hidden', reason: 'clipped' });
  });

  it('finds links in a closed off-canvas drawer (off screen)', () => {
    const left = at({ x: -240, y: 40, width: 200, height: 24 });
    const below = at({ x: 10, y: 900, width: 200, height: 24 });
    expect(invisibleFocusStop(left, viewport)).toEqual({ kind: 'hidden', reason: 'off-screen' });
    expect(invisibleFocusStop(below, viewport)).toEqual({ kind: 'hidden', reason: 'off-screen' });
  });

  it('keeps a partly visible control measurable', () => {
    expect(invisibleFocusStop(at({ x: -20, y: 10, width: 80, height: 24 }), viewport)).toEqual({
      kind: 'measurable',
    });
  });

  it('finds transparent stops and stops with no size', () => {
    const faded = at({ x: 10, y: 10, width: 80, height: 24 }, { transparent: true, tiny: true });
    const flat = at({ x: 10, y: 10, width: 80, height: 0 }, { visible: false, tiny: true });
    expect(invisibleFocusStop(faded, viewport)).toEqual({ kind: 'hidden', reason: 'transparent' });
    expect(invisibleFocusStop(flat, viewport)).toEqual({ kind: 'hidden', reason: 'no-size' });
  });

  it('skips a control that is seen but too small to compare', () => {
    expect(
      invisibleFocusStop(at({ x: 10, y: 10, width: 3, height: 24 }, { tiny: true }), viewport),
    ).toEqual({ kind: 'too-small' });
  });

  it('skips an unnamed 1 px focus guard (a focus-trap sentinel)', () => {
    const guard = at({ x: 0, y: 0, width: 1, height: 1 }, { name: '', tiny: true, clipped: true });
    expect(invisibleFocusStop(guard, viewport)).toEqual({ kind: 'sentinel' });
  });

  it('leaves frames to the frame check', () => {
    const frame = at({ x: -500, y: 0, width: 300, height: 150 }, { frame: true });
    expect(invisibleFocusStop(frame, viewport)).toEqual({ kind: 'measurable' });
  });
});
