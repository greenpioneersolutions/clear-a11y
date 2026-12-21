import type { RuleMeta } from '@clear-a11y/core';
import { groupByRegion, lostItems, newItems, type ContentItem } from './reflow-content-lost.js';

export const resizeContentLostRule: RuleMeta = {
  id: 'visual/resize-content-lost',
  engine: 'engine-visual',
  wcag: ['1.4.4'],
  tier: 'needs-review',
  title: 'Links or controls gone at 200% zoom',
  description:
    'Links, buttons or form fields that the page shows at its full size disappear at 200% zoom (the page gets half the CSS pixels), and nothing new appears at that size, such as a menu button, that could lead to them. People who zoom in to read may lose those functions.',
  fix: 'Keep every function available when the page is zoomed: move navigation behind a menu button that opens it, move secondary links into the footer, and never hide links, buttons or form fields with display: none at narrower widths unless the same function is reachable another way.',
};

export interface ResizeContentLost {
  /** Items lost, grouped by the region they sit in, largest group first. */
  groups: { region: string; items: ContentItem[] }[];
}

/**
 * Pure analysis for visual/resize-content-lost (SC 1.4.4: "without loss of content or
 * functionality"): links, buttons and form controls shown at the scan viewport that the 200% zoom
 * layout no longer shows, with nothing equivalent (same link target or same named function) in
 * their place. Nothing is reported when the zoom layout shows anything new (a menu button, a
 * "More" link): it may lead to them, and the engine doesn't open it at this size (the 320 px
 * reflow check opens toggles, `visual/reflow-content-lost`). Always `needs-review`: the items may
 * be on another page the zoomed layout links to.
 */
export function detectResizeContentLost(
  full: readonly ContentItem[],
  zoomed: readonly ContentItem[],
): ResizeContentLost | undefined {
  const lost = lostItems(full, zoomed);
  if (!lost.length || newItems(full, zoomed).length) return undefined;
  return { groups: groupByRegion(lost) };
}

/** The yes/no question for a region whose items disappear at 200% zoom. */
export function resizeContentLostQuestion(names: readonly string[]): string {
  const shown = names.slice(0, 5).map((n) => `"${n}"`);
  const list =
    names.length > 5 ? `${shown.join(', ')} and ${names.length - 5} more` : shown.join(', ');
  return `At 200% zoom these links and controls are no longer shown. Can people still reach ${list || 'them'} some other way (a menu, another page, or the same function elsewhere on the page)?`;
}
