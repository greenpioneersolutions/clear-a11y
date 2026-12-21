import { dashKey, linesTellApart, sameLineStyle, type CanvasStroke } from './canvas-strokes.js';

const stroke = (color: string, dash: number[] = [], width = 3): CanvasStroke => ({
  color,
  dash,
  width,
});
const same = (a: string, b: string) => a === b;

describe('canvas line styles (states/chart-color-only, #200)', () => {
  it('keys a dash pattern, with no pattern or zeros as solid', () => {
    expect(dashKey([])).toBe('solid');
    expect(dashKey([0, 0])).toBe('solid');
    expect(dashKey([8, 4])).toBe('8,4');
  });

  it('compares dash patterns and widths', () => {
    expect(sameLineStyle(stroke('a'), stroke('b'))).toBe(true);
    expect(sameLineStyle(stroke('a'), stroke('b', [8, 4]))).toBe(false);
    expect(sameLineStyle(stroke('a', [8, 4]), stroke('b', [2, 3]))).toBe(false);
    expect(sameLineStyle(stroke('a', [], 2), stroke('b', [], 3))).toBe(true);
    expect(sameLineStyle(stroke('a', [], 1.5), stroke('b', [], 3))).toBe(false);
    expect(sameLineStyle(stroke('a', [], 0), stroke('b', [], 0))).toBe(true);
  });

  it('tells two colours apart only when no line of one looks like a line of the other', () => {
    const strokes = [stroke('red'), stroke('green', [8, 4]), stroke('blue')];
    expect(linesTellApart('red', 'green', strokes, same)).toBe(true);
    expect(linesTellApart('red', 'blue', strokes, same)).toBe(false);
    // A red line drawn solid and dashed shares the solid style with blue.
    expect(linesTellApart('red', 'blue', [...strokes, stroke('red', [4, 4])], same)).toBe(false);
  });

  it('does not know when a colour was never stroked, or only with a gradient', () => {
    expect(linesTellApart('red', 'green', [stroke('red')], same)).toBe(false);
    expect(linesTellApart('red', 'green', [], same)).toBe(false);
    expect(linesTellApart('', 'green', [stroke(''), stroke('green', [8, 4])], same)).toBe(false);
  });
});
