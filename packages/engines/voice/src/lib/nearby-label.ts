/**
 * Labels that aren't wired up: visible text where a field's label sits, with no `<label>`,
 * `aria-labelledby` or wrapper connecting it to the field. A voice control user reads that text
 * and says it ("click Gift message"), so it is the label they will use, whatever the code says
 * (WCAG 2.5.3, https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html).
 *
 * The page side (`collect.ts`) reads the boxes of short texts and other controls around a field;
 * the pure functions here decide which text, if any, is its label. No browser I/O.
 */
import { renderedLabelText, type LabelPiece } from '@clear-a11y/browser';

/** A box on the page, in CSS px (as `getBoundingClientRect` returns it). */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A block of visible text near a field: its rendered pieces and the box of its text. */
export interface NearbyText {
  pieces: LabelPiece[];
  box: Box;
  /**
   * The field is in a table cell and the text in another one: in a table, the text beside a field
   * is often the row's item ("Blue mug") and the column header is the label, so it is never clear.
   */
  otherCell?: boolean;
  /**
   * The field is in a list item or table row and the text in another one: that text belongs to
   * the other item (the task above an edit field in a to-do list), never to this field.
   */
  otherItem?: boolean;
}

/** What the page side reads around a field that has no label connected to it. */
export interface NearbyInput {
  field: Box;
  /** The field's text direction is right-to-left (its label sits to its right). */
  rtl: boolean;
  /** A checkbox, radio button or switch: its label usually sits after it on the same line. */
  choice: boolean;
  texts: NearbyText[];
  /** Boxes of the other visible controls around the field. Text past one of them is theirs. */
  controls: Box[];
}

/** Where the text sits relative to the field, in reading order. */
export type NearbyPlace = 'before' | 'after' | 'above';

export interface NearbyLabel {
  text: string;
  place: NearbyPlace;
  /** Gap between the text and the field, in CSS px. */
  distance: number;
  /**
   * True when this text clearly belongs to the field: it is close, and no other text is about as
   * close. False when a person has to judge which text is the label.
   */
  clear: boolean;
}

/** Longest text we take as a label: anything longer is an instruction or a paragraph. */
export const MAX_LABEL_CHARS = 60;
export const MAX_LABEL_WORDS = 8;

/** How far before (or after, for a choice) a field a label may end on the same line. */
export const NEARBY_BESIDE_GAP = 320;
/** How far above a field a label may end: about two lines of text. */
export const NEARBY_ABOVE_GAP = 48;
/** Within these gaps, a lone candidate is clearly the label. */
export const CLEAR_BESIDE_GAP = 40;
export const CLEAR_ABOVE_GAP = 24;
/** A rival text at least this much further away doesn't make the nearest one ambiguous. */
export const RIVAL_MARGIN = 16;

/** True when a label-sized text: speakable, at most `MAX_LABEL_CHARS` and `MAX_LABEL_WORDS`. */
export function isLabelSized(text: string): boolean {
  return (
    /[\p{L}\p{N}]/u.test(text) &&
    text.length <= MAX_LABEL_CHARS &&
    text.split(/\s+/).length <= MAX_LABEL_WORDS
  );
}

interface Placed {
  text: string;
  place: NearbyPlace;
  distance: number;
  otherCell: boolean;
}

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const sameLine = (a: Box, b: Box) => a.y < bottom(b) && bottom(a) > b.y;
const overColumn = (a: Box, b: Box) => a.x < right(b) + 8 && right(a) > b.x - 8;

/** Where `t` sits as a label of `field`, or undefined when it isn't where a label goes. */
function placeOf(
  t: Box,
  field: Box,
  rtl: boolean,
  choice: boolean,
): Pick<Placed, 'place' | 'distance'> | undefined {
  if (sameLine(t, field)) {
    const onLeft = right(t) <= field.x + 2 && right(t) >= field.x - NEARBY_BESIDE_GAP;
    const onRight = t.x >= right(field) - 2 && t.x <= right(field) + NEARBY_BESIDE_GAP;
    const leftGap = Math.max(0, field.x - right(t));
    const rightGap = Math.max(0, t.x - right(field));
    if (rtl ? onRight : onLeft) return { place: 'before', distance: rtl ? rightGap : leftGap };
    if (choice && (rtl ? onLeft : onRight))
      return { place: 'after', distance: rtl ? leftGap : rightGap };
    return undefined;
  }
  // Starts above the field and ends no lower than its middle (a floating label on its border).
  const above =
    t.y < field.y &&
    bottom(t) <= field.y + field.height / 2 &&
    bottom(t) >= field.y - NEARBY_ABOVE_GAP &&
    overColumn(t, field);
  return above ? { place: 'above', distance: Math.max(0, field.y - bottom(t)) } : undefined;
}

/** True when a control sits between the text and the field: the text is that control's. */
function blocked(t: Box, field: Box, place: NearbyPlace, controls: readonly Box[]): boolean {
  return controls.some((c) => {
    if (place === 'above')
      return overColumn(c, field) && c.y >= bottom(t) - 1 && bottom(c) <= field.y + 1;
    if (!sameLine(c, field)) return false;
    const [from, to] = t.x < field.x ? [right(t), field.x] : [right(field), t.x];
    return c.x >= from - 1 && right(c) <= to + 1;
  });
}

/**
 * The text a sighted user reads as the label of a field that has none connected to it: the
 * nearest label-sized text before it on its line or just above it (for a checkbox, radio button
 * or switch, the text after it on its line comes first, where its label usually sits). Text below
 * a field, text past another control, text in another list item or table row, and text longer
 * than a label are never its label.
 *
 * `clear` is true when the nearest text is within `CLEAR_BESIDE_GAP` (beside) or
 * `CLEAR_ABOVE_GAP` (above), no other text is within `RIVAL_MARGIN` of its distance, and it is
 * not in another table cell than the field.
 */
export function pickNearbyLabel(input: NearbyInput): NearbyLabel | undefined {
  const placed: Placed[] = [];
  for (const t of input.texts) {
    const text = renderedLabelText(t.pieces).replace(/\s+/g, ' ').trim();
    if (t.otherItem || !isLabelSized(text)) continue;
    const at = placeOf(t.box, input.field, input.rtl, input.choice);
    if (!at || blocked(t.box, input.field, at.place, input.controls)) continue;
    placed.push({ text, ...at, otherCell: t.otherCell === true });
  }
  if (placed.length === 0) return undefined;
  const clearGap = (p: Placed) => (p.place === 'above' ? CLEAR_ABOVE_GAP : CLEAR_BESIDE_GAP);
  // A choice's label sits after it: close text there wins over text before it or above it.
  const after = placed.filter((p) => p.place === 'after' && p.distance <= clearGap(p));
  const pool = (after.length ? after : placed).sort((a, b) => a.distance - b.distance);
  const best = pool[0]!;
  const rival = pool.find((p) => p !== best && p.text !== best.text);
  const clear =
    !best.otherCell &&
    best.distance <= clearGap(best) &&
    (!rival || rival.distance >= best.distance + RIVAL_MARGIN);
  return { text: best.text, place: best.place, distance: best.distance, clear };
}
