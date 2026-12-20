/**
 * Pure analysis for one 1.3.2 failure (F1, the W3C "Before and After" news and home pages):
 * columns built out of floats one row at a time. Each column shows a headline over its own story,
 * but the DOM, and so a screen reader, goes across: both headlines, then both stories. Every box
 * is still in order on its own row, so comparing the reading order with the order on screen row by
 * row (`findReorderedContainers`) sees nothing wrong; the problem is that a sighted reader reads
 * the columns top to bottom. No browser I/O here, so it unit-tests on plain data.
 */
import type { Rect } from '@clear-a11y/core';
import { BOLD, LARGER, MAX_HEADING_CHARS } from '../rules/fake-heading.js';

/** A floated box with text, as read from the page. */
export interface FloatCell {
  selector: string;
  /** The float's parent: one row of the layout, or the whole grid when every box shares it. */
  row: string;
  /** The row's parent: floats in sibling rows (one wrapper per row) are compared together. */
  section: string;
  /** Where it is on screen (document coordinates). */
  rect: Rect;
  /** Its text, whitespace collapsed. */
  text: string;
  /** The box is a heading, or holds nothing but headings. */
  heading: boolean;
  /** It has text outside links and buttons. */
  content: boolean;
  /** The smallest font size (CSS px) and the lightest weight of its text. */
  size: number;
  weight: number;
  /** Writing direction of its row; on a right-to-left page columns run right to left. */
  direction?: 'ltr' | 'rtl';
}

/** A heading whose own text, under it in its column, is read only after another column's boxes. */
export interface ColumnBreak {
  heading: FloatCell;
  content: FloatCell;
  /** What a screen reader reads between the heading and its text, in reading order. */
  between: FloatCell[];
}

export interface FloatColumns {
  /** The row when every box involved shares one, otherwise the section holding the rows. */
  selector: string;
  /** The section's floated boxes, in reading (DOM) order. */
  cells: FloatCell[];
  /** The same boxes column by column (in the writing direction), each top to bottom. */
  columns: FloatCell[][];
  breaks: ColumnBreak[];
}

/** Pixels of tolerance between touching boxes. */
const SLOP = 2;
/** Furthest a heading's text can sit below it: about one row of images or a few lines. */
export const MAX_GAP = 240;
/** A box wider than this share of its section spans the columns, so it isn't in one. */
const MAX_CELL_SHARE = 0.7;
/** Most words a heading can have before it reads as a sentence (as `at/fake-heading`). */
const MAX_HEADING_WORDS = 12;
/** Fewest words the text under a heading must have to be content, not a caption or a label. */
const MIN_CONTENT_WORDS = 4;

const words = (s: string) => s.split(' ').filter(Boolean).length;

/** True when two boxes share most of their width: one is above the other in a column. */
export function sameColumn(a: Rect, b: Rect): boolean {
  const overlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const narrower = Math.min(a.width, b.width);
  return narrower > 0 && overlap >= narrower / 2;
}

/** True when two boxes are side by side: in other columns and on the same line. */
export function beside(a: Rect, b: Rect): boolean {
  if (sameColumn(a, b)) return false;
  const overlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return overlap > 0 && overlap >= Math.min(a.height, b.height) / 2;
}

/**
 * True when `h` reads as the heading of `c`: `c` is plain text (not a heading, with words outside
 * links, longer than `h`), and `h` is short and a heading in the markup, or bold over text that
 * isn't, or clearly larger (the same thresholds as `at/fake-heading`).
 */
export function headsOver(h: FloatCell, c: FloatCell): boolean {
  if (!h.text || words(h.text) > MAX_HEADING_WORDS) return false;
  if (c.heading || !c.content || words(c.text) < MIN_CONTENT_WORDS) return false;
  if (c.text.length <= h.text.length) return false;
  if (h.heading) return h.text.length <= MAX_HEADING_CHARS * 2;
  if (h.text.length > MAX_HEADING_CHARS) return false;
  const last = h.text.charAt(h.text.length - 1);
  if ('.,;:!'.includes(last)) return false;
  const bold = h.weight >= BOLD && c.weight < BOLD && h.size >= c.size;
  const larger = h.size >= c.size * LARGER && h.weight >= c.weight;
  return bold || larger;
}

/** The boxes column by column, in the writing direction, each column top to bottom. */
export function columnsOf(cells: readonly FloatCell[]): FloatCell[][] {
  const rtl = cells[0]?.direction === 'rtl';
  const byX = [...cells].sort((a, b) =>
    rtl ? b.rect.x + b.rect.width - (a.rect.x + a.rect.width) : a.rect.x - b.rect.x,
  );
  const columns: FloatCell[][] = [];
  for (const cell of byX) {
    const col = columns.find((c) => sameColumn(c[0]!.rect, cell.rect));
    if (col) col.push(cell);
    else columns.push([cell]);
  }
  for (const col of columns) col.sort((a, b) => a.rect.y - b.rect.y);
  return columns;
}

/**
 * Sections whose floated boxes form columns that are read row by row: a box that is the heading
 * of the text right under it in its column (see `headsOver`) is followed, in reading order, by a
 * box beside it in another column before its own text. Boxes that are whole columns or whole
 * cards (a heading and its text in one box) are read in full, so they never match; neither does
 * a grid of alike cards, where no box is the heading of the one below it.
 */
export function findFloatColumnBreaks(cells: readonly FloatCell[]): FloatColumns[] {
  const sections = new Map<string, FloatCell[]>();
  for (const c of cells) {
    const list = sections.get(c.section) ?? [];
    list.push(c);
    sections.set(c.section, list);
  }
  const out: FloatColumns[] = [];
  for (const all of sections.values()) {
    if (all.length < 3) continue;
    const left = Math.min(...all.map((c) => c.rect.x));
    const right = Math.max(...all.map((c) => c.rect.x + c.rect.width));
    const group = all.filter((c) => c.rect.width <= (right - left) * MAX_CELL_SHARE);
    if (group.length < 3) continue;
    const breaks: ColumnBreak[] = [];
    group.forEach((h, i) => {
      const bottom = h.rect.y + h.rect.height;
      let content: FloatCell | undefined;
      for (const c of group) {
        if (c === h || !sameColumn(h.rect, c.rect) || c.rect.y < bottom - SLOP) continue;
        if (!content || c.rect.y < content.rect.y) content = c;
      }
      if (!content || content.rect.y - bottom > MAX_GAP || !headsOver(h, content)) return;
      const j = group.indexOf(content);
      if (j <= i + 1) return;
      const between = group.slice(i + 1, j);
      // Read in between: only other columns' boxes, at least one of them beside the heading.
      if (between.some((b) => sameColumn(h.rect, b.rect))) return;
      if (!between.some((b) => beside(h.rect, b.rect))) return;
      breaks.push({ heading: h, content, between });
    });
    if (!breaks.length) continue;
    const involved = breaks.flatMap((b) => [b.heading, b.content, ...b.between]);
    const row = involved[0]!.row;
    out.push({
      selector: involved.every((c) => c.row === row) ? row : involved[0]!.section,
      cells: group,
      columns: columnsOf(group),
      breaks,
    });
  }
  return out;
}
