import type { RuleMeta } from '@clear-a11y/core';
import { hasWords } from '../lib/alt-words.js';

export const svgNoNameRule: RuleMeta = {
  id: 'at/svg-no-name',
  engine: 'engine-at',
  wcag: ['1.1.1'],
  tier: 'needs-review',
  title: 'Inline SVG with no text alternative',
  description:
    'An inline `<svg>` picture (a logo, an illustration, a chart) has no role, no accessible name and no text inside it, and nothing hides it. Rules scanners only check SVGs that have `role="img"`, so they pass it. Screen readers skip it or announce an unnamed graphic, so if the picture carries information, their users miss it.',
  fix: 'If the SVG carries information, give it `role="img"` and a name: `aria-label="…"`, or a `<title>` as its first child with `aria-labelledby` pointing to it. If it is decoration, hide it with `aria-hidden="true"` so the markup says so.',
};

export interface SvgNoNameInput {
  /** The svg has a role attribute (any value: `img` is axe's to check, `none` hides it). */
  hasRole: boolean;
  /** Its accessible name: aria-labelledby, aria-label or a `<title>` child. */
  name: string;
  /** Text inside it (`<text>` elements), which screen readers can read. */
  text: string;
  /**
   * Names of the graphics inside it that have a role and a name of their own (`<circle
   * role="graphics-symbol" aria-label="1 circle">`, ACT 7d6734 passed example 2). Screen readers
   * read those, so the picture's content is exposed although the svg itself has no name.
   */
  namedChildren?: string;
  /** Rendered size in CSS pixels. */
  width: number;
  height: number;
  /** Visible text next to it (its parent's text without the svg). */
  nearbyText: string;
}

/** Smallest side, in CSS pixels, for an SVG to be a picture rather than a bullet or glyph. */
export const MIN_SVG_SIDE = 24;
/** Largest side of an icon that sits beside its own word ("[icon] Download"). */
export const MAX_ICON_SIDE = 48;

/**
 * Pure analysis for at/svg-no-name (ACT e88epe, failed example 4). True for a visible inline SVG
 * with no role, no name and no text of its own, at least 24 px on its smaller side, and no named
 * graphics inside it (ACT 7d6734 passed example 2: a `graphics-symbol` with its own name exposes
 * the content). An icon of at most 48 px with text beside it is taken as decoration of that text
 * and left alone. SVGs inside links, buttons, other controls, `role="img"` or `aria-hidden` are
 * filtered out by the caller.
 */
export function detectSvgNoName(input: SvgNoNameInput): boolean {
  if (input.hasRole || hasWords(input.name) || hasWords(input.text)) return false;
  if (hasWords(input.namedChildren ?? '')) return false;
  if (Math.min(input.width, input.height) < MIN_SVG_SIDE) return false;
  if (Math.max(input.width, input.height) <= MAX_ICON_SIDE && hasWords(input.nearbyText)) {
    return false;
  }
  return true;
}
