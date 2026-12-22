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
