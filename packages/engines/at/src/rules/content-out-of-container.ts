import type { Rect } from '@clear-a11y/core';
import type { RuleMeta } from '@clear-a11y/core';

export const contentOutOfContainerRule: RuleMeta = {
  id: 'at/content-out-of-container',
  engine: 'engine-at',
  wcag: ['1.3.2'],
  tier: 'needs-review',
  title: 'Text shown inside a box it is not read with',
  description:
    'Text that CSS (absolute positioning, a relative offset, a transform or a negative margin) draws inside a card, panel or fieldset while it sits elsewhere in the DOM, with other content in between: a "Sold out" badge, a price or a field hint rendered in a portal at the end of the page. Sighted users see it as part of the box; a screen reader reads it somewhere else, away from what it belongs to. Likely when the text labels or describes a form field inside that box; otherwise a person decides whether it belongs there.',
  fix: 'Put the text in the DOM inside the box it belongs to (render the badge, price or hint in the card or fieldset, not in a portal at the end of the page), and position it within that box.',
};

/** A box with visible edges (a border, its own background or a shadow): a group users see. */
export interface VisualBox {
  selector: string;
  /** Document coordinates. */
  rect: Rect;
  /** Visible characters in the box, which a screen reader reads in one place. */
  textLength: number;
  /** Where its text starts and ends in the page's reading order (visible characters before it). */
  readStart: number;
  readEnd: number;
}

/** Text that CSS draws away from its place in the flow. */
export interface MovedText {
  selector: string;
  /** Its text, whitespace collapsed. */
  text: string;
  rect: Rect;
  /** The CSS that moves it: "position: absolute", "transform: translate", "negative margin". */
  movedBy: string;
  readStart: number;
  readEnd: number;
  /** Indexes into the boxes list of boxes that hold it, or that it holds, in the DOM. */
  related: number[];
  /** Index of the nearest box that holds it in the DOM, if any. */
  ownBox?: number;
  /**
   * Indexes of boxes holding a form field this text is tied to in code (`<label for>`,
   * `aria-labelledby`, `aria-describedby`, `aria-errormessage`), and how.
   */
  fieldBoxes: number[];
  fieldRelation?: 'label' | 'description' | 'error';
  /** Index into the moved list of the nearest moved element holding this one. */
  movedParent?: number;
}

export interface OutOfContainer {
  moved: MovedText;
  box: VisualBox;
  /** Visible characters a screen reader reads between the text and the box. */
  gap: number;
  /** The text labels or describes a field in the box. */
  belongs: boolean;
}

/** Fewest visible characters between the text and the box before the two are read apart. */
export const MIN_GAP = 60;
/** Share of the text's box that must lie inside the box it is shown in. */
const MIN_INSIDE = 0.9;
/** The box must be at least this many times the text's area: the text is part of it, not a twin. */
const MIN_AREA_RATIO = 3;
/** Pixels of tolerance at the edges. */
const SLOP = 1;

const area = (r: Rect) => Math.max(0, r.width) * Math.max(0, r.height);

/** Share of `inner`'s area that lies inside `outer` (with a pixel of tolerance). */
export function insideShare(inner: Rect, outer: Rect): number {
  const x1 = Math.max(inner.x, outer.x - SLOP);
  const y1 = Math.max(inner.y, outer.y - SLOP);
  const x2 = Math.min(inner.x + inner.width, outer.x + outer.width + SLOP);
  const y2 = Math.min(inner.y + inner.height, outer.y + outer.height + SLOP);
  const a = area(inner);
  return a ? (Math.max(0, x2 - x1) * Math.max(0, y2 - y1)) / a : 0;
}

/** Visible characters read between two stretches of the reading order (0 when they touch). */
export function readingGap(
  a: { readStart: number; readEnd: number },
  b: { readStart: number; readEnd: number },
): number {
  if (a.readStart >= b.readEnd) return a.readStart - b.readEnd;
  if (b.readStart >= a.readEnd) return b.readStart - a.readEnd;
  return 0;
}

/**
 * Pure: moved text that sits, on screen, inside a box it is not in the DOM, with at least
 * `MIN_GAP` characters read between them. The box is the smallest visible box that holds the
 * text on screen; a box that holds it (or that it holds) in the DOM is its own. Text moved inside
 * its own box is left alone when the box it lands in is part of that box too (a badge over the
 * card's own image), unless code ties it to a field in the box it lands in. The outermost moved
 * element reports; text inside it does not again.
 */
export function findOutOfContainer(
  moved: readonly MovedText[],
  boxes: readonly VisualBox[],
): OutOfContainer[] {
  const out: OutOfContainer[] = [];
  const reported = new Set<number>();
  moved.forEach((m, i) => {
    if (m.movedParent !== undefined && reported.has(m.movedParent)) {
      reported.add(i);
      return;
    }
    const mArea = area(m.rect);
    if (!mArea) return;
    let best: number | undefined;
    boxes.forEach((b, j) => {
      if (area(b.rect) < mArea * MIN_AREA_RATIO || insideShare(m.rect, b.rect) < MIN_INSIDE) return;
      if (best === undefined || area(b.rect) < area(boxes[best]!.rect)) best = j;
    });
    if (best === undefined || m.related.includes(best)) return;
    const box = boxes[best]!;
    if (!box.textLength) return;
    const belongs = m.fieldBoxes.includes(best);
    if (!belongs && m.ownBox !== undefined) {
      const own = boxes[m.ownBox]!;
      // Still inside its own card on screen, only over another part of it.
      if (
        insideShare(m.rect, own.rect) >= MIN_INSIDE &&
        insideShare(box.rect, own.rect) >= MIN_INSIDE
      )
        return;
    }
    const gap = readingGap(m, box);
    if (gap < MIN_GAP) return;
    out.push({ moved: m, box, gap, belongs });
    reported.add(i);
  });
  return out;
}
