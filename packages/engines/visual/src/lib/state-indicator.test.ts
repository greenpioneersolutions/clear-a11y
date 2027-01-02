import { stateIndicatorTier } from '../rules/state-indicator-contrast.js';
import type { RgbaImage } from './pixels.js';
import { isFill, measureStateIndicator, sameShot } from './state-indicator.js';

type Rgb = [number, number, number];

const WHITE: Rgb = [255, 255, 255];

/** A `width` x `height` image painted by `paint(x, y)`, `page` where it returns nothing. */
const image = (
  width: number,
  height: number,
  paint: (x: number, y: number) => Rgb | undefined,
  page: Rgb = WHITE,
): RgbaImage => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set([...(paint(x, y) ?? page), 255], (y * width + x) * 4);
  return { width, height, data };
};

/** A tab (x 16..116, y 16..56) with dark text, and an optional 3px underline in `line`. */
const tab = (line?: Rgb) =>
  image(132, 72, (x, y) => {
    if (line && x >= 16 && x < 116 && y >= 53 && y < 56) return line;
    // "Text": a few dark strokes that never change.
    if (y >= 30 && y < 42 && x >= 30 && x < 100 && x % 6 < 2) return [26, 26, 26];
    return undefined;
  });

const TAB_BOX = { x: 16, y: 16, width: 100, height: 40 };
const SWITCH_BOX = { x: 16, y: 16, width: 48, height: 28 };

/** A 48x28 switch at (16,16): a `track` pill with a 2px `edge`, and a round `thumb` on one side. */
const toggle = (thumbOn: boolean, thumb: Rgb, track: Rgb = WHITE, edge: Rgb = [89, 89, 89]) =>
  image(80, 60, (x, y) => {
    const lx = x - 16;
    const ly = y - 16;
    if (lx < 0 || ly < 0 || lx >= 48 || ly >= 28) return undefined;
    const cx = thumbOn ? 34 : 14;
    if (Math.hypot(lx + 0.5 - cx, ly + 0.5 - 14) <= 10) return thumb;
    if (lx < 2 || ly < 2 || lx >= 46 || ly >= 26) return edge;
    return track;
  });

describe('measureStateIndicator', () => {
  it('measures a pale underline under the selected tab as faint against the page', () => {
    const m = measureStateIndicator(tab([220, 220, 220]), tab(), TAB_BOX);
    expect(m.changed).toBe(300);
    expect(m.fill).toBe(false);
    expect(m.strong).toBe(0);
    expect(m.maxChange).toBeLessThan(1.5);
    expect(m.adjacentRatio).toBeLessThan(1.5);
    expect(m.adjacent).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(m.indicator).toEqual({ r: 220, g: 220, b: 220, a: 1 });
    expect(m.solidShare).toBe(1);
    const tier = stateIndicatorTier({
      ...m,
      shortSide: 40,
      stable: true,
      verified: true,
      imagery: false,
      fill: m.fill,
    });
    expect(tier).toBe('violation');
  });

  it('measures a dark underline as strong', () => {
    const m = measureStateIndicator(tab([26, 95, 180]), tab());
    expect(m.strong).toBe(300);
    expect(m.adjacentRatio).toBeGreaterThan(3);
    const tier = stateIndicatorTier({
      ...m,
      shortSide: 40,
      stable: true,
      verified: true,
      imagery: false,
      fill: m.fill,
    });
    expect(tier).toBeUndefined();
  });

  it('measures a pale thumb that moves along its track against the track', () => {
    const pale: Rgb = [214, 214, 214];
    const m = measureStateIndicator(toggle(true, pale), toggle(false, pale), SWITCH_BOX);
    expect(m.changed).toBeGreaterThan(100);
    expect(m.fill).toBe(false);
    expect(m.strong).toBe(0);
    // Against the white track around it, not the dark edge of the switch.
    expect(m.adjacent).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    // The thumb, not the track it left behind.
    expect(m.indicator).toEqual({ r: 214, g: 214, b: 214, a: 1 });
    expect(m.adjacentRatio).toBeLessThan(1.5);
  });

  it('measures a thumb that moves on a dark track against that track', () => {
    // A #777 thumb on a #595959 track: 1.6:1, although the thumb is 4.5:1 against the page.
    const m = measureStateIndicator(
      toggle(true, [119, 119, 119], [89, 89, 89]),
      toggle(false, [119, 119, 119], [89, 89, 89]),
    );
    expect(m.strong).toBe(0);
    expect(m.adjacent).toEqual({ r: 89, g: 89, b: 89, a: 1 });
    expect(m.adjacentRatio).toBeLessThan(2);
  });

  it('measures a dark thumb that moves as strong', () => {
    const m = measureStateIndicator(toggle(true, [40, 40, 40]), toggle(false, [40, 40, 40]));
    expect(m.strong).toBeGreaterThan(100);
  });

  it('sees a change of hue between two strong fills as standing out from the page', () => {
    // A pill that turns from dark gray to dark blue: under 3:1 apart, both far from white.
    const pill = (fill: Rgb) =>
      image(80, 60, (x, y) => (x >= 16 && x < 64 && y >= 16 && y < 44 ? fill : undefined));
    const m = measureStateIndicator(pill([26, 95, 180]), pill([80, 80, 80]));
    expect(m.strong).toBe(0);
    expect(m.adjacentRatio).toBeGreaterThan(3);
    const tier = stateIndicatorTier({
      ...m,
      shortSide: 28,
      stable: true,
      verified: true,
      imagery: false,
      fill: m.fill,
    });
    expect(tier).toBeUndefined();
  });

  it('rates a gradient change as not flat', () => {
    const grad = image(120, 40, (x, y) =>
      y >= 8 && y < 32 ? [200 + ((x * 7) % 55), 180 + ((x * 3) % 70), 255 - (x % 60)] : undefined,
    );
    const m = measureStateIndicator(
      grad,
      image(120, 40, () => undefined),
    );
    expect(m.solidShare).toBeLessThan(0.7);
  });

  it('ignores encoder noise and compares shots of different sizes as unchanged', () => {
    const noisy = image(40, 40, (x) => (x % 2 ? [250, 252, 249] : undefined));
    expect(
      measureStateIndicator(
        noisy,
        image(40, 40, () => undefined),
      ).changed,
    ).toBe(0);
    const m = measureStateIndicator(
      tab([220, 220, 220]),
      image(10, 10, () => undefined),
    );
    expect(m.changed).toBe(0);
    expect(m.adjacentRatio).toBe(1);
  });

  it('cannot call a change faint when it fills the whole shot', () => {
    const m = measureStateIndicator(
      image(20, 20, () => [230, 230, 230]),
      image(20, 20, () => undefined),
    );
    expect(m.changed).toBe(400);
    expect(m.adjacentRatio).toBe(Infinity);
  });
});

describe('isFill', () => {
  /** A 100x40 button at (16,16) with a 1px dark border, a `fill` and dark text strokes. */
  const button = (fill: Rgb) =>
    image(132, 72, (x, y) => {
      if (x < 16 || y < 16 || x >= 116 || y >= 56) return undefined;
      if (x === 16 || y === 16 || x === 115 || y === 55) return [85, 85, 85];
      if (y >= 30 && y < 42 && x >= 30 && x < 100 && x % 6 < 2) return [26, 26, 26];
      return fill;
    });

  it('sees a new background color across the widget as a fill, around its text', () => {
    const m = measureStateIndicator(button([219, 234, 254]), button([243, 244, 246]), TAB_BOX);
    expect(m.fill).toBe(true);
    expect(m.strong).toBe(0);
    const tier = stateIndicatorTier({
      ...m,
      shortSide: 40,
      stable: true,
      verified: true,
      imagery: false,
      fill: m.fill,
    });
    expect(tier).toBe('needs-review');
  });

  it('does not see an underline, a moved thumb or a box too small to have inner lines as a fill', () => {
    const w = 132;
    const h = 72;
    const mask = new Uint8Array(w * h);
    for (let x = 16; x < 116; x++) for (let y = 53; y < 56; y++) mask[y * w + x] = 1;
    expect(isFill(mask, w, h, TAB_BOX)).toBe(false);
    const all = new Uint8Array(w * h).fill(1);
    expect(isFill(all, w, h, TAB_BOX)).toBe(true);
    expect(isFill(all, w, h, { x: 0, y: 0, width: 6, height: 6 })).toBe(false);
  });
});

describe('sameShot', () => {
  it('is true for the same shot and within the tolerance', () => {
    expect(sameShot(tab(), tab())).toBe(true);
    const twoOff = image(132, 72, (x, y) => (y === 0 && x < 2 ? [0, 0, 0] : undefined));
    expect(
      sameShot(
        twoOff,
        image(132, 72, () => undefined),
      ),
    ).toBe(true);
  });

  it('is false when the widget moved or changed, or the sizes differ', () => {
    expect(sameShot(tab([220, 220, 220]), tab())).toBe(false);
    expect(
      sameShot(
        tab(),
        image(10, 10, () => undefined),
      ),
    ).toBe(false);
  });
});
