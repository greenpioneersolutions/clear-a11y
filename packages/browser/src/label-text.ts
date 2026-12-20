/**
 * The visible label of a control, from what the page renders (WCAG 2.5.3 Label in Name).
 *
 * `labelPieces` (installed in the page by `installHelpers`) reads a control's text the way it is
 * drawn: each text node and each CSS `::before`/`::after` string, with its rendered box, its font
 * and the ancestors that clip it. The pure functions here decide, without a browser, which of
 * those pieces a sighted user reads as the label. engine-at, engine-voice and engine-static share
 * them so the three layers agree on what the label is.
 *
 * See https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html
 */

/** An ancestor (up to and including the control) that clips what it holds. */
export interface ClipBox {
  /** Its rendered box, in CSS px. */
  width: number;
  height: number;
  /** Computed `clip-path` ("none" when unset). */
  clipPath: string;
  /** Computed `clip` ("auto" when unset). */
  clip: string;
  /** "visible" when neither axis clips, "hidden" otherwise. */
  overflow: string;
}

/** One piece of a control's rendered text, or a line break between blocks. */
export type LabelPiece =
  | { kind: 'break' }
  | {
      kind: 'text';
      text: string;
      /** A text node, CSS generated content (`::before`/`::after`), or an attribute value shown as text. */
      from: 'node' | 'pseudo' | 'value';
      /** Rendered size in CSS px. Absent when it can't be measured (generated content, values). */
      width?: number;
      height?: number;
      /** The box lies wholly above or left of the page, where "visually hidden" text is moved. */
      offscreen?: boolean;
      /** Computed font size in px and font family of the text. */
      fontSize?: number;
      fontFamily?: string;
      /** Ancestors that clip the text (overflow, clip-path, clip). */
      clips?: ClipBox[];
    };

type TextPiece = Extract<LabelPiece, { kind: 'text' }>;

/** True for `clip-path: inset(50%)` and similar: an inset of half the box or more leaves nothing. */
export function clipPathHidesAll(clipPath: string): boolean {
  const m = /^inset\(\s*([\d.]+)%/.exec(clipPath.trim());
  return !!m && Number(m[1]) >= 50;
}

/** True for `clip: rect(0 0 0 0)` and `rect(1px, 1px, 1px, 1px)`: a visible area under 2px. */
export function clipRectHidesAll(clip: string): boolean {
  const m = /^rect\(([^)]*)\)/.exec(clip.trim());
  const [top = NaN, right = NaN, bottom = NaN, left = NaN] = (m?.[1] ?? '')
    .split(/[\s,]+/)
    .map((v) => parseFloat(v));
  if ([top, right, bottom, left].some(Number.isNaN)) return false;
  return right - left < 2 || bottom - top < 2;
}

const hidesAll = (c: ClipBox): boolean =>
  clipPathHidesAll(c.clipPath) ||
  clipRectHidesAll(c.clip) ||
  (c.overflow !== 'visible' && (c.width < 2 || c.height < 2));

/**
 * True when the piece is in the DOM but not on screen: clipped away by an ancestor (the
 * "visually hidden" pattern: a 1px box with overflow hidden, `clip-path: inset(50%)` or
 * `clip: rect(0 0 0 0)`), drawn under 2px wide or tall, or moved off the page.
 */
export function isHiddenPiece(p: LabelPiece): boolean {
  if (p.kind !== 'text') return false;
  if (p.offscreen) return true;
  if (p.clips?.some(hidesAll)) return true;
  if (!p.text.trim() || p.width === undefined || p.height === undefined) return false;
  return p.width < 2 || p.height < 2;
}

/**
 * Icon fonts draw a word ("search", "arrow_back") as one picture through a ligature, or a
 * private-use character as an icon. Matched against the first family of the font stack.
 */
const ICON_FONT =
  /^(material (icons|symbols)|font ?awesome|fa (solid|regular|brands|light|thin|duotone)|line ?awesome|glyphicons|ionicons|icomoon|feather|bootstrap-icons|remixicon|tabler|phosphor|codicon|dashicons|fontello|lucide|octicons|boxicons|lineicons|themify|typicons|entypo|icofont|simple-line-icons|weathericons)|\bicons?\b/i;

/** The first family of a computed `font-family` stack, without quotes. */
export function primaryFontFamily(fontFamily: string): string {
  return (fontFamily.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '');
}

/** True when the font is a known icon font. */
export const isIconFont = (fontFamily: string): boolean =>
  ICON_FONT.test(primaryFontFamily(fontFamily));

/** Letters narrow enough that a short word of only these fits in about one em. */
const NARROW = /^[fijlrtI1!|'.:,;]+$/;

/**
 * True when the piece is an icon rather than words: its font is a known icon font, or it is one
 * word of four or more letters (with at least one letter of ordinary width) drawn about one em
 * square, which is what a ligature glyph looks like when the icon font has loaded.
 */
export function isIconPiece(p: LabelPiece): boolean {
  if (p.kind !== 'text' || p.from === 'value' || !/\p{L}/u.test(p.text)) return false;
  if (p.fontFamily && isIconFont(p.fontFamily)) return true;
  const word = p.text.trim();
  if (p.width === undefined || !p.fontSize || !/^[\p{L}_]{4,}$/u.test(word) || NARROW.test(word))
    return false;
  return p.width <= p.fontSize * 1.1;
}

/**
 * The label a sighted user reads, from the rendered pieces: hidden pieces are dropped, icon
 * pieces become a space, and each block starts a new line. Spacing inside a line is collapsed.
 */
export function renderedLabelText(pieces: readonly LabelPiece[]): string {
  const lines: string[] = [];
  let line = '';
  for (const p of pieces) {
    if (p.kind === 'break') {
      lines.push(line);
      line = '';
    } else if (!isHiddenPiece(p)) {
      line += isIconPiece(p) ? ' ' : (p as TextPiece).text;
    }
  }
  lines.push(line);
  return lines
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * The label without a hint in parentheses at its end: "Date (YYYY-MM-DD)" becomes "Date".
 * Understanding 2.5.3 lets parenthetical text count as a description left out of the name. The
 * label is returned unchanged when there is no such hint, or nothing would be left without it.
 */
export function stripTrailingHint(label: string): string {
  // Parsed by hand, not with a regex: page text is untrusted, and a pattern such as
  // /\s*\([^()]*\)\s*$/ takes quadratic time on a long run of spaces after a "(".
  const trimmed = label.trim();
  if (!trimmed.endsWith(')')) return trimmed;
  const open = trimmed.lastIndexOf('(');
  // The hint is the last "(" up to the final ")", with no other ")" between them.
  if (open < 0 || trimmed.indexOf(')', open) !== trimmed.length - 1) return trimmed;
  const core = trimmed.slice(0, open).trim();
  return /[\p{L}\p{N}]/u.test(core) ? core : trimmed;
}

const words = (text: string): string[] =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

/**
 * A name to suggest for a control whose accessible name lacks its visible label. It starts with
 * the visible text, as Understanding 2.5.3 recommends, and keeps the extra words of the current
 * name when they can be told apart:
 *
 * - every visible word is already in the name, in another order or split by other words: the
 *   visible text, then the words the name had after them ("Buy this item now" for "Buy now"
 *   becomes "Buy now"; "Download the specification" becomes "Download specification");
 * - the visible label holds digits or symbols ("2×2=4"): the visible text alone, because the name
 *   spelled them out and its words can't be lined up;
 * - otherwise the visible text replaces the name's first words ("Find products" for "Search"
 *   becomes "Search products"; "Learn more about pricing" for "Read more" becomes "Read more
 *   about pricing").
 */
export function suggestName(visible: string, current: string): string {
  const label = stripTrailingHint(visible.replace(/\s+/g, ' ').trim());
  const vw = words(label);
  if (vw.length === 0) return current.trim();
  const tokens = current.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const tw = tokens.map((t) => words(t).join(' '));
  const join = (tail: string[]) => [label, ...tail].join(' ').trim();
  const inVisible = new Set(vw);
  const lastShared = tw.reduce((last, w, i) => (inVisible.has(w) ? i : last), -1);
  if (vw.every((w) => tw.includes(w))) return join(tokens.slice(lastShared + 1));
  if (/[\p{N}\p{S}]/u.test(label)) return label;
  if (tokens.length <= vw.length) return label;
  return join(tokens.slice(Math.max(vw.length, lastShared + 1)));
}
