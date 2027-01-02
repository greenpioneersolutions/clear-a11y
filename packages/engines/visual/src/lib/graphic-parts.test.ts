import {
  cssHex,
  type GraphicPart,
  isGuideShape,
  isLeftOutPart,
  MAX_GEOMETRY_LENGTH,
  namedAsChart,
  partGroups,
  pathAxisAligned,
  pointsAxisAligned,
  rasterParts,
} from './graphic-parts.js';
import type { RgbaImage } from './pixels.js';

type Rgb = [number, number, number];

/** A `w` x `h` image painted by `paint(x, y)`. */
const image = (w: number, h: number, paint: (x: number, y: number) => Rgb): RgbaImage => {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data.set([...paint(x, y), 255], (y * w + x) * 4);
  return { width: w, height: h, data };
};

let nextId = 1;
const part = (p: Partial<GraphicPart> & Pick<GraphicPart, 'tag'>): GraphicPart => ({
  id: nextId++,
  fill: '',
  stroke: '',
  hints: '',
  width: 100,
  height: 60,
  area: 0.05,
  ...p,
});

describe('pathAxisAligned (#562)', () => {
  it('is true for gridlines, axes and tick marks drawn with M, L, H, V and Z', () => {
    expect(pathAxisAligned('M40 80H460M40 160H460')).toBe(true);
    expect(pathAxisAligned('M0.5,6V0.5H300.5V6')).toBe(true);
    expect(pathAxisAligned('m10 10 h50 v20 h-50 z')).toBe(true);
    expect(pathAxisAligned('M 50 100 L 300 100 M 50 150 L 300 150')).toBe(true);
    expect(pathAxisAligned('M0 0L1e2 0')).toBe(true);
  });

  it('is false for sloped segments, curves and arcs', () => {
    expect(pathAxisAligned('M70 160L150 110L230 140')).toBe(false);
    expect(pathAxisAligned('M0 12c40-16 80 16 120 0')).toBe(false);
    expect(pathAxisAligned('M12 2a7 7 0 0 0-7 7')).toBe(false);
    expect(pathAxisAligned('M0 0H10L20 20Z')).toBe(false);
  });

  it('is false for empty, broken or overlong data', () => {
    expect(pathAxisAligned('')).toBe(false);
    expect(pathAxisAligned('M0 0')).toBe(false);
    expect(pathAxisAligned('M0')).toBe(false);
    expect(pathAxisAligned('10 20 H30')).toBe(false);
    expect(pathAxisAligned(`M0 0${'H10'.repeat(MAX_GEOMETRY_LENGTH)}`)).toBe(false);
  });

  it('reads long adversarial input in bounded time', () => {
    // Just under the limit, read once by hand (no regular expression, no backtracking): signs
    // with no digits, and one number too long to be finite.
    expect(pathAxisAligned(`M${'-'.repeat(3999)}`)).toBe(false);
    expect(pathAxisAligned(`M${'9'.repeat(3999)}`)).toBe(false);
    expect(pointsAxisAligned('1 '.repeat(2000), false)).toBe(true);
  });
});

describe('pointsAxisAligned (#562)', () => {
  it('is true for flat and upright runs', () => {
    expect(pointsAxisAligned('0,10 100,10', false)).toBe(true);
    expect(pointsAxisAligned('0 0 0 50 100 50', false)).toBe(true);
    expect(pointsAxisAligned('0,0 10,0 10,10 0,10', true)).toBe(true);
  });

  it('is false for a data series or a closed shape with a sloped side', () => {
    expect(pointsAxisAligned('70,160 150,110 230,140', false)).toBe(false);
    expect(pointsAxisAligned('0,0 10,0 10,10', true)).toBe(false);
  });

  it('is false for too few points, an odd count or junk', () => {
    expect(pointsAxisAligned('5,5', false)).toBe(false);
    expect(pointsAxisAligned('0,0 10', false)).toBe(false);
    expect(pointsAxisAligned('0,0 a,b', false)).toBe(false);
  });
});

describe('isGuideShape and isLeftOutPart (#562)', () => {
  it('treats straight horizontal and vertical lines and thin rects as guides', () => {
    expect(isGuideShape(part({ tag: 'line', line: [40, 200, 460, 200] }))).toBe(true);
    expect(isGuideShape(part({ tag: 'line', line: [40, 20, 40, 200] }))).toBe(true);
    expect(isGuideShape(part({ tag: 'line', line: [0, 0, 100, 60] }))).toBe(false);
    expect(isGuideShape(part({ tag: 'rect', width: 420, height: 1 }))).toBe(true);
    expect(isGuideShape(part({ tag: 'rect', width: 40, height: 150 }))).toBe(false);
    expect(isGuideShape(part({ tag: 'circle' }))).toBe(false);
    expect(isGuideShape(part({ tag: 'polyline', points: '70,160 150,110' }))).toBe(false);
  });

  it('leaves out shapes marked as grid, axis, tick or legend by a class or id', () => {
    expect(isLeftOutPart(part({ tag: 'polyline', points: '0,0 10,5', hints: 'grid-minor ' }))).toBe(
      true,
    );
    expect(isLeftOutPart(part({ tag: 'path', path: 'M0 0L5 5', hints: ' x-axis' }))).toBe(true);
    expect(isLeftOutPart(part({ tag: 'rect', hints: 'legend-swatch' }))).toBe(true);
    expect(isLeftOutPart(part({ tag: 'path', path: 'M0 0L5 5', hints: 'series-1' }))).toBe(false);
  });

  it('leaves out backgrounds, frames and large shaded areas, but not bars', () => {
    expect(isLeftOutPart(part({ tag: 'rect', fill: 'rgb(238, 242, 245)', area: 1 }))).toBe(true);
    expect(isLeftOutPart(part({ tag: 'path', path: 'M0 0L5 5', fill: 'red', area: 0.4 }))).toBe(
      true,
    );
    expect(
      isLeftOutPart(
        part({ tag: 'path', path: 'M0 0L5 5', fill: 'red', stroke: 'blue', area: 0.4 }),
      ),
    ).toBe(false);
    expect(isLeftOutPart(part({ tag: 'rect', fill: 'red', area: 0.04 }))).toBe(false);
  });
});

describe('partGroups (#562)', () => {
  const axis = (id: number) =>
    part({ id, tag: 'line', stroke: 'rgb(51, 51, 51)', line: [40, 200, 460, 200] });

  it('keeps a pale data line and leaves out the dark axis', () => {
    const line = part({
      id: 10,
      tag: 'polyline',
      stroke: 'rgb(166, 200, 232)',
      points: '70,160 150,110 230,140',
    });
    expect(partGroups([axis(1), axis(2), line])).toEqual([
      { key: 'rgb(166, 200, 232)', color: 'rgb(166, 200, 232)', kind: 'line', ids: [10] },
    ]);
  });

  it('groups shapes by the colours they are drawn in, with the legend swatch of a series', () => {
    const red = 'rgb(200, 30, 30)';
    const groups = partGroups([
      part({ id: 1, tag: 'polyline', stroke: red, points: '0,0 10,5' }),
      part({ id: 2, tag: 'circle', fill: red }),
      part({ id: 3, tag: 'rect', fill: 'rgb(110, 60, 160)' }),
      part({ id: 4, tag: 'rect', fill: 'rgb(110, 60, 160)' }),
    ]);
    expect(groups).toEqual([
      { key: red, color: red, kind: 'line', ids: [1, 2] },
      { key: 'rgb(110, 60, 160)', color: 'rgb(110, 60, 160)', kind: 'bars', ids: [3, 4] },
    ]);
  });

  it('keeps shapes with a fill and a stroke apart from shapes with only that fill', () => {
    const groups = partGroups([
      part({ id: 1, tag: 'rect', fill: 'white', stroke: 'black' }),
      part({ id: 2, tag: 'rect', fill: 'white' }),
    ]);
    expect(groups.map((g) => g.key)).toEqual(['white+black', 'white']);
    expect(groups[0]?.color).toBe('black');
  });

  it('names points and other shapes', () => {
    const groups = partGroups([
      part({ id: 1, tag: 'circle', fill: 'red' }),
      part({ id: 2, tag: 'polygon', fill: 'blue', points: '0,0 10,0 5,8' }),
    ]);
    expect(groups.map((g) => g.kind)).toEqual(['points', 'shapes']);
  });

  it('is empty for a graphic drawn in one colour: the whole measurement covers it', () => {
    expect(
      partGroups([part({ tag: 'circle', fill: 'red' }), part({ tag: 'rect', fill: 'red' })]),
    ).toEqual([]);
    expect(partGroups([])).toEqual([]);
  });

  it('is empty when only guides are drawn in other colours', () => {
    expect(
      partGroups([
        axis(1),
        part({ id: 2, tag: 'line', stroke: 'rgb(221, 221, 221)', line: [40, 50, 460, 50] }),
      ]),
    ).toEqual([]);
  });
});

describe('cssHex', () => {
  it('gives #rrggbb for a computed colour, nothing for a pattern or transparent', () => {
    expect(cssHex('rgb(166, 200, 232)')).toBe('#a6c8e8');
    expect(cssHex('url("#hatch")')).toBeUndefined();
    expect(cssHex('transparent')).toBeUndefined();
  });
});

describe('rasterParts (#562)', () => {
  const W = 200;
  const H = 100;
  const white: Rgb = [255, 255, 255];
  const dark: Rgb = [51, 51, 51];
  const pale: Rgb = [166, 200, 232];
  const blue: Rgb = [26, 95, 180];
  /** A sloped 3 px line from (20, 80) to (180, 20). */
  const onLine = (x: number, y: number) => {
    if (x < 20 || x > 180) return false;
    const cy = 80 - ((x - 20) * 60) / 160;
    return Math.abs(y - cy) <= 1.5;
  };
  /** Dark axes: column 10 and row 90, full length. */
  const onAxis = (x: number, y: number) => (x === 10 && y <= 90) || (y === 90 && x >= 10);

  it('finds a pale data line next to dark axes, and leaves the axes out as guides', () => {
    const img = image(W, H, (x, y) => (onAxis(x, y) ? dark : onLine(x, y) ? pale : white));
    const r = rasterParts(img);
    expect(r?.background).toMatchObject({ r: 255, g: 255, b: 255 });
    expect(r?.parts).toHaveLength(1);
    expect(r?.parts[0]?.hex).toBe('#a6c8e8');
    expect(r?.parts[0]?.ratio).toBeCloseTo(1.74, 1);
  });

  it('leaves out pale gridlines that run the full width', () => {
    const img = image(W, H, (x, y) =>
      onAxis(x, y) ? dark : onLine(x, y) ? blue : y % 20 === 0 ? [224, 224, 224] : white,
    );
    const r = rasterParts(img);
    expect(r?.parts.map((p) => p.hex)).toEqual(['#1a5fb4']);
  });

  it('leaves out the soft edges of a dark line', () => {
    // A blue core with a lighter blend on each side: the blend touches the stronger core.
    const img = image(W, H, (x, y) => {
      if (x < 20 || x > 180) return white;
      const cy = 80 - ((x - 20) * 60) / 160;
      const d = Math.abs(y - cy);
      if (d <= 1.5) return blue;
      if (d <= 2.5) return [140, 175, 218];
      return white;
    });
    const r = rasterParts(img);
    expect(r?.parts.map((p) => p.hex)).toEqual(['#1a5fb4']);
  });

  it('leaves out faint tints and colours with too few pixels', () => {
    const img = image(W, H, (x, y) =>
      y < 40 ? [250, 250, 250] : x === 100 && y === 60 ? [200, 200, 200] : white,
    );
    expect(rasterParts(img)?.parts).toEqual([]);
  });

  it('gives nothing for a tiny or a huge image', () => {
    expect(rasterParts(image(10, 10, () => white))).toBeUndefined();
    expect(rasterParts({ width: 2000, height: 1000, data: new Uint8Array(0) })).toBeUndefined();
  });
});

describe('namedAsChart (#562)', () => {
  it('finds chart and graph as whole words', () => {
    expect(namedAsChart('Sales by quarter, 2025: bar chart')).toBe(true);
    expect(namedAsChart('Line graph of visits')).toBe(true);
    expect(namedAsChart('Charts: refunds per month')).toBe(true);
  });

  it('does not match photograph, graphic, paragraph or chartreuse', () => {
    expect(namedAsChart('A photograph of the team')).toBe(false);
    expect(namedAsChart('Infographic')).toBe(false);
    expect(namedAsChart('A chartreuse jacket')).toBe(false);
    expect(namedAsChart('')).toBe(false);
  });

  it('reads only a bounded part of a long name', () => {
    expect(namedAsChart(`${'a'.repeat(100_000)} chart`)).toBe(false);
  });
});
