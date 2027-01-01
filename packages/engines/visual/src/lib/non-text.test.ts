import { boundaryCue, measureBoundary } from './contrast.js';
import {
  controlName,
  drawnBoxConfirmed,
  labelAreaPass,
  outerRing,
  outerRingWidth,
  sideSpan,
  stateChange,
} from './non-text.js';
import type { RgbaImage } from './pixels.js';
import type { NonTextCandidate } from './probe.js';

type Rgb = [number, number, number];

/** A `size` x `size` image of `page`, painted by `paint(x, y)` where it returns a color. */
const image = (size: number, page: Rgb, paint: (x: number, y: number) => Rgb | undefined) => {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) data.set([...(paint(x, y) ?? page), 255], (y * size + x) * 4);
  return { width: size, height: size, data } satisfies RgbaImage;
};

/** A 20px round radio button at (4,4) with a 2px `edge` ring and a `fill` inside, on white. */
const radio = (edge: Rgb, fill: Rgb = [255, 255, 255], dot?: Rgb) =>
  image(28, [255, 255, 255], (x, y) => {
    const d = Math.hypot(x + 0.5 - 14, y + 0.5 - 14);
    if (dot && d <= 4) return dot;
    if (d <= 8) return fill;
    return d <= 10 ? edge : undefined;
  });

const radioBox = { x: 4, y: 4, width: 20, height: 20 };
const radioCandidate = (edge: string, radius = 10): NonTextCandidate => ({
  id: 1,
  selector: '#r',
  box: radioBox,
  borders: { top: 2, right: 2, bottom: 2, left: 2 },
  borderColors: { top: edge, right: edge, bottom: edge, left: edge },
  shadow: false,
  kind: 'toggle',
  control: 'radio',
  radius: { x: radius, y: radius },
  background: 'rgb(255, 255, 255)',
});

describe('sideSpan (#194)', () => {
  it('samples the middle 60% of a straight side, as before', () => {
    expect(sideSpan(4, 43)).toEqual([12, 35]);
    expect(sideSpan(4, 43, 4)).toEqual([12, 35]);
  });

  it('keeps away from rounded corners that reach past 20% of the side', () => {
    // A pill switch 44px wide with 12px corners: straight from 16 to 35.
    expect(sideSpan(4, 47, 12)).toEqual([16, 35]);
  });

  it('samples the 3 middle pixels of a side with no straight part (a circle)', () => {
    expect(sideSpan(4, 23, 10)).toEqual([13, 15]);
  });
});

describe('measureBoundary on round controls (#194)', () => {
  it('measures the ring of a round radio button where it touches its box', () => {
    const m = measureBoundary(radio([0x59, 0x59, 0x59]), radioBox, radioCandidate('#595959'));
    expect(m && Math.min(...m.sideRatios)).toBeGreaterThan(3);
  });

  it('measures a faint #ccc ring as below 3:1', () => {
    const m = measureBoundary(radio([0xcc, 0xcc, 0xcc]), radioBox, radioCandidate('#ccc'));
    expect(m && Math.max(...m.sideRatios)).toBeLessThan(2);
    expect(m?.fillRatio).toBeCloseTo(1, 5);
  });

  it('measures the dot of a checked radio button as what is drawn inside', () => {
    const img = radio([0xcc, 0xcc, 0xcc], [255, 255, 255], [0x1a, 0x5f, 0xb4]);
    const m = measureBoundary(img, radioBox, radioCandidate('#ccc'));
    expect(m?.iconRatio).toBeGreaterThan(3);
  });

  it('measures a slider by its track and thumb against the page', () => {
    // A 40x20 slider at (4,4): a faint #e6e6e6 track and a faint #d0d0d0 thumb.
    const img = image(48, [255, 255, 255], (x, y) => {
      if (x >= 20 && x < 28 && y >= 6 && y < 22) return [0xd0, 0xd0, 0xd0];
      if (x >= 4 && x < 44 && y >= 12 && y < 16) return [0xe6, 0xe6, 0xe6];
      return undefined;
    });
    const slider: NonTextCandidate = {
      ...radioCandidate('transparent', 0),
      kind: 'slider',
      control: 'slider',
      box: { x: 4, y: 4, width: 40, height: 20 },
      borders: { top: 0, right: 0, bottom: 0, left: 0 },
    };
    const faint = measureBoundary(img, slider.box, slider);
    expect(faint?.iconRatio).toBeLessThan(3);
    const strong = image(48, [255, 255, 255], (x, y) =>
      x >= 20 && x < 28 && y >= 6 && y < 22 ? [0x1a, 0x5f, 0xb4] : undefined,
    );
    expect(measureBoundary(strong, slider.box, slider)?.iconRatio).toBeGreaterThan(3);
  });
});

describe('outerRingWidth (#194)', () => {
  it('reads a ring drawn with box-shadow as computed by the browser', () => {
    expect(outerRingWidth('rgb(85, 85, 85) 0px 0px 0px 2px')).toBe(2);
    expect(outerRingWidth('rgb(85, 85, 85) 0px 0px 0px 1px')).toBe(1);
    // A ring with a 1px blur still has a sharp edge.
    expect(outerRingWidth('rgba(0, 0, 0, 0.6) 0px 0px 1px 2px')).toBe(2);
  });

  it('gives the widest of stacked rings', () => {
    expect(
      outerRingWidth('rgb(255, 255, 255) 0px 0px 0px 2px, rgb(26, 95, 180) 0px 0px 0px 4px'),
    ).toBe(4);
  });

  it('ignores inset, offset, soft and transparent shadows', () => {
    expect(outerRingWidth('rgb(85, 85, 85) 0px 0px 0px 2px inset')).toBe(0);
    expect(outerRingWidth('rgba(0, 0, 0, 0.2) 0px 1px 2px 0px')).toBe(0);
    expect(outerRingWidth('rgba(0, 0, 0, 0.3) 0px 0px 8px 2px')).toBe(0);
    expect(outerRingWidth('rgba(0, 0, 0, 0) 0px 0px 0px 2px')).toBe(0);
    expect(outerRingWidth('rgb(85, 85, 85) 0px 0px 0px 0px')).toBe(0);
    expect(outerRingWidth('none')).toBe(0);
    expect(outerRingWidth(undefined)).toBe(0);
  });

  it('finds the ring among other shadows', () => {
    expect(
      outerRingWidth('rgba(0, 0, 0, 0.2) 0px 1px 2px 0px, rgb(89, 89, 89) 0px 0px 0px 1px'),
    ).toBe(1);
  });

  it('returns quickly on a long adversarial value', () => {
    const long = `${'rgb(1, 1, 1) 0px 0px 0px 1px,'.repeat(60)}${'('.repeat(5000)}`;
    const start = Date.now();
    expect(outerRingWidth(long)).toBe(0);
    expect(outerRingWidth('('.repeat(1999))).toBe(0);
    expect(Date.now() - start).toBeLessThan(200);
  });
});

describe('measureBoundary with a box-shadow ring (#194)', () => {
  /** A 40x20 borderless white field at (10,10) with a `ring` px ring of `edge`, on white. */
  const ringed = (edge: Rgb, ring: number) =>
    image(60, [255, 255, 255], (x, y) => {
      const inBox = x >= 10 && x < 50 && y >= 10 && y < 30;
      if (inBox) return [255, 255, 255];
      const inRing = x >= 10 - ring && x < 50 + ring && y >= 10 - ring && y < 30 + ring;
      return inRing ? edge : undefined;
    });
  const field = (shadow: string): NonTextCandidate => ({
    id: 1,
    selector: '#f',
    box: { x: 10, y: 10, width: 40, height: 20 },
    borders: { top: 0, right: 0, bottom: 0, left: 0 },
    borderColors: { top: 'black', right: 'black', bottom: 'black', left: 'black' },
    shadow: true,
    boxShadow: shadow,
    kind: 'input',
  });
  const fieldBox = { x: 10, y: 10, width: 40, height: 20 };

  it('measures a 1px #595959 ring as the border (about 7:1)', () => {
    const m = measureBoundary(
      ringed([0x59, 0x59, 0x59], 1),
      fieldBox,
      field('rgb(89, 89, 89) 0px 0px 0px 1px'),
    );
    expect(m && Math.min(...m.sideRatios)).toBeGreaterThan(6.5);
    expect(m?.measured).toEqual(['top', 'right', 'bottom', 'left']);
  });

  it('missed the 1px ring before: without the shadow, the samples see only white', () => {
    const img = ringed([0x59, 0x59, 0x59], 1);
    const m = measureBoundary(img, fieldBox, { ...field('none'), boxShadow: undefined });
    expect(m && Math.max(...m.sideRatios)).toBeCloseTo(1, 5);
  });

  it('measures a faint #ddd ring as below 3:1', () => {
    const m = measureBoundary(
      ringed([0xdd, 0xdd, 0xdd], 1),
      fieldBox,
      field('rgb(221, 221, 221) 0px 0px 0px 1px'),
    );
    expect(m && Math.max(...m.sideRatios)).toBeLessThan(1.5);
    expect(m?.fillRatio).toBeCloseTo(1, 5);
  });

  it('samples the page beyond a wide ring, not the ring itself', () => {
    const m = measureBoundary(
      ringed([0x59, 0x59, 0x59], 4),
      fieldBox,
      field('rgb(89, 89, 89) 0px 0px 0px 4px'),
    );
    expect(m?.outside).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(m && Math.min(...m.sideRatios)).toBeGreaterThan(6.5);
  });
});

describe('drawnBoxConfirmed (#194)', () => {
  const box = radioCandidate('rgb(204, 204, 204)');
  const seen = (border: Rgb, fill: Rgb = [255, 255, 255]) => ({
    measured: ['top', 'right', 'bottom', 'left'] as const,
    borderSeen: Array.from({ length: 4 }, () => ({
      r: border[0],
      g: border[1],
      b: border[2],
      a: 1,
    })),
    fill: { r: fill[0], g: fill[1], b: fill[2], a: 1 },
  });

  it('confirms a box whose border shows its computed color', () => {
    expect(drawnBoxConfirmed(box, seen([0xcc, 0xcc, 0xcc], [0, 0, 0]))).toBe(true);
  });

  it('confirms a borderless box by its fill', () => {
    const track = {
      ...box,
      borders: { top: 0, right: 0, bottom: 0, left: 0 },
      background: 'rgb(224, 224, 224)',
    };
    expect(drawnBoxConfirmed(track, seen([255, 255, 255], [0xe0, 0xe0, 0xe0]))).toBe(true);
  });

  it('rejects a box placed where neither its border nor its fill is seen', () => {
    // A #595959 border and a dark fill, but the samples landed on the white page.
    const dark = { ...radioCandidate('rgb(89, 89, 89)'), background: 'rgb(26, 95, 180)' };
    expect(drawnBoxConfirmed(dark, seen([255, 255, 255], [255, 255, 255]))).toBe(false);
  });

  it('does not trust a transparent background or a border it cannot read', () => {
    const odd = {
      ...radioCandidate('currentcolor'),
      background: 'rgba(0, 0, 0, 0)',
    };
    expect(drawnBoxConfirmed(odd, seen([0, 0, 0], [0, 0, 0]))).toBe(false);
  });
});

describe('labelAreaPass (#194)', () => {
  const c = (v: number) => ({ r: v, g: v, b: v, a: 1 });
  it('passes a fill with 3:1 against the label area', () => {
    expect(labelAreaPass(c(0x76), c(255))).toBe(true);
  });
  it('does not pass a faint fill', () => {
    expect(labelAreaPass(c(0xee), c(255))).toBe(false);
  });
});

describe('stateChange (#194)', () => {
  const box = { x: 4, y: 4, width: 20, height: 20 };
  const empty = image(28, [255, 255, 255], () => undefined);
  const check = (color: Rgb) =>
    image(28, [255, 255, 255], (x, y) =>
      x >= 8 && x < 20 && Math.abs(y - (x - 8) / 2 - 10) < 1.5 ? color : undefined,
    );

  it('counts a faint #ccc check mark as changed but not strong', () => {
    const s = stateChange(empty, check([0xcc, 0xcc, 0xcc]), box);
    expect(s.changed).toBeGreaterThan(10);
    expect(s.strong).toBe(0);
    expect(s.maxContrast).toBeLessThan(2);
  });

  it('counts a dark check mark as strong', () => {
    const s = stateChange(empty, check([0x1a, 0x1a, 0x1a]), box);
    expect(s.strong).toBe(s.changed);
    expect(s.maxContrast).toBeGreaterThan(10);
  });

  it('ignores encoder noise and changes outside the box', () => {
    const noisy = image(28, [250, 250, 250], () => undefined);
    expect(stateChange(empty, noisy, box).changed).toBe(0);
    const far = image(28, [255, 255, 255], (x, y) => (x === 0 && y === 0 ? [0, 0, 0] : undefined));
    expect(stateChange(empty, far, box).changed).toBe(0);
  });

  it('compares nothing when the shots differ in size', () => {
    const small = image(20, [0, 0, 0], () => undefined);
    expect(stateChange(empty, small, box)).toEqual({ changed: 0, strong: 0, maxContrast: 1 });
  });
});

describe('controlName', () => {
  it('names each kind of control for messages', () => {
    expect(controlName({ kind: 'input' })).toBe('form field');
    expect(controlName({ kind: 'icon-button' })).toBe('icon-only button');
    expect(controlName({ kind: 'toggle', control: 'checkbox' })).toBe('custom checkbox');
    expect(controlName({ kind: 'toggle', control: 'radio' })).toBe('custom radio button');
    expect(controlName({ kind: 'toggle', control: 'switch' })).toBe('switch');
    expect(controlName({ kind: 'slider', control: 'slider' })).toBe('slider');
  });
});

describe('outerRing (#194 item 5)', () => {
  it('gives the widest ring and its color', () => {
    expect(
      outerRing('rgb(255, 255, 255) 0px 0px 0px 1px, rgb(221, 221, 221) 0px 0px 0px 3px'),
    ).toEqual({
      width: 3,
      color: { r: 221, g: 221, b: 221, a: 1 },
    });
    expect(outerRing('rgba(0, 0, 0, 0.2) 0px 1px 2px 0px')).toEqual({ width: 0 });
    expect(outerRing(undefined)).toEqual({ width: 0 });
  });
});

describe('boundaryCue (#194 item 5)', () => {
  const field = (over: Partial<NonTextCandidate> = {}): NonTextCandidate => ({
    id: 1,
    selector: '#f',
    box: { x: 4, y: 4, width: 200, height: 36 },
    borders: { top: 1, right: 1, bottom: 1, left: 1 },
    borderColors: {
      top: 'rgb(221, 221, 221)',
      right: 'rgb(221, 221, 221)',
      bottom: 'rgb(200, 200, 200)',
      left: 'rgb(221, 221, 221)',
    },
    shadow: false,
    kind: 'input',
    ...over,
  });
  const seen = (v: number) => ({ r: v, g: v, b: v, a: 1 });
  const m = {
    measured: ['top', 'right', 'bottom', 'left'] as ('top' | 'right' | 'bottom' | 'left')[],
    sideRatios: [1.36, 1.36, 1.67, 1.36],
    borderSeen: [seen(221), seen(221), seen(200), seen(221)],
  };

  it('picks the bordered side with the best contrast and its computed color', () => {
    expect(boundaryCue(field(), m)).toEqual({ side: 'bottom', color: seen(200) });
  });

  it('skips sides without a visible border', () => {
    const underline = field({
      borders: { top: 0, right: 0, bottom: 2, left: 0 },
      borderColors: {
        top: 'rgb(0, 0, 0)',
        right: 'rgb(0, 0, 0)',
        bottom: 'rgba(0, 0, 0, 0)',
        left: 'rgb(0, 0, 0)',
      },
    });
    expect(boundaryCue(underline, m)).toBeUndefined();
  });

  it('falls back to a box-shadow ring drawn as the border', () => {
    const ring = field({
      borders: { top: 0, right: 0, bottom: 0, left: 0 },
      boxShadow: 'rgb(221, 221, 221) 0px 0px 0px 1px',
    });
    expect(boundaryCue(ring, m)).toEqual({ side: 'ring', color: seen(221) });
  });

  it('gives nothing for icon buttons and sliders', () => {
    expect(boundaryCue(field({ kind: 'icon-button' }), m)).toBeUndefined();
    expect(boundaryCue(field({ kind: 'slider', control: 'slider' }), m)).toBeUndefined();
  });
});
