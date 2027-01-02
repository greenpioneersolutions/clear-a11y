import { contrastRatio, parseCssColor, type Rgba } from './color.js';
import type { RgbaImage } from './pixels.js';

/**
 * Pure helpers for measuring the parts of an informative graphic one by one (#194 item 4, #562):
 * a chart whose dark axis reaches 3:1 can still draw its data in a pale line. Which parts count is
 * decided here, apart from the browser I/O in `graphic-contrast.ts`, so it unit-tests on plain data
 * and synthetic images. The decision is recorded in docs/decisions/2027-01-02-graphic-parts.md.
 */

/** The SVG shapes that can be a part of a chart. */
export type PartTag = 'path' | 'line' | 'polyline' | 'polygon' | 'circle' | 'ellipse' | 'rect';

/** One drawn SVG shape inside a graphic, as the page probe reads it. */
export interface GraphicPart {
  /** Probe id, so the shape can be hidden for its shot. */
  id: number;
  tag: PartTag;
  /** Computed `fill` when the shape has a visible fill, else ''. */
  fill: string;
  /** Computed `stroke` when the shape has a visible stroke, else ''. */
  stroke: string;
  /** `class` and `id` of the shape and of its ancestors inside the graphic, lower case, cut. */
  hints: string;
  /** `d` of a path (cut just past `MAX_GEOMETRY_LENGTH`, so a longer one reads as not straight). */
  path?: string;
  /** `points` of a polyline or polygon (cut the same way). */
  points?: string;
  /** x1, y1, x2, y2 of a line. */
  line?: [number, number, number, number];
  /** Its box on screen, CSS px. */
  width: number;
  height: number;
  /** Share of the graphic's box that its box covers, 0..1. */
  area: number;
}

/** What people see a group of parts as, for messages. */
export type PartKind = 'line' | 'points' | 'bars' | 'shapes';

/** Shapes drawn in the same colours: one part of the graphic, such as one data series. */
export interface PartGroup {
  /** The colours it is drawn in: its fill, its stroke, or both (`fill+stroke`). */
  key: string;
  /** The colour people see it in: the stroke when it has one, else the fill (CSS, computed). */
  color: string;
  kind: PartKind;
  ids: number[];
}

/** Longest path `d` or `points` list read; a longer one is never treated as straight lines. */
export const MAX_GEOMETRY_LENGTH = 4000;
/** Longest `hints` string read. */
const MAX_HINT_LENGTH = 300;
/**
 * Words in a class or id that mark chart furniture people don't need to read the data: the same
 * list engine-states uses to leave these out of chart series (states/chart-color-only).
 */
const GUIDE_WORDS = ['grid', 'axis', 'tick', 'domain', 'guide', 'legend', 'background', 'backdrop'];
/** A shape covering at least this share of the graphic is its background or frame. */
const BACKGROUND_AREA = 0.5;
/** A fill-only shape covering at least this share is a shaded area or a slice, not a mark. */
const LARGE_FILL_AREA = 0.25;
/** A rect no thicker than this (CSS px) is a rule drawn as a thin box. */
const THIN_RECT = 2;
/** Coordinates closer than this count as equal (a straight horizontal or vertical segment). */
const EPS = 0.01;

const isSep = (c: string | undefined) =>
  c === ' ' || c === ',' || c === '\n' || c === '\t' || c === '\r' || c === '\f';
const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';

/**
 * A tiny number reader for SVG path data and points lists, by hand: no regular expression runs on
 * page content (CodeQL `js/polynomial-redos`).
 */
class NumberReader {
  i = 0;
  constructor(readonly s: string) {}

  skip(): void {
    while (this.i < this.s.length && isSep(this.s[this.i])) this.i++;
  }

  done(): boolean {
    this.skip();
    return this.i >= this.s.length;
  }

  peek(): string | undefined {
    this.skip();
    return this.s[this.i];
  }

  /** The next number, or undefined (and no move) when there is none. */
  number(): number | undefined {
    this.skip();
    const { s } = this;
    const start = this.i;
    let i = start;
    if (s[i] === '+' || s[i] === '-') i++;
    let digits = false;
    while (isDigit(s[i])) {
      digits = true;
      i++;
    }
    if (s[i] === '.') {
      i++;
      while (isDigit(s[i])) {
        digits = true;
        i++;
      }
    }
    if (!digits) return undefined;
    if (s[i] === 'e' || s[i] === 'E') {
      let j = i + 1;
      if (s[j] === '+' || s[j] === '-') j++;
      if (isDigit(s[j])) {
        while (isDigit(s[j])) j++;
        i = j;
      }
    }
    this.i = i;
    const n = Number(s.slice(start, i));
    return Number.isFinite(n) ? n : undefined;
  }
}

/**
 * Pure: true when SVG path data draws only straight horizontal and vertical segments (gridlines,
 * axes, tick marks, a frame): only `M`, `L`, `H`, `V` and `Z` commands, each line segment flat or
 * upright. Curves and arcs, a sloped segment, data longer than `MAX_GEOMETRY_LENGTH` or data that
 * doesn't parse are false, as is a path with no segment.
 */
export function pathAxisAligned(d: string): boolean {
  if (d.length > MAX_GEOMETRY_LENGTH) return false;
  const r = new NumberReader(d);
  let cmd = '';
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let segments = 0;
  const straight = (nx: number, ny: number) => Math.abs(nx - x) < EPS || Math.abs(ny - y) < EPS;
  while (!r.done()) {
    const c = r.peek() ?? '';
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')) {
      r.i++;
      cmd = c;
      if (c === 'Z' || c === 'z') {
        if (!straight(sx, sy)) return false;
        if (x !== sx || y !== sy) segments++;
        x = sx;
        y = sy;
        cmd = '';
      }
      continue;
    }
    switch (cmd) {
      case 'M':
      case 'm': {
        const a = r.number();
        const b = r.number();
        if (a === undefined || b === undefined) return false;
        x = cmd === 'm' ? x + a : a;
        y = cmd === 'm' ? y + b : b;
        sx = x;
        sy = y;
        // Pairs after a moveto are linetos.
        cmd = cmd === 'm' ? 'l' : 'L';
        break;
      }
      case 'L':
      case 'l': {
        const a = r.number();
        const b = r.number();
        if (a === undefined || b === undefined) return false;
        const nx = cmd === 'l' ? x + a : a;
        const ny = cmd === 'l' ? y + b : b;
        if (!straight(nx, ny)) return false;
        x = nx;
        y = ny;
        segments++;
        break;
      }
      case 'H':
      case 'h': {
        const a = r.number();
        if (a === undefined) return false;
        x = cmd === 'h' ? x + a : a;
        segments++;
        break;
      }
      case 'V':
      case 'v': {
        const a = r.number();
        if (a === undefined) return false;
        y = cmd === 'v' ? y + a : a;
        segments++;
        break;
      }
      default:
        // A curve, an arc, or numbers with no command.
        return false;
    }
  }
  return segments > 0;
}

/**
 * Pure: true when a polyline's or polygon's points make only straight horizontal and vertical
 * segments (the closing segment too, for a polygon). Fewer than two points, an odd count, or a
 * list longer than `MAX_GEOMETRY_LENGTH` is false.
 */
export function pointsAxisAligned(points: string, closed: boolean): boolean {
  if (points.length > MAX_GEOMETRY_LENGTH) return false;
  const r = new NumberReader(points);
  const xy: number[] = [];
  while (!r.done()) {
    const n = r.number();
    if (n === undefined) return false;
    xy.push(n);
  }
  if (xy.length < 4 || xy.length % 2) return false;
  const count = xy.length / 2;
  const at = (i: number): [number, number] => [xy[2 * i] ?? 0, xy[2 * i + 1] ?? 0];
  for (let i = 1; i < count + (closed ? 1 : 0); i++) {
    const [ax, ay] = at(i - 1);
    const [bx, by] = at(i % count);
    if (Math.abs(ax - bx) >= EPS && Math.abs(ay - by) >= EPS) return false;
  }
  return true;
}

/**
 * Pure: true when a shape is a guide rather than a mark: a straight horizontal or vertical line
 * (a `line`, or a path, polyline or polygon of such segments) or a rect at most 2 px thick. Those
 * are gridlines, axes, tick marks and frames. Circles and ellipses never are.
 */
export function isGuideShape(p: GraphicPart): boolean {
  switch (p.tag) {
    case 'line': {
      const [x1, y1, x2, y2] = p.line ?? [0, 0, 1, 1];
      return Math.abs(x1 - x2) < EPS || Math.abs(y1 - y2) < EPS;
    }
    case 'path':
      return pathAxisAligned(p.path ?? '');
    case 'polyline':
    case 'polygon':
      return pointsAxisAligned(p.points ?? '', p.tag === 'polygon');
    case 'rect':
      return Math.min(p.width, p.height) <= THIN_RECT;
    default:
      return false;
  }
}

/**
 * Pure: true when a shape is left out of the part measurement because people don't need it to
 * read the content, or because it is what the parts sit on: its class or id (or an ancestor's
 * inside the graphic) says grid, axis, tick, domain, guide, legend, background or backdrop; it
 * covers half the graphic or more (a background or frame); it is a fill-only shape covering a
 * quarter or more (a shaded area under a line, a pie slice); or it is a guide (`isGuideShape`).
 */
export function isLeftOutPart(p: GraphicPart): boolean {
  const hints = p.hints.slice(0, MAX_HINT_LENGTH).toLowerCase();
  if (GUIDE_WORDS.some((w) => hints.includes(w))) return true;
  if (p.area >= BACKGROUND_AREA) return true;
  if (p.fill && !p.stroke && p.area >= LARGE_FILL_AREA) return true;
  return isGuideShape(p);
}

const paintKey = (p: GraphicPart): string =>
  p.fill && p.stroke && p.fill !== p.stroke ? `${p.fill}+${p.stroke}` : p.stroke || p.fill;

const lineLike = (p: GraphicPart) =>
  p.tag === 'line' || p.tag === 'polyline' || (p.tag === 'path' && !p.fill);

function kindOf(parts: readonly GraphicPart[]): PartKind {
  if (parts.some(lineLike)) return 'line';
  if (parts.every((p) => p.tag === 'circle' || p.tag === 'ellipse')) return 'points';
  if (parts.every((p) => p.tag === 'rect')) return 'bars';
  return 'shapes';
}

/**
 * Pure: the parts of an SVG graphic to measure one by one. Shapes drawn in the same colours are one
 * part (a data series with its points and its legend swatch, or the bars of one series), in the
 * order they first appear. Shapes people don't need are left out first (`isLeftOutPart`). Empty
 * when the graphic is drawn in fewer than two colours: then the whole-graphic measurement already
 * is the part measurement.
 */
export function partGroups(parts: readonly GraphicPart[]): PartGroup[] {
  const keys = new Set(parts.map(paintKey).filter(Boolean));
  if (keys.size < 2) return [];
  const groups = new Map<string, GraphicPart[]>();
  for (const p of parts) {
    const key = paintKey(p);
    if (!key || isLeftOutPart(p)) continue;
    const list = groups.get(key);
    if (list) list.push(p);
    else groups.set(key, [p]);
  }
  return [...groups.entries()].map(([key, list]) => {
    const first = list[0] as GraphicPart;
    return {
      key,
      color: first.stroke || first.fill,
      kind: kindOf(list),
      ids: list.map((p) => p.id),
    };
  });
}

const hex2 = (v: number) =>
  Math.max(0, Math.min(255, Math.round(v)))
    .toString(16)
    .padStart(2, '0');
/** `#rrggbb` of a color. */
export const toHex = (c: Pick<Rgba, 'r' | 'g' | 'b'>): string =>
  `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;

/** Pure: `#rrggbb` of a computed CSS color, or undefined (a `url()` paint, an unknown form). */
export function cssHex(value: string): string | undefined {
  const c = parseCssColor(value);
  return c && c.a > 0 ? toHex(c) : undefined;
}

// --- Raster charts: parts read from the colours of the pixels ----------------------------------

/** One colour of a raster chart, which may be a part such as a data line. */
export interface RasterPart {
  /** `#rrggbb` of the colour's average pixel. */
  hex: string;
  color: Rgba;
  /** Pixels in this colour. */
  pixels: number;
  /** Contrast of the colour against the chart's background (its most common colour). */
  ratio: number;
}

/** What `rasterParts` reads from a chart's pixels. */
export interface RasterReading {
  /** The most common colour: the chart's background, which the parts sit on. */
  background: Rgba;
  /** The colours that count as parts, faintest first. */
  parts: RasterPart[];
}

/** Fewest pixels, and least share of the chart, a colour needs to count as a part. */
const MIN_RASTER_PART_PIXELS = 50;
const MIN_RASTER_PART_SHARE = 0.003;
/** Under this contrast with the background a colour is a tint or noise, not a drawn part. */
const MIN_RASTER_PART_RATIO = 1.1;
/** A colour with this share of its pixels touching a stronger colour is the soft edge of one. */
const EDGE_SHARE = 0.6;
/** A row (or column) where a colour covers this share of the width (or height) is a straight run. */
const RUN_SHARE = 0.2;
/** A colour with this share of its pixels in straight runs is a gridline, an axis, a frame or a band. */
const GUIDE_SHARE = 0.8;
/** Most colours checked as parts: the most common ones. */
const MAX_RASTER_COLORS = 16;
/** Largest chart read, in pixels: a larger one is skipped. */
const MAX_RASTER_PIXELS = 1_000_000;

/** Bucket of a channel: steps of 16, so anti-aliased shades fold into their colour. */
const step = (v: number) => Math.min(16, Math.round(v / 16));

/**
 * Pure: the parts of a raster chart (`<img>` or `<canvas>`), read from the colours of its pixels,
 * since a bitmap has no shapes to hide. The most common colour is the background. Another colour
 * is a part when it has at least 50 pixels and 0.3% of the chart, differs from the background
 * (1.1:1 or more), isn't the soft edge of a stronger colour (60% of its pixels touch one), and
 * isn't mostly straight full runs (80% of its pixels in rows or columns it covers a fifth of): those
 * are gridlines, axes, frames and bands, which also leaves out tall bars. At most the 16 most
 * common colours are checked. Undefined for an image under 400 or over a million pixels.
 */
export function rasterParts(img: RgbaImage): RasterReading | undefined {
  const { width: w, height: h, data } = img;
  const total = w * h;
  if (total < 400 || total > MAX_RASTER_PIXELS) return undefined;
  const keyOf = new Int32Array(total);
  const stats = new Map<number, { count: number; r: number; g: number; b: number }>();
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const r = data[o] ?? 0;
    const g = data[o + 1] ?? 0;
    const b = data[o + 2] ?? 0;
    const key = step(r) * 289 + step(g) * 17 + step(b);
    keyOf[i] = key;
    const s = stats.get(key);
    if (s) {
      s.count++;
      s.r += r;
      s.g += g;
      s.b += b;
    } else stats.set(key, { count: 1, r, g, b });
  }
  let bgKey = -1;
  let bgCount = 0;
  for (const [key, s] of stats)
    if (s.count > bgCount) {
      bgKey = key;
      bgCount = s.count;
    }
  const avg = (key: number): Rgba => {
    const s = stats.get(key);
    return s
      ? { r: s.r / s.count, g: s.g / s.count, b: s.b / s.count, a: 1 }
      : { r: 0, g: 0, b: 0, a: 1 };
  };
  const background = avg(bgKey);
  const ratios = new Map<number, number>();
  const ratioOf = (key: number): number => {
    let v = ratios.get(key);
    if (v === undefined) {
      v = contrastRatio(avg(key), background);
      ratios.set(key, v);
    }
    return v;
  };
  const minPixels = Math.max(MIN_RASTER_PART_PIXELS, Math.ceil(total * MIN_RASTER_PART_SHARE));
  const candidates = [...stats.entries()]
    .filter(([key, s]) => key !== bgKey && s.count >= minPixels)
    .filter(([key]) => ratioOf(key) >= MIN_RASTER_PART_RATIO)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, MAX_RASTER_COLORS);
  const parts: RasterPart[] = [];
  for (const [key, s] of candidates) {
    const ratio = ratioOf(key);
    // A neighbour pixel in another colour that isn't the background and has more contrast.
    const stronger = (n: number): boolean => {
      const k = keyOf[n] ?? bgKey;
      return k !== key && k !== bgKey && ratioOf(k) > ratio;
    };
    let edge = 0;
    const rows = new Int32Array(h);
    const cols = new Int32Array(w);
    for (let i = 0; i < total; i++) {
      if (keyOf[i] !== key) continue;
      const x = i % w;
      const y = (i - x) / w;
      rows[y] = (rows[y] ?? 0) + 1;
      cols[x] = (cols[x] ?? 0) + 1;
      if (
        (x > 0 && stronger(i - 1)) ||
        (x < w - 1 && stronger(i + 1)) ||
        (y > 0 && stronger(i - w)) ||
        (y < h - 1 && stronger(i + w))
      )
        edge++;
    }
    if (edge >= EDGE_SHARE * s.count) continue;
    let inRuns = 0;
    for (let i = 0; i < total; i++) {
      if (keyOf[i] !== key) continue;
      const x = i % w;
      const y = (i - x) / w;
      if ((rows[y] ?? 0) >= RUN_SHARE * w || (cols[x] ?? 0) >= RUN_SHARE * h) inRuns++;
    }
    if (inRuns >= GUIDE_SHARE * s.count) continue;
    const color = avg(key);
    parts.push({ hex: toHex(color), color, pixels: s.count, ratio });
  }
  parts.sort((a, b) => a.ratio - b.ratio);
  return { background, parts };
}

/** Longest name read by `namedAsChart`. */
const MAX_NAME_LENGTH = 300;
const CHART_WORDS = new Set(['chart', 'charts', 'graph', 'graphs']);

/**
 * Pure: true when an accessible name calls the image a chart or a graph, as a whole word
 * ("Sales by quarter, bar chart", "Line graph of visits"; not "photograph" or "graphic"). Only then
 * is a raster `<img>` or `<canvas>` read part by part: other raster images are often photos.
 */
export function namedAsChart(name: string): boolean {
  let word = '';
  for (const ch of name.slice(0, MAX_NAME_LENGTH).toLowerCase() + ' ') {
    if (ch >= 'a' && ch <= 'z') word += ch;
    else {
      if (CHART_WORDS.has(word)) return true;
      word = '';
    }
  }
  return false;
}
