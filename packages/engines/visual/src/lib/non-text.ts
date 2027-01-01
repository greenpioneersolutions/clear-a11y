import { contrastRatio, NON_TEXT_CONTRAST_THRESHOLD, parseCssColor, type Rgba } from './color.js';
import type { Box } from './geometry.js';
import { pixelAt, type RgbaImage } from './pixels.js';
import type { NonTextCandidate } from './probe.js';

/**
 * Pure helpers for SC 1.4.11 on custom checkboxes, radio buttons, switches and sliders (#194).
 * Kept apart from the browser I/O in `contrast.ts` so they unit-test on synthetic images.
 */

/**
 * Pure: the pixel range of one side of a box to sample, from `a` to `b`: its middle 60%, cut to
 * the part where the edge is straight. Rounded corners of radius `radius` bend away from the box's
 * edge, so a round radio button or the ends of a pill switch have no straight part: then only the
 * 3 pixels in the middle of the side, where the curve touches the box's edge.
 */
export function sideSpan(a: number, b: number, radius = 0): [number, number] {
  const lo = Math.max(Math.round(a + (b - a) * 0.2), Math.ceil(a + radius));
  const hi = Math.min(Math.round(a + (b - a) * 0.8), Math.floor(b - radius));
  if (lo <= hi) return [lo, hi];
  const mid = Math.round((a + b) / 2);
  return [mid - 1, mid + 1];
}

/** Longest computed `box-shadow` value read: anything longer is not a ring worth parsing. */
const MAX_SHADOW_LENGTH = 2000;
/** A ring's blur, in px, at most: a sharper edge is drawn like a border. */
const MAX_RING_BLUR = 1;

/** Pure: splits a CSS list on commas outside parentheses (colors have commas too). */
function splitTopLevel(value: string, sep: (ch: string) => boolean): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i] as string;
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && sep(ch)) {
      parts.push(value.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(value.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** A px length as the browser computes it (`2px`, `0`, `-1.5px`), else undefined. */
function pxLength(token: string): number | undefined {
  if (token === '0') return 0;
  if (!token.endsWith('px')) return undefined;
  const n = Number(token.slice(0, -2));
  return token.length > 2 && Number.isFinite(n) ? n : undefined;
}

/** The ring a computed `box-shadow` draws around a control's border box (`outerRing`). */
export interface OuterRing {
  /** Width in px, 0 when there is no ring. */
  width: number;
  /** The widest ring's color. */
  color?: Rgba;
}

/**
 * Pure (#194): the ring a computed `box-shadow` draws around a control's border box. A ring is an
 * outer shadow with no offset, little or no blur and a spread of 1px or more, in a color that is
 * not transparent (`box-shadow: 0 0 0 2px #555`): it is drawn like a border just outside the box,
 * so the boundary measurement reads it as one. Stacked rings (`0 0 0 2px white, 0 0 0 4px blue`)
 * give the widest. Inset shadows are inside the box, where the border samples already look; offset
 * or soft shadows are not rings.
 */
export function outerRing(boxShadow: string | undefined): OuterRing {
  if (!boxShadow || boxShadow === 'none' || boxShadow.length > MAX_SHADOW_LENGTH)
    return { width: 0 };
  let ring: OuterRing = { width: 0 };
  for (const shadow of splitTopLevel(boxShadow, (ch) => ch === ',')) {
    const tokens = splitTopLevel(shadow, (ch) => ch === ' ' || ch === '\t' || ch === '\n');
    if (tokens.includes('inset')) continue;
    const lengths: number[] = [];
    const color: string[] = [];
    for (const t of tokens) {
      const n = pxLength(t);
      if (n === undefined) color.push(t);
      else lengths.push(n);
    }
    if (lengths.length < 2 || lengths.length > 4) continue;
    const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
    if (x !== 0 || y !== 0 || blur > MAX_RING_BLUR || spread < 1) continue;
    const parsed = parseCssColor(color.join(' '));
    if (!parsed || parsed.a <= 0) continue;
    if (spread > ring.width) ring = { width: spread, color: parsed };
  }
  return ring;
}

/** Pure (#194): the width in px of the ring a computed `box-shadow` draws (`outerRing`), or 0. */
export function outerRingWidth(boxShadow: string | undefined): number {
  return outerRing(boxShadow).width;
}

/** Largest per-channel difference between two colors, 0..255. */
const channelGap = (a: Rgba, b: Rgba) =>
  Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));

/** How far a sampled color may be from the computed one and still be that color (anti-aliasing). */
const SAME_COLOR = 40;

/** What the boundary measurement saw, for `drawnBoxConfirmed`. */
export interface SeenColors {
  measured: readonly ('top' | 'right' | 'bottom' | 'left')[];
  /** The border color seen on each measured side, in the order of `measured`. */
  borderSeen: readonly Rgba[];
  /** The fill seen just inside the border. */
  fill: Rgba;
}

/**
 * Pure: true when the pixels sampled for a custom control's box show its own computed colors: a
 * measured side's border has its computed border color, or the fill its computed background.
 * The box of a hidden input's styled sibling or of a `::before` is found from computed styles,
 * so a wrong place (an off-by-a-few-pixels box) would measure the page instead: then nothing is
 * reported (#194: precision first).
 */
export function drawnBoxConfirmed(
  c: Pick<NonTextCandidate, 'borders' | 'borderColors' | 'background'>,
  seen: SeenColors,
): boolean {
  const opaque = (css: string | undefined) => {
    const color = css ? parseCssColor(css) : undefined;
    return color && color.a >= 0.99 ? color : undefined;
  };
  const sideMatches = seen.measured.some((side, i) => {
    const expected = c.borders[side] >= 1 ? opaque(c.borderColors[side]) : undefined;
    const got = seen.borderSeen[i];
    return !!expected && !!got && channelGap(expected, got) <= SAME_COLOR;
  });
  if (sideMatches) return true;
  const bg = opaque(c.background);
  return !!bg && channelGap(bg, seen.fill) <= SAME_COLOR;
}

/**
 * Pure (#194 item 3): a borderless field whose fill reaches 3:1 against the area of the visible
 * label right above it is identified by that fill, even when the color just around the field is
 * close to it. Recorded as a pass, not reported.
 */
export function labelAreaPass(fill: Rgba, labelArea: Rgba): boolean {
  return contrastRatio(fill, labelArea) >= NON_TEXT_CONTRAST_THRESHOLD;
}

/** Pixels that differ between two shots of a control in its two states. */
export interface StateChange {
  changed: number;
  /** Changed pixels whose two colors have at least 3:1 contrast with each other. */
  strong: number;
  /** Largest contrast between a pixel's two colors (1 when nothing changed). */
  maxContrast: number;
}

/**
 * Pure (#194 item 2, native inputs): compares two same-size shots of a control, checked and not
 * (or a slider at both ends), within its box and `pad` pixels around it. Each changed pixel is
 * rated by the contrast between its two colors: a check mark drawn in #ccc on white changes many
 * pixels, none of them by 3:1. Differences of `threshold` or less per channel are encoder noise.
 * The same idea as engine-keyboard's focus-change count, rewritten here because engines don't
 * import each other.
 */
export function stateChange(
  a: RgbaImage,
  b: RgbaImage,
  box: Box,
  pad = 2,
  threshold = 8,
): StateChange {
  const out: StateChange = { changed: 0, strong: 0, maxContrast: 1 };
  if (a.width !== b.width || a.height !== b.height) return out;
  const x0 = Math.max(0, Math.floor(box.x - pad));
  const y0 = Math.max(0, Math.floor(box.y - pad));
  const x1 = Math.min(a.width - 1, Math.ceil(box.x + box.width - 1 + pad));
  const y1 = Math.min(a.height - 1, Math.ceil(box.y + box.height - 1 + pad));
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const pa = pixelAt(a, x, y);
      const pb = pixelAt(b, x, y);
      if (channelGap(pa, pb) <= threshold) continue;
      out.changed++;
      const ratio = contrastRatio(pa, pb);
      if (ratio >= NON_TEXT_CONTRAST_THRESHOLD) out.strong++;
      if (ratio > out.maxContrast) out.maxContrast = ratio;
    }
  return out;
}

/** What people call the control, for messages. */
export function controlName(c: Pick<NonTextCandidate, 'kind' | 'control'>): string {
  if (c.kind === 'input') return 'form field';
  if (c.kind === 'icon-button') return 'icon-only button';
  switch (c.control) {
    case 'radio':
      return 'custom radio button';
    case 'switch':
      return 'switch';
    case 'slider':
      return 'slider';
    default:
      return 'custom checkbox';
  }
}
