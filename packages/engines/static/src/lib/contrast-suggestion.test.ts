import { contrastRatio } from '@clear-a11y/core';
import {
  axeContrastData,
  contrastSuggestionData,
  contrastSuggestionFix,
  parseHex,
  parseRatio,
  rgbToOklab,
  suggestContrastColor,
  toHex,
} from './contrast-suggestion.js';

const pair = (fg: string, bg: string, threshold: number) =>
  suggestContrastColor({ fg: parseHex(fg)!, bg: parseHex(bg)!, threshold });

const hue = (hex: string) => {
  const [, a, b] = rgbToOklab(parseHex(hex)!);
  return Math.atan2(b, a);
};

describe('parseHex', () => {
  it('reads #rrggbb and #rgb, the forms axe writes', () => {
    expect(parseHex('#777777')).toEqual({ r: 119, g: 119, b: 119 });
    expect(parseHex('#FFF')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseHex(' #1a5fb4 ')).toEqual({ r: 26, g: 95, b: 180 });
  });

  it('skips colors with alpha and anything that is not a plain hex', () => {
    expect(parseHex('#77777780')).toBeUndefined();
    expect(parseHex('#7778')).toBeUndefined();
    expect(parseHex('rgba(0, 0, 0, 0.5)')).toBeUndefined();
    expect(parseHex('transparent')).toBeUndefined();
    expect(parseHex('#ggg')).toBeUndefined();
    expect(parseHex(undefined)).toBeUndefined();
    expect(parseHex(null)).toBeUndefined();
    expect(parseHex(119)).toBeUndefined();
  });

  it('round-trips through toHex', () => {
    expect(toHex(parseHex('#1a5fb4')!)).toBe('#1a5fb4');
    expect(toHex({ r: -3, g: 300, b: 15.6 })).toBe('#00ff10');
  });
});

describe('parseRatio', () => {
  it("reads axe's expectedContrastRatio", () => {
    expect(parseRatio('4.5:1')).toBe(4.5);
    expect(parseRatio('3:1')).toBe(3);
    expect(parseRatio('7:1')).toBe(7);
    expect(parseRatio(4.5)).toBe(4.5);
  });

  it('skips anything else', () => {
    expect(parseRatio('4.5')).toBeUndefined();
    expect(parseRatio('1:1')).toBeUndefined();
    expect(parseRatio('22:1')).toBeUndefined();
    expect(parseRatio('')).toBeUndefined();
    expect(parseRatio(undefined)).toBeUndefined();
    expect(parseRatio(Number.NaN)).toBeUndefined();
  });

  it('stays fast on a long adversarial string', () => {
    expect(parseRatio(`${'1'.repeat(50_000)}.${'1'.repeat(50_000)}:2`)).toBeUndefined();
  });
});

describe('axeContrastData', () => {
  const node = (data: Record<string, unknown>) =>
    ({ any: [{ id: 'color-contrast', data }], all: [], none: [] }) as never;

  it('reads both colors and the required ratio from the check data', () => {
    expect(
      axeContrastData(
        node({
          fgColor: '#777777',
          bgColor: '#ffffff',
          contrastRatio: 4.48,
          fontSize: '12.0pt (16px)',
          fontWeight: 'normal',
          messageKey: null,
          expectedContrastRatio: '4.5:1',
        }),
      ),
    ).toEqual({
      fg: { r: 119, g: 119, b: 119 },
      bg: { r: 255, g: 255, b: 255 },
      threshold: 4.5,
    });
  });

  it('skips a node without a color, a ratio, or with a text shadow in the calculation', () => {
    expect(axeContrastData(node({ fgColor: '#777777', expectedContrastRatio: '4.5:1' }))).toBe(
      undefined,
    );
    expect(axeContrastData(node({ fgColor: '#777777', bgColor: '#ffffff' }))).toBeUndefined();
    expect(
      axeContrastData(
        node({
          fgColor: '#777777',
          bgColor: '#ffffff',
          expectedContrastRatio: '4.5:1',
          shadowColor: '#eeeeee',
        }),
      ),
    ).toBeUndefined();
    expect(axeContrastData({ any: [], all: [], none: [] } as never)).toBeUndefined();
    expect(
      axeContrastData({ any: [{ id: 'x', data: null }], all: [], none: [] } as never),
    ).toBeUndefined();
  });
});

describe('suggestContrastColor', () => {
  it('#777 on white (4.48:1) needs 4.5:1: the nearest darker gray, #767676', () => {
    expect(pair('#777777', '#ffffff', 4.5)).toEqual({
      part: 'text',
      hex: '#767676',
      ratio: 4.54,
      direction: 'darker',
      from: '#777777',
      other: '#ffffff',
      threshold: 4.5,
    });
  });

  it('light gray fine print on white gets the same nearest gray', () => {
    expect(pair('#999999', '#ffffff', 4.5)?.hex).toBe('#767676');
    expect(pair('#b0b0b0', '#ffffff', 4.5)?.hex).toBe('#767676');
  });

  it('large text needs only 3:1', () => {
    expect(pair('#aaaaaa', '#ffffff', 3)).toMatchObject({
      part: 'text',
      hex: '#949494',
      ratio: 3.03,
      direction: 'darker',
    });
  });

  it('a dark background gets lighter text', () => {
    expect(pair('#555555', '#333333', 4.5)).toMatchObject({
      part: 'text',
      hex: '#9b9b9b',
      ratio: 4.54,
      direction: 'lighter',
    });
  });

  it('keeps the hue of a colored text', () => {
    const blue = pair('#1a5fb4', '#333333', 4.5)!;
    expect(blue).toMatchObject({ part: 'text', hex: '#589cf6', direction: 'lighter' });
    expect(Math.abs(hue(blue.hex) - hue('#1a5fb4'))).toBeLessThan(0.05);
    const orange = pair('#ff6600', '#ffffff', 4.5)!;
    expect(orange).toMatchObject({ part: 'text', hex: '#cb4f00', direction: 'darker' });
    expect(Math.abs(hue(orange.hex) - hue('#ff6600'))).toBeLessThan(0.05);
  });

  it('every suggestion is strictly above the threshold, as axe requires', () => {
    for (const [fg, bg, t] of [
      ['#777777', '#ffffff', 4.5],
      ['#ff6600', '#ffffff', 4.5],
      ['#555555', '#333333', 4.5],
      ['#1a5fb4', '#333333', 4.5],
      ['#ffffff', '#ff8800', 4.5],
      ['#aaaaaa', '#ffffff', 3],
      ['#00aa00', '#f0f0f0', 4.5],
      ['#ffcc00', '#ffffff', 3],
    ] as const) {
      const s = pair(fg, bg, t)!;
      expect(contrastRatio(parseHex(s.hex)!, parseHex(bg)!)).toBeGreaterThan(t);
    }
  });

  it('moves the background when no text color of that hue gets there', () => {
    // Black text on #666: even white text reaches only 5.7:1, under a custom 7:1.
    expect(pair('#000000', '#666666', 7)).toEqual({
      part: 'background',
      hex: '#959595',
      ratio: 7.01,
      direction: 'lighter',
      from: '#666666',
      other: '#000000',
      threshold: 7,
    });
    expect(pair('#ffffff', '#666666', 7)).toMatchObject({
      part: 'background',
      hex: '#595959',
      direction: 'darker',
    });
  });

  it('gives nothing when the pair is already above the threshold', () => {
    expect(pair('#767676', '#ffffff', 4.5)).toBeUndefined();
    expect(pair('#949494', '#ffffff', 3)).toBeUndefined();
  });

  it('gives nothing when neither color can get there', () => {
    expect(pair('#808080', '#767676', 7)).toBeUndefined();
    expect(pair('#777777', '#777777', 7)).toBeUndefined();
  });
});

describe('contrastSuggestionFix and contrastSuggestionData', () => {
  it('names the colors and the ratio reached, in the shape engine-visual uses', () => {
    const s = pair('#777777', '#ffffff', 4.5)!;
    expect(contrastSuggestionFix(s)).toBe(
      'Change the text color to one with a contrast ratio of at least 4.5:1 against its background (#ffffff). The nearest color with the same hue as the text color now (#777777) is #767676, darker: 4.54:1.',
    );
    expect(contrastSuggestionData(s)).toEqual({ suggestedColor: '#767676', suggestedRatio: 4.54 });
  });

  it('says so when it is the background that changes', () => {
    const s = pair('#000000', '#666666', 7)!;
    expect(contrastSuggestionFix(s)).toMatch(/change the background color instead/);
    expect(contrastSuggestionFix(s)).toContain('#959595');
    expect(contrastSuggestionData(s)).toEqual({
      suggestedColor: '#959595',
      suggestedRatio: 7.01,
      suggestedFor: 'background',
    });
  });
});
