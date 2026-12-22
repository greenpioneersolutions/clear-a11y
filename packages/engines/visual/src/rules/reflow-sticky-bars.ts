import type { RuleMeta } from '@clear-a11y/core';

export const reflowStickyBarsRule: RuleMeta = {
  id: 'visual/reflow-sticky-bars',
  engine: 'engine-visual',
  wcag: ['1.4.10'],
  tier: 'needs-review',
  title: 'Fixed or sticky bars cover most of the screen at 320 × 256 CSS px',
  description:
    'At 320 × 256 CSS px (a 1280 × 1024 screen at 400% zoom) headers, footers or banners that stay on screen while the page scrolls together cover more than half of the screen, leaving a thin strip to read the page through. WCAG sets no limit, so a person decides whether the page is still usable.',
  fix: 'Let headers and footers scroll away at narrow widths or small heights (position: static in a media query), make them shorter, or collapse them into a menu button. Banners such as cookie notices should be dismissible and not stay fixed over the content.',
};

/** A fixed or sticky element at the reflow viewport, in viewport coordinates. */
export interface PinnedBar {
  selector: string;
  position: 'fixed' | 'sticky';
  /** Top and bottom edges in viewport px (may extend past the viewport). */
  top: number;
  bottom: number;
  width: number;
  /** Left and right edges and height in viewport px, for pages in a vertical writing mode. */
  left?: number;
  right?: number;
  height?: number;
}

export interface StickyBarsResult {
  /** The bars that count: header- or footer-like, each touching the top or bottom of the screen. */
  bars: PinnedBar[];
  /** Px of the viewport's height the bars cover together (overlaps counted once). */
  covered: number;
  /** `covered` as a share of the viewport height (0..1). */
  share: number;
}

/** Bars covering more than this share of the height together are asked about. */
export const STICKY_SHARE_LIMIT = 0.5;
/** Bars this close to each other are stacked. */
const ADJACENT_PX = 2;

/**
 * Header- and footer-like bars among the pinned elements, and how much of the height they cover
 * (pure). A bar spans at least half the viewport's width, is less than 90% of its height (a
 * full-screen layer is a dialog, a menu or the page's own scrolling frame, not a bar) and touches
 * the top or bottom tenth of the screen, or is stacked against a bar that does. Overlapping bars
 * are counted once.
 */
export function stickyBars(
  pinned: readonly PinnedBar[],
  viewport: { width: number; height: number },
): StickyBarsResult {
  const { width, height } = viewport;
  const candidates = pinned.filter((b) => {
    if (Math.min(height, b.bottom) - Math.max(0, b.top) <= 0) return false;
    if (b.width < width / 2) return false;
    return b.bottom - b.top < height * 0.9;
  });
  const touchesEdge = (b: PinnedBar) => b.top <= height * 0.1 || b.bottom >= height * 0.9;
  // A bar stacked against a counted bar counts too (a table-of-contents strip under a header).
  const adjacent = (a: PinnedBar, b: PinnedBar) =>
    a.top <= b.bottom + ADJACENT_PX && a.bottom >= b.top - ADJACENT_PX;
  const bars = candidates.filter(touchesEdge);
  let rest = candidates.filter((b) => !touchesEdge(b));
  for (let added = true; added;) {
    const next = rest.filter((r) => bars.some((b) => adjacent(r, b)));
    added = next.length > 0;
    bars.push(...next);
    rest = rest.filter((r) => !next.includes(r));
  }
  const spans = bars
    .map((b) => [Math.max(0, b.top), Math.min(height, b.bottom)] as const)
    .sort((a, b) => a[0] - b[0]);
  let covered = 0;
  let end = -Infinity;
  for (const [s, e] of spans) {
    const from = Math.max(s, end);
    if (e > from) covered += e - from;
    end = Math.max(end, e);
  }
  return { bars, covered, share: height > 0 ? covered / height : 0 };
}

/**
 * The same measure across the width, for pages in a vertical writing mode (pure): their text
 * scrolls sideways, so bars pinned to the left or right edge are what leave a thin strip to read
 * through (#197). Bars without left and right edges are left out.
 */
export function stickyBarsAcross(
  pinned: readonly PinnedBar[],
  viewport: { width: number; height: number },
): StickyBarsResult {
  const turned = new Map<PinnedBar, PinnedBar>();
  for (const b of pinned)
    if (b.left !== undefined && b.right !== undefined && b.height !== undefined)
      turned.set(
        {
          selector: b.selector,
          position: b.position,
          top: b.left,
          bottom: b.right,
          width: b.height,
        },
        b,
      );
  const r = stickyBars([...turned.keys()], { width: viewport.height, height: viewport.width });
  return { ...r, bars: r.bars.map((b) => turned.get(b) ?? b) };
}

/** True when the bars together cover more than half the height (pure). */
export function detectStickyBars(r: StickyBarsResult): boolean {
  return r.share > STICKY_SHARE_LIMIT;
}

export const REFLOW_STICKY_BARS_ACROSS_QUESTION =
  'At 320 × 256 CSS px, fixed or sticky bars cover more than half of the width of this page of vertical text while it scrolls sideways. Can people still read and use the page comfortably, for example because the bars scroll away, collapse or can be closed?';

export const REFLOW_STICKY_BARS_QUESTION =
  'At 320 × 256 CSS px, fixed or sticky bars cover more than half of the screen while the page scrolls. Can people still read and use the page comfortably, for example because the bars scroll away, collapse or can be closed?';
