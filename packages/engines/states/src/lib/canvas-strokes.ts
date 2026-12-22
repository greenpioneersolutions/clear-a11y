/** One way a script drew lines on a canvas: the stroke colour, dash pattern and width. */
export interface CanvasStroke {
  /** The stroke colour as `rgb()` or `rgba()`; '' for a gradient or a pattern. */
  color: string;
  /** The dash pattern (`getLineDash()`), empty for a solid line. */
  dash: number[];
  /** The line width in canvas units. */
  width: number;
}

export interface CanvasStrokeRecorder {
  /** The distinct line styles the page stroked on the canvas, in order (at most 100). */
  strokes(canvas: Element): CanvasStroke[];
}

declare global {
  interface Window {
    __clearA11yCanvasStrokes?: CanvasStrokeRecorder;
  }
}

/**
 * Canvas line-style recorder, for states/chart-color-only. Installed with `page.addInitScript`
 * before the page's scripts run, it wraps `CanvasRenderingContext2D.prototype.stroke` and
 * `strokeRect` and remembers, per canvas, each distinct stroke colour, dash pattern
 * (`setLineDash`) and line width the page drew with. A canvas is a bitmap: this is the only way to
 * know whether two series differ by more than colour. The page's drawing is unchanged. At most 100
 * distinct styles per canvas (an animated chart redraws the same lines each frame).
 * Self-contained: runs in the page.
 */
export function installCanvasStrokeRecorder(): void {
  if (window.__clearA11yCanvasStrokes) return;
  const drawn = new WeakMap<HTMLCanvasElement, CanvasStroke[]>();
  const round = (n: number) => Math.round(n * 10) / 10;
  // The canvas reports an opaque colour as #rrggbb and a translucent one as rgba().
  const rgb = (style: unknown): string => {
    if (typeof style !== 'string') return '';
    if (style.length === 7 && style[0] === '#') {
      const n = parseInt(style.slice(1), 16);
      if (Number.isFinite(n)) return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
    }
    return style.slice(0, 60);
  };
  const proto = window.CanvasRenderingContext2D?.prototype;
  if (proto) {
    for (const method of ['stroke', 'strokeRect'] as const) {
      const original = proto[method] as (
        this: CanvasRenderingContext2D,
        ...args: unknown[]
      ) => void;
      Object.defineProperty(proto, method, {
        configurable: true,
        writable: true,
        value: function (this: CanvasRenderingContext2D, ...args: unknown[]) {
          try {
            const list = drawn.get(this.canvas) ?? [];
            if (list.length < 100) {
              const stroke: CanvasStroke = {
                color: rgb(this.strokeStyle),
                dash: this.getLineDash().slice(0, 8).map(round),
                width: round(this.lineWidth),
              };
              const same = (s: CanvasStroke) =>
                s.color === stroke.color &&
                s.width === stroke.width &&
                s.dash.join(',') === stroke.dash.join(',');
              if (!list.some(same)) {
                list.push(stroke);
                drawn.set(this.canvas, list);
              }
            }
          } catch {
            // Recording must never break the page's drawing.
          }
          return original.apply(this, args);
        },
      });
    }
  }
  Object.defineProperty(window, '__clearA11yCanvasStrokes', {
    configurable: true,
    value: {
      strokes: (el: Element) =>
        el instanceof HTMLCanvasElement ? (drawn.get(el) ?? []).map((s) => ({ ...s })) : [],
    } satisfies CanvasStrokeRecorder,
  });
}

/** A line is drawn this many times wider than another: a thick and a thin line, a cue. */
const WIDTH_RATIO = 2;

/** Pure: the dash pattern as a key; a pattern of zeros (or none) is a solid line. */
export function dashKey(dash: readonly number[]): string {
  return dash.some((n) => n > 0) ? dash.join(',') : 'solid';
}

/**
 * Pure: two strokes look alike apart from colour: the same dash pattern, and widths less than
 * twice apart.
 */
export function sameLineStyle(a: CanvasStroke, b: CanvasStroke): boolean {
  if (dashKey(a.dash) !== dashKey(b.dash)) return false;
  const [thin, thick] = a.width <= b.width ? [a.width, b.width] : [b.width, a.width];
  return thin > 0 ? thick / thin < WIDTH_RATIO : thick === thin;
}

/**
 * Pure: the series in colours `a` and `b` are told apart by their line style (G111): the page
 * stroked both colours (matched with `same`), and no line in one colour looks like a line in the
 * other (`sameLineStyle`). A series drawn partly solid and partly dashed shares the solid style
 * with a solid series, so the two are not told apart. Unknown (false) when either colour was
 * never stroked: a bar or a filled area, or a chart drawn before the recorder was installed.
 */
export function linesTellApart(
  a: string,
  b: string,
  strokes: readonly CanvasStroke[],
  same: (x: string, y: string) => boolean,
): boolean {
  const of = (c: string) => strokes.filter((s) => s.color && same(s.color, c));
  const sa = of(a);
  const sb = of(b);
  if (sa.length === 0 || sb.length === 0) return false;
  return !sa.some((x) => sb.some((y) => sameLineStyle(x, y)));
}
