import type { Tier } from '@clear-a11y/core';
import { hiddenOverflow, type ClassifiedClip, type ClipMeasure } from './clipping.js';
import { newOverlaps, type TextBox } from './geometry.js';

/**
 * Wider text coverage for SC 1.4.12 (#212 item 5): text the W3C text-spacing bookmarklet doesn't
 * reach exactly. The bookmarklet gives only `<p>` its 2em paragraph spacing, so blocks built from
 * `<div>` or `<li>` that work as paragraphs are measured in a second pass; and boxes whose only
 * text is drawn by CSS `::before`/`::after` are measured with that text turned on and off, and
 * text drawn that way is checked for running into other text.
 * Findings from either are never `violation`: they go beyond the bookmarklet's exact behavior.
 */

/** A `<div>` or `<li>` with text of its own, as the probe measured it with the spacing on. */
export interface ParagraphCandidate {
  id: number;
  tag: 'div' | 'li';
  /** Probe id of its parent element: blocks with the same parent and tag are siblings. */
  parent: number;
  /** Lines its own text takes. */
  lines: number;
  /**
   * A block in a block layout: `display: block | list-item`, a parent that lays out blocks (not
   * flex or grid), and only inline content inside (no block children).
   */
  blockFlow: boolean;
  /**
   * Inside something that isn't running text: navigation, a menu, list box, tab list, tree, grid
   * or table, code, a control, or an editable region.
   */
  excluded: boolean;
  /** Used `margin-bottom` and `font-size`, in px. */
  marginBottom: number;
  fontSize: number;
}

/** Blocks given paragraph spacing per page view, at most. */
export const MAX_PARAGRAPH_BLOCKS = 200;

/**
 * Pure: the blocks that work as paragraphs and get the 2em paragraph spacing in the second pass.
 * A block qualifies when it is a block in a block layout with only inline content, its own text
 * takes two or more lines, it is not inside navigation, a widget, a table or code, and its bottom
 * margin is below 2em now (otherwise the spacing changes nothing). It is kept only when at least
 * one sibling with the same tag qualifies too: one wrapped `<div>` alone is a label or a cell
 * more often than a paragraph.
 */
export function paragraphBlocks(
  candidates: readonly ParagraphCandidate[],
  max = MAX_PARAGRAPH_BLOCKS,
): number[] {
  const groups = new Map<string, number[]>();
  for (const c of candidates) {
    if (!c.blockFlow || c.excluded || c.lines < 2 || !(c.fontSize > 0)) continue;
    // Half a px of rounding: a margin of exactly 2em stays as it is.
    if (c.marginBottom >= 2 * c.fontSize - 0.5) continue;
    const key = `${c.parent}|${c.tag}`;
    const group = groups.get(key);
    if (group) group.push(c.id);
    else groups.set(key, [c.id]);
  }
  const out: number[] = [];
  for (const ids of groups.values()) if (ids.length >= 2) out.push(...ids);
  return out.slice(0, max);
}

/**
 * Pure: the tier for a clip found only by the wider coverage. Text cut off mid-line is `likely`,
 * not `violation`, because the measurement goes beyond the bookmarklet's exact behavior; a clean
 * truncation stays `needs-review`.
 */
export function widenedTier(clip: Pick<ClassifiedClip, 'tier' | 'truncated'>): Tier {
  return clip.truncated ? 'needs-review' : 'likely';
}

/**
 * Pure: the newly clipped boxes whose extra hidden content is text drawn by `::before`/`::after`.
 * `without` is the same boxes measured again with the spacing still on but the generated text
 * turned off (`content: none`). A box is kept when, without its generated text, it hides no more
 * than before the spacing (within `minExtra` px on each axis that grew): the content the spacing
 * pushed out of view was that text. A box that still hides the extra content was cut for another
 * reason, and one that is gone can't be compared.
 */
export function confirmGeneratedClips(
  clips: readonly ClassifiedClip[],
  without: readonly ClipMeasure[],
  minExtra = 2,
): ClassifiedClip[] {
  const byId = new Map(without.map((m) => [m.id, m]));
  return clips.filter((c) => {
    const w = byId.get(c.after.id);
    if (!w) return false;
    const hw = hiddenOverflow(w);
    const hb = hiddenOverflow(c.before);
    const xUndone = c.extra.x <= minExtra || hw.x <= hb.x + minExtra;
    const yUndone = c.extra.y <= minExtra || hw.y <= hb.y + minExtra;
    return xUndone && yUndone;
  });
}

/** A new overlap of generated text: the generated box, and the text or control it runs into. */
export interface GeneratedOverlap {
  text: TextBox;
  other: TextBox;
}

/**
 * Pure (#212 item 5): text drawn by CSS `::before`/`::after` (`generated` boxes) that runs into
 * other text or a control once the spacing is applied, and didn't before. The same comparison as
 * the exact pass (`newOverlaps`: no element is compared with its own ancestors or descendants, nor
 * an open popup with the page under it), over the text boxes with the generated boxes added.
 * Only pairs with one generated side are kept: overlaps between text in the HTML are the exact
 * pass's, and two pieces of generated text, such as numbered markers drawn next to each other,
 * hide no text in the HTML.
 */
export function generatedOverlaps(
  before: { boxes: readonly TextBox[]; generated: readonly TextBox[] },
  after: { boxes: readonly TextBox[]; generated: readonly TextBox[] },
  min = 2,
): GeneratedOverlap[] {
  return newOverlaps(
    [...before.boxes, ...before.generated],
    [...after.boxes, ...after.generated],
    min,
  )
    .filter(({ a, b }) => !!a.generated !== !!b.generated)
    .map(({ a, b }) => (a.generated ? { text: a, other: b } : { text: b, other: a }));
}
