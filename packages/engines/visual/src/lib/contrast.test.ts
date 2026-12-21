import type { PageContext } from '@clear-a11y/browser';
import { parseVisualConfig } from './config.js';
import { VisualRun } from './context.js';
import {
  checkNonTextContrast,
  clampClip,
  contrastGaps,
  suggestionFor,
  isVerifiedPass,
  measureBoundary as measureOrUndefined,
  unmeasuredSidesMatch,
  viewportClip,
} from './contrast.js';
import type { RgbaImage } from './pixels.js';
import type { NonTextCandidate } from './probe.js';

/** White page with a 40x20 box at (4,4): `border` px of `edge` color, then `fill`. */
const field = (
  edge: [number, number, number],
  fill: [number, number, number],
  border = 1,
  sides: Partial<Record<'top' | 'right' | 'bottom' | 'left', boolean>> = {
    top: true,
    right: true,
    bottom: true,
    left: true,
  },
  icon?: [number, number, number],
): RgbaImage => {
  const width = 48;
  const height = 28;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let c: [number, number, number] = [255, 255, 255];
      const inside = x >= 4 && x < 44 && y >= 4 && y < 24;
      if (inside) {
        c = fill;
        if (
          (sides.top && y < 4 + border) ||
          (sides.bottom && y >= 24 - border) ||
          (sides.left && x < 4 + border) ||
          (sides.right && x >= 44 - border)
        )
          c = edge;
        if (icon && x >= 20 && x < 28 && y >= 10 && y < 18) c = icon;
      }
      data.set([...c, 255], (y * width + x) * 4);
    }
  return { width, height, data };
};

const cand = (kind: NonTextCandidate['kind'], b = 1): NonTextCandidate => ({
  id: 1,
  selector: '#f',
  box: { x: 4, y: 4, width: 40, height: 20 },
  borders: { top: b, right: b, bottom: b, left: b },
  borderColors: { top: '#ddd', right: '#ddd', bottom: '#ddd', left: '#ddd' },
  shadow: false,
  kind,
});
const box = { x: 4, y: 4, width: 40, height: 20 };
const measureBoundary = (...args: Parameters<typeof measureOrUndefined>) => {
  const m = measureOrUndefined(...args);
  if (!m) throw new Error('no measurement');
  return m;
};

describe('measureBoundary', () => {
  it('measures a faint #ddd border as about 1.36:1', () => {
    const m = measureBoundary(field([0xdd, 0xdd, 0xdd], [255, 255, 255]), box, cand('input'));
    expect(Math.max(...m.sideRatios)).toBeCloseTo(1.36, 2);
    expect(m.fillRatio).toBeCloseTo(1, 5);
  });

  it('measures a #767676 border as 4.5:1', () => {
    const m = measureBoundary(field([0x76, 0x76, 0x76], [255, 255, 255]), box, cand('input'));
    expect(Math.min(...m.sideRatios)).toBeGreaterThan(4.5);
  });

  it('credits an underline-only field on its one bordered side', () => {
    const img = field([0x59, 0x59, 0x59], [255, 255, 255], 2, { bottom: true });
    const c = { ...cand('input'), borders: { top: 0, right: 0, bottom: 2, left: 0 } };
    const m = measureBoundary(img, box, c);
    expect(Math.max(...m.sideRatios)).toBeGreaterThan(3);
    expect(Math.min(...m.sideRatios)).toBeCloseTo(1, 5);
  });

  it('credits a strong fill without a border', () => {
    const img = field([0x1c, 0x3d, 0x5a], [0x1c, 0x3d, 0x5a], 0, {});
    const m = measureBoundary(img, box, cand('input', 0));
    expect(m.fillRatio).toBeGreaterThan(3);
  });

  it('measures the icon of an icon-only button', () => {
    const img = field([255, 255, 255], [255, 255, 255], 0, {}, [0x33, 0x33, 0x33]);
    const m = measureBoundary(img, box, cand('icon-button', 0));
    expect(m.iconRatio).toBeGreaterThan(3);
  });

  it('lists every side as measured when the whole control is in the image', () => {
    const m = measureBoundary(field([0xdd, 0xdd, 0xdd], [255, 255, 255]), box, cand('input'));
    expect(m.measured).toEqual(['top', 'right', 'bottom', 'left']);
  });

  it('measures only the sides in the image when the control runs past it (#103)', () => {
    // Taller than the screen: its top and bottom are outside the capture.
    const tall = { x: 4, y: -40, width: 40, height: 100 };
    const m = measureBoundary(field([0xdd, 0xdd, 0xdd], [255, 255, 255]), tall, cand('input'));
    expect(m.measured).toEqual(['right', 'left']);
    expect(m.sideRatios).toHaveLength(2);
  });

  it('reads the icon only inside the image', () => {
    // A blank button running past the bottom of the capture: pixels beyond the image must not
    // count as a dark icon.
    const img = field([255, 255, 255], [255, 255, 255], 0, {});
    const past = { x: 4, y: 4, width: 40, height: 60 };
    const m = measureBoundary(img, past, cand('icon-button', 0));
    expect(m.iconRatio).toBeCloseTo(1, 5);
  });
});

describe('unmeasuredSidesMatch (#103)', () => {
  const all = ['top', 'right', 'bottom', 'left'] as const;
  const sides = ['right', 'left'] as const;

  it('accepts a control measured on every side', () => {
    expect(unmeasuredSidesMatch(cand('input'), all)).toBe(true);
  });

  it('judges off-screen sides by visible sides with the same border', () => {
    expect(unmeasuredSidesMatch(cand('input'), sides)).toBe(true);
  });

  it('does not judge an off-screen side that differs from every visible one', () => {
    // A strong underline below the screen is the field's cue: the faint sides can't speak for it.
    const underline = {
      ...cand('input'),
      borderColors: { top: '#ddd', right: '#ddd', bottom: '#595959', left: '#ddd' },
    };
    expect(unmeasuredSidesMatch(underline, sides)).toBe(false);
    const thicker = { ...cand('input'), borders: { top: 1, right: 1, bottom: 3, left: 1 } };
    expect(unmeasuredSidesMatch(thicker, sides)).toBe(false);
  });

  it('does not judge off-screen sides of a control with a box shadow, or with no side measured', () => {
    expect(unmeasuredSidesMatch({ ...cand('input'), shadow: true }, sides)).toBe(false);
    expect(unmeasuredSidesMatch({ ...cand('input'), shadow: true }, all)).toBe(true);
    expect(unmeasuredSidesMatch(cand('input'), [])).toBe(false);
  });
});

describe('isVerifiedPass (ADR 0003)', () => {
  const text = { x: 10, y: 10, width: 200, height: 40 };
  const good = { samples: 600, median: 8, p10: 6, worst: 5 };

  it('accepts a measurement that covers the whole text with enough glyph pixels', () => {
    expect(isVerifiedPass(good, { x: 8, y: 8, width: 204, height: 44 }, text)).toBe(true);
  });

  it('rejects partial screenshots (long text sampled from the top) and thin samples', () => {
    expect(isVerifiedPass(good, { x: 8, y: 8, width: 204, height: 20 }, text)).toBe(false);
    expect(isVerifiedPass(good, { x: 40, y: 8, width: 204, height: 44 }, text)).toBe(false);
    expect(
      isVerifiedPass({ ...good, samples: 12 }, { x: 8, y: 8, width: 204, height: 44 }, text),
    ).toBe(false);
    expect(isVerifiedPass(undefined, { x: 8, y: 8, width: 204, height: 44 }, text)).toBe(false);
  });
});

describe('viewportClip', () => {
  const viewport = { x: 0, y: 0, width: 320, height: 256 };

  it('pads a box that is fully on screen, in viewport coordinates', () => {
    expect(viewportClip({ x: 37, y: 140.6, width: 246, height: 44 }, 4, viewport)).toEqual({
      x: 33,
      y: 136,
      width: 254,
      height: 53,
    });
  });

  it('stops the padding at the viewport edges', () => {
    expect(viewportClip({ x: 0, y: 250, width: 320, height: 6 }, 4, viewport)).toEqual({
      x: 0,
      y: 246,
      width: 320,
      height: 10,
    });
  });

  it('keeps only the part that is on screen (#103)', () => {
    // Taller than the viewport: its top and bottom are cut off, its sides stay.
    expect(viewportClip({ x: 37, y: -300, width: 246, height: 900 }, 4, viewport)).toEqual({
      x: 33,
      y: 0,
      width: 254,
      height: 256,
    });
  });

  it('cuts at the edges of a dialog that scrolls, not only the viewport', () => {
    const dialog = { x: 20, y: 30.5, width: 280, height: 180 };
    expect(viewportClip({ x: 37, y: 100, width: 246, height: 300 }, 4, dialog)).toEqual({
      x: 33,
      y: 96,
      width: 254,
      height: 114,
    });
  });

  it('returns undefined when the box is off screen', () => {
    expect(viewportClip({ x: 37, y: -158, width: 246, height: 44 }, 4, viewport)).toBeUndefined();
    expect(viewportClip({ x: 400, y: 10, width: 40, height: 20 }, 4, viewport)).toBeUndefined();
  });
});

describe('clampClip', () => {
  const viewport = { width: 1280, height: 800 };
  const max = { width: 1200, height: 300 };

  it('pads the text box and keeps it inside the viewport', () => {
    expect(clampClip({ x: 10.4, y: 20.6, width: 100, height: 18 }, 2, viewport)).toEqual({
      x: 8,
      y: 18,
      width: 105,
      height: 23,
    });
    expect(clampClip({ x: 1270, y: 790, width: 40, height: 40 }, 2, viewport)).toEqual({
      x: 1268,
      y: 788,
      width: 12,
      height: 12,
    });
  });

  it('samples long text from the top, up to the largest region', () => {
    expect(clampClip({ x: 0, y: 0, width: 1280, height: 700 }, 2, viewport, max)).toEqual({
      x: 0,
      y: 0,
      width: 1200,
      height: 300,
    });
  });

  it('cuts text in a frame to the part of the viewport the frame shows (#188)', () => {
    const frame = { x: 100.5, y: 200, width: 300, height: 100 };
    // The text runs past the frame's right and bottom edges: only the part seen is captured.
    expect(clampClip({ x: 110, y: 280, width: 400, height: 40 }, 2, viewport, max, frame)).toEqual({
      x: 108,
      y: 278,
      width: 292,
      height: 22,
    });
    // Padding stops at the frame's edge, where the page around the frame starts.
    expect(clampClip({ x: 100.5, y: 200, width: 50, height: 20 }, 2, viewport, max, frame)).toEqual(
      { x: 101, y: 200, width: 52, height: 22 },
    );
  });

  it('is undefined when the text is outside the frame it is in', () => {
    const frame = { x: 100, y: 200, width: 300, height: 100 };
    expect(clampClip({ x: 110, y: 400, width: 100, height: 20 }, 2, viewport, max, frame)).toBe(
      undefined,
    );
  });
});

describe('checkNonTextContrast scroll restore', () => {
  it('reports the screenshot error, not a failed scroll restore after it', async () => {
    // page.evaluate answers in call order; once they run out, every call fails like a restore
    // on a page that has gone away.
    const answers: unknown[] = [
      undefined, // saveScroll
      [
        {
          id: 1,
          selector: '#bio',
          box: { x: 10, y: 10, width: 40, height: 900 },
          kind: 'input',
          borders: { top: 1, right: 1, bottom: 1, left: 1 },
          borderColors: { top: '#ddd', right: '#ddd', bottom: '#ddd', left: '#ddd' },
          shadow: false,
        } satisfies NonTextCandidate,
      ],
      false, // blurIfFocused
      {
        box: { x: 10, y: -200, width: 40, height: 900 },
        bounds: { x: 0, y: 0, width: 800, height: 600 },
      },
    ];
    const ctx = {
      url: 'https://a.test/',
      state: 'default',
      viewport: { name: 'desktop' },
      log: { debug: () => undefined, warn: () => undefined },
      page: {
        evaluate: async () => {
          if (answers.length) return answers.shift();
          throw new Error('restore failed');
        },
        screenshot: async () => {
          throw new Error('screenshot failed');
        },
      },
    } as unknown as PageContext;
    const run = new VisualRun(ctx, parseVisualConfig(undefined), Date.now() + 60_000);
    await expect(checkNonTextContrast(run)).rejects.toThrow('screenshot failed');
  });
});

describe('contrastGaps (ADR 0026, #188)', () => {
  const rules = ['visual/contrast-over-background', 'visual/symbol-contrast'];

  it('reports nothing when every candidate was handed over and measured', () => {
    expect(contrastGaps({ truncated: false, unmeasured: 0 }, 0)).toEqual([]);
  });

  it('reports the cap for every text rule when candidates were left over', () => {
    expect(contrastGaps({ truncated: true, unmeasured: 0 }, 0)).toEqual(
      [...rules, 'visual/placeholder-contrast', 'visual/generated-text-contrast'].map((ruleId) => ({
        reason: 'cap',
        ruleId,
      })),
    );
  });

  it('reports outlined text, fills over clipped backgrounds and unreadable colors as incomplete', () => {
    const incomplete = rules.map((ruleId) => ({ reason: 'incomplete', ruleId }));
    expect(contrastGaps({ truncated: false, unmeasured: 2 }, 0)).toEqual(incomplete);
    expect(contrastGaps({ truncated: false, unmeasured: 0 }, 1)).toEqual(incomplete);
  });

  it('reports both reasons when both happened', () => {
    expect(contrastGaps({ truncated: true, unmeasured: 1 }, 0).map((g) => g.reason)).toEqual([
      'incomplete',
      'incomplete',
      'cap',
      'cap',
      'cap',
      'cap',
    ]);
  });
});

describe('suggestionFor (#188)', () => {
  const white = { r: 255, g: 255, b: 255, a: 1 };
  const gray = { r: 26, g: 26, b: 26, a: 1 };

  it('suggests a color at the element opacity when one works', () => {
    const s = suggestionFor(
      { opacity: 1 },
      { fg: { r: 190, g: 190, b: 190, a: 1 }, backgrounds: [white] },
      4.5,
    );
    expect(s?.withoutOpacity).toBeUndefined();
    expect(s?.direction).toBe('darker');
  });

  it('suggests a color without the opacity when the element is faded too far', () => {
    const s = suggestionFor({ opacity: 0.2 }, { fg: gray, backgrounds: [white] }, 4.5);
    expect(s?.withoutOpacity).toBe(0.2);
  });

  it('suggests nothing for gradient text, which has no one color', () => {
    expect(suggestionFor({ opacity: 1 }, { backgrounds: [white] }, 4.5)).toBeUndefined();
  });
});
