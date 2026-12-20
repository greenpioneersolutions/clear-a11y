import type { RuleMeta } from '@clear-a11y/core';
import type { Box } from '../lib/geometry.js';

export const reflowFixedCutOffRule: RuleMeta = {
  id: 'visual/reflow-fixed-cut-off',
  engine: 'engine-visual',
  wcag: ['1.4.10'],
  tier: 'violation',
  title: 'Fixed content cut off at 320 CSS px',
  description:
    'At a 320 CSS px wide viewport (what a 1280px screen shows at 400% zoom) a fixed-position element such as a banner, toolbar or panel is wider than the screen, and its text or controls run past the edge. Fixed content does not scroll, so people who zoom in can never see or use that part.',
  fix: 'Size fixed elements to the viewport: give them max-width: 100% (or left and right offsets instead of a width), let their content wrap, and stack their buttons at narrow widths. If the content can be long, let the fixed element scroll (overflow: auto) or stop fixing it on small screens.',
};

/** Text or a control inside a fixed element, and the part of it that is painted. */
export interface FixedItem {
  selector: string;
  kind: 'text' | 'control';
  /**
   * The item's box in viewport coordinates, cut by every box between it and the fixed element
   * that clips its overflow (so only the painted part).
   */
  box: Box;
}

/** A fixed-position element at 320 px, measured by the probe. */
export interface FixedMeasure {
  id: number;
  selector: string;
  /** Border box in viewport coordinates. */
  box: Box;
  items: FixedItem[];
}

export interface CutOffItem extends FixedItem {
  /** Px of the item past the viewport's left and right edges together. */
  hidden: number;
}

/** Text overhanging the edge by this much or less is anti-aliasing or a trailing space. */
const MIN_TEXT_HIDDEN = 2;

const intersectsY = (b: Box, height: number) => b.y < height && b.y + b.height > 0;

/**
 * The text and controls of a fixed element that can't be seen at this viewport width (pure).
 * Fixed content doesn't scroll with the page, so anything past the left or right edge is out of
 * reach. Counted:
 *
 * - text whose painted line runs past an edge by more than 2px,
 * - a control with at least half its width past an edge,
 * - text or a control wholly past an edge while inside the fixed element's own box (the element
 *   is wider than the screen).
 *
 * Not counted: a fixed element that is entirely off screen (an off-canvas drawer waiting to slide
 * in), items outside the viewport's height (a separate, vertical problem), and text pushed far
 * outside its own fixed box on purpose (`text-indent: -9999px` image replacement).
 */
export function cutOffItems(
  m: FixedMeasure,
  viewport: { width: number; height: number },
): CutOffItem[] {
  const { width, height } = viewport;
  const root = m.box;
  if (root.x >= width || root.x + root.width <= 0 || !intersectsY(root, height)) return [];
  const out: CutOffItem[] = [];
  for (const item of m.items) {
    const b = item.box;
    if (b.width <= 0 || b.height <= 0 || !intersectsY(b, height)) continue;
    const left = b.x;
    const right = b.x + b.width;
    const outside = right <= 0 || left >= width;
    if (outside) {
      const inRoot = right > root.x && left < root.x + root.width;
      if (inRoot) out.push({ ...item, hidden: b.width });
      continue;
    }
    const hidden = Math.max(0, -left) + Math.max(0, right - width);
    const counts =
      item.kind === 'text' ? hidden > MIN_TEXT_HIDDEN : hidden > 0 && hidden >= b.width / 2;
    if (counts) out.push({ ...item, hidden });
  }
  return out;
}
