/**
 * Pure analysis of what a screen reader would speak (from the virtual screen reader walk in
 * `virtual-reader.ts`). No browser I/O here, so every check unit-tests on plain data.
 */
import type { Rect } from '@clear-a11y/core';

/** Where CSS moves an element away from its place in the DOM (and so in the reading order). */
export interface Reorder {
  /** The moved element: a child of `container`. */
  item: string;
  container: string;
  /**
   * e.g. "flex-direction: column-reverse", "order: 2", "grid placement", "float: right",
   * "position: absolute", "transform: translate".
   */
  kind: string;
  /** The container's writing direction; on a right-to-left page a line is read right to left. */
  direction?: Direction;
}

/**
 * An element CSS leaves in place, in a flex or grid container that moves another of its children
 * with `order` or explicit grid placement (a lone `order: -1` that draws one box ahead of its
 * siblings). Recorded so the moved child is compared with its siblings, not only with other moved
 * children.
 */
export interface SiblingOf {
  /** The unmoved child of `container` the stop is inside. */
  item: string;
  container: string;
  direction?: Direction;
}

/** Writing direction of a line of boxes. */
export type Direction = 'ltr' | 'rtl';

/** One stop of the virtual cursor. */
export interface SpokenStop {
  /** What the screen reader says there, e.g. "heading, Shop, level 1". */
  phrase: string;
  /** The element (for a text stop, its parent element). */
  selector?: string;
  /** The stop is a run of text, not an element. */
  text?: boolean;
  /** Where it is on screen (document coordinates); absent when it isn't visible. */
  rect?: Rect;
  reorder?: Reorder;
  /** Inside an unmoved child of a container that moves another child (see `SiblingOf`). */
  sibling?: SiblingOf;
  /**
   * For a control whose name is built from several visible pieces (`aria-labelledby` with more
   * than one id, or text that CSS reorders inside it): the pieces in the order the name uses.
   */
  nameParts?: NamePart[];
  /**
   * The `value` of a `<button>` element. The virtual reader speaks it after the name ("button,
   * Cancel, cancel"); real screen readers don't, because only `<input type="button|submit|reset">`
   * uses its value as the name. `readWithVirtualScreenReader` takes it out of the phrase
   * (`withoutButtonValue`) and drops this field.
   */
  buttonValue?: string;
}

export interface SpokenItem extends SpokenStop {
  index: number;
}

export interface VirtualReading {
  /** Reading the whole page with "next item", in order. */
  items: SpokenItem[];
  /** Navigating by heading from the top. */
  headings: SpokenStop[];
  /** Navigating by landmark from the top. */
  landmarks: SpokenStop[];
  /** The walk hit its stop limit before the end of the document. */
  truncated: boolean;
}

/** "end of navigation, Main" and the like: the reader leaving a container, not content. */
export const isEndPhrase = (phrase: string): boolean => /^end of /.test(phrase);

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------------------------
// Visual order

/** Pixels of tolerance: boxes this close are on the same line. */
const SLOP = 2;

/**
 * True when box `b` comes before box `a` on screen in top-to-bottom reading: `b` is entirely
 * above `a`, or on the same line and entirely before it in the line's direction (to its left on
 * a left-to-right page, to its right on a right-to-left one).
 */
export function visuallyBefore(b: Rect, a: Rect, direction: Direction = 'ltr'): boolean {
  if (b.y + b.height <= a.y + SLOP) return true;
  if (a.y + a.height <= b.y + SLOP) return false;
  const overlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  const sameLine = overlap >= Math.min(a.height, b.height) / 2;
  if (!sameLine) return false;
  return direction === 'rtl' ? b.x + SLOP >= a.x + a.width : b.x + b.width <= a.x + SLOP;
}

/** Sorts boxes into visual reading order (a stable insertion sort using `visuallyBefore`). */
export function visualOrder<T extends { rect: Rect }>(
  items: readonly T[],
  direction: Direction = 'ltr',
): T[] {
  const out: T[] = [];
  for (const item of items) {
    let i = out.length;
    while (i > 0 && visuallyBefore(item.rect, out[i - 1]!.rect, direction)) i--;
    out.splice(i, 0, item);
  }
  return out;
}

/**
 * True when boxes listed in reading order (the order a screen reader speaks them) appear on
 * screen in a different order: top to bottom, then along the line in `direction`. Geometry only,
 * so it works the same whatever CSS moved them (flex, grid, floats, positioning, transforms).
 */
export function visualOrderDiffers(
  items: ReadonlyArray<{ rect: Rect }>,
  direction: Direction = 'ltr',
): boolean {
  const visual = visualOrder(items, direction);
  return visual.some((v, i) => v !== items[i]);
}

// ---------------------------------------------------------------------------------------------
// at/reading-order

/** One moved child of a reordered container. */
export interface ReorderedChild {
  item: string;
  /** The child's first words (its first run of text, or its first phrase when it has none). */
  phrase: string;
  rect: Rect;
  /**
   * Everything the reader says inside the child, in reading order (at most `MAX_CHILD_STOPS`):
   * tells a child that is only a control and its label from one with content of its own.
   */
  stops: Array<{ phrase: string; text: boolean }>;
  /**
   * The child isn't moved itself: it is a sibling CSS leaves in place, compared with a child that
   * `order` or grid placement moves (see `SiblingOf`). Absent for moved children.
   */
  sibling?: true;
}

/** Stops kept for each moved child: enough to see what it holds, bounded on any page. */
export const MAX_CHILD_STOPS = 40;

export interface ReorderedContainer {
  container: string;
  /** What moved the items, each cause once: "float: right", "order: 2, order: 3". */
  kind: string;
  direction: Direction;
  /**
   * The container's moved children, as spoken (first phrase of each), in reading order. When
   * `order` or grid placement moves only some children, their unmoved siblings are here too
   * (marked `sibling`).
   */
  spoken: ReorderedChild[];
  /** The same children in the order they appear on screen. */
  visual: ReorderedChild[];
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * True when a child says nothing a reader takes in: no run of text with a letter or a digit
 * ("❦", "•", "—"), and no named element ("separator" and "paragraph" are roles alone, while
 * "image, Router" and "button, Reset" have a name after the comma). Such a child moved among its
 * siblings, or left among moved ones, doesn't change what the group means.
 */
export function isDecorativeChild(child: Pick<ReorderedChild, 'stops'>): boolean {
  return !child.stops.some((s) =>
    s.text ? LETTER_OR_DIGIT.test(s.phrase) : s.phrase.includes(','),
  );
}

/** Roles of pictures: a moved picture with no words of its own doesn't change what is read. */
const PICTURE_ROLES = new Set(['image', 'img', 'graphic', 'figure']);

/**
 * True when a child says something in words: a run of text with a letter or a digit, or a named
 * element that isn't a picture ("heading, Steps, level 2", "button, Reset"). A card's photo drawn
 * above its heading with `order: -1` (the heading first in the DOM, a common pattern) has none.
 */
export function saysWords(child: Pick<ReorderedChild, 'stops'>): boolean {
  return child.stops.some((s) => {
    if (s.text) return LETTER_OR_DIGIT.test(s.phrase);
    const comma = s.phrase.indexOf(',');
    if (comma < 0) return false;
    return !PICTURE_ROLES.has(s.phrase.slice(0, comma).trim().toLowerCase());
  });
}

/**
 * True when at least one moved child (by default, any child not marked `sibling`; `moves` narrows
 * it) is read on a different side of another child than it is shown: the move changes the
 * relative order. Pairs of two unmoved siblings don't count, so a lone `order: 1` on the last
 * child, which stays last, is fine.
 */
export function movedOutOfPlace(
  spoken: readonly ReorderedChild[],
  visual: readonly ReorderedChild[],
  moves: (child: ReorderedChild) => boolean = (c) => !c.sibling,
): boolean {
  const shownAt = new Map(visual.map((v, i) => [v, i]));
  for (let i = 0; i < spoken.length; i++) {
    if (!moves(spoken[i]!)) continue;
    const mi = shownAt.get(spoken[i]!) ?? i;
    for (let j = 0; j < spoken.length; j++) {
      if (j === i) continue;
      const oj = shownAt.get(spoken[j]!) ?? j;
      if (i < j !== mi < oj) return true;
    }
  }
  return false;
}

/**
 * Containers whose CSS shows their children in a different order than a screen reader reads
 * them: a reversed flex direction, `order`, explicit grid placement, or (compared by geometry)
 * floats, absolute or offset positioning and translations. Each child counts once, with the box
 * of the child itself, and only visible children with something spoken take part.
 *
 * When `order` or explicit grid placement moves only some children of a flex or grid container,
 * their unmoved siblings (stops with `sibling`) take part too, so a lone `order: -1` that draws
 * one box ahead of the rest is compared with the rest. In such a container, children that say
 * nothing (`isDecorativeChild`) are left out, and it is reported only when a moved child with
 * words of its own (`saysWords`) changes its place relative to another child (`movedOutOfPlace`).
 */
export function findReorderedContainers(items: readonly SpokenItem[]): ReorderedContainer[] {
  const texts = new Set<object>();
  const byContainer = new Map<
    string,
    {
      direction: Direction;
      children: Map<string, ReorderedChild>;
      /** What moved each moved child (the first cause seen for it). */
      kinds: Map<string, string>;
    }
  >();
  const add = (
    it: SpokenItem,
    move: { item: string; container: string; direction?: Direction },
    kind: string | undefined,
  ) => {
    const c = byContainer.get(move.container) ?? {
      direction: move.direction ?? 'ltr',
      children: new Map<string, ReorderedChild>(),
      kinds: new Map<string, string>(),
    };
    byContainer.set(move.container, c);
    if (kind !== undefined && !c.kinds.has(move.item)) c.kinds.set(move.item, kind);
    const child = c.children.get(move.item);
    const stop = { phrase: clean(it.phrase), text: !!it.text };
    if (child) {
      child.rect = union(child.rect, it.rect!);
      if (child.stops.length < MAX_CHILD_STOPS) child.stops.push(stop);
      // Prefer the child's words to its role ("Step 1: ..." over "paragraph").
      if (it.text && !texts.has(child)) {
        child.phrase = clean(it.phrase);
        texts.add(child);
      }
    } else {
      const added: ReorderedChild = {
        item: move.item,
        phrase: clean(it.phrase),
        rect: it.rect!,
        stops: [stop],
        ...(kind === undefined ? { sibling: true as const } : {}),
      };
      c.children.set(move.item, added);
      if (it.text) texts.add(added);
    }
  };
  for (const it of items) {
    if (!it.rect || isEndPhrase(it.phrase) || !clean(it.phrase)) continue;
    if (it.reorder) add(it, it.reorder, it.reorder.kind);
    if (it.sibling) add(it, it.sibling, undefined);
  }
  const out: ReorderedContainer[] = [];
  for (const [container, { direction, children, kinds }] of byContainer) {
    let spoken = [...children.values()];
    const withSiblings = spoken.some((s) => s.sibling);
    if (withSiblings) spoken = spoken.filter((s) => !isDecorativeChild(s));
    const movedKinds: string[] = [];
    for (const s of spoken) {
      const kind = kinds.get(s.item);
      if (!s.sibling && kind !== undefined && !movedKinds.includes(kind)) movedKinds.push(kind);
    }
    if (!movedKinds.length || spoken.length < 2) continue;
    const visual = visualOrder(spoken, direction);
    // With siblings, only a moved child with words of its own can change what is read.
    const changed = withSiblings
      ? movedOutOfPlace(spoken, visual, (c) => !c.sibling && saysWords(c))
      : visualOrderDiffers(spoken, direction);
    if (!changed) continue;
    out.push({ container, kind: movedKinds.slice(0, 4).join(', '), direction, spoken, visual });
  }
  return out;
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

// ---------------------------------------------------------------------------------------------
// at/heading-outline

export interface Heading {
  level: number;
  name: string;
  selector?: string;
}

/** Parses "heading, Shop, level 1" (and "heading, level 2" for an empty heading). */
export function parseHeading(phrase: string): Heading | undefined {
  const m = /^heading(?:, (.*))?, level (\d)$/.exec(clean(phrase));
  if (!m) return undefined;
  return { level: Number(m[2]), name: clean(m[1] ?? '') };
}

export type OutlineProblem =
  | { kind: 'empty'; heading: Heading }
  | { kind: 'skipped'; heading: Heading; previous: Heading; lone?: true }
  | { kind: 'duplicate'; heading: Heading; first: Heading; parent?: Heading }
  | { kind: 'generic'; heading: Heading; wording: GenericWording };

/**
 * What heading navigation reveals: headings that are announced with no text, headings that go
 * more than one level deeper than the heading before them (h2 then h4), so the outline a screen
 * reader user builds from the "H" key has a hole in it, short headings with the same words at the
 * same level in one section ("Details", "Details"), and headings whose words name no topic
 * ("Section 1", "Heading", "More"; see `genericHeading`).
 *
 * A skip is marked `lone` when it goes from the page's top level straight to the only heading
 * below that level (an h1 and a single h4): there are no sibling or child sections for the missing
 * level to break, so it is listed but doesn't ask the outline question on its own
 * (`asksOutlineQuestion`).
 */
export function outlineProblems(headings: readonly Heading[]): OutlineProblem[] {
  const out: OutlineProblem[] = [];
  const top = headings.reduce((min, h) => Math.min(min, h.level), Infinity);
  const belowTop = headings.filter((h) => h.level > top).length;
  let previous: Heading | undefined;
  // The open sections: the last heading seen at each level, so a heading's parent is the nearest
  // one above it with a lower level.
  const open: Heading[] = [];
  // First heading seen for each parent, level and wording.
  const seen = new Map<Heading | undefined, Map<string, Heading>>();
  for (const h of headings) {
    if (!h.name) out.push({ kind: 'empty', heading: h });
    else if (previous && h.level > previous.level + 1)
      out.push({
        kind: 'skipped',
        heading: h,
        previous,
        ...(previous.level === top && belowTop === 1 ? { lone: true as const } : {}),
      });
    if (!h.name) continue;
    previous = h;
    while (open.length && open[open.length - 1]!.level >= h.level) open.pop();
    const parent = open[open.length - 1];
    const key = `${h.level}\u0000${headingKey(h.name)}`;
    const siblings = seen.get(parent) ?? new Map<string, Heading>();
    seen.set(parent, siblings);
    const first = siblings.get(key);
    if (first && isSectionName(h.name))
      out.push({ kind: 'duplicate', heading: h, first, ...(parent ? { parent } : {}) });
    else if (!first) siblings.set(key, h);
    const wording = genericHeading(h.name);
    if (wording) out.push({ kind: 'generic', heading: h, wording });
    open.push(h);
  }
  return out;
}

const headingKey = (name: string) => clean(name).toLowerCase();

/** Most words a repeated heading can have and still read as a section name ("Details", "More info"). */
const SECTION_NAME_WORDS = 4;

/**
 * Short headings name sections; a long heading that repeats is usually an item in a list whose
 * content repeats (two results or findings with the same title), told apart by the list.
 */
const isSectionName = (name: string) => clean(name).split(' ').length <= SECTION_NAME_WORDS;

/**
 * How a heading's words fail to name a topic:
 * - `placeholder`: text left over from a template ("Heading", "Title", "Untitled", "Lorem ipsum").
 * - `numbered`: a generic word and a number ("Section 1", "Part II", "Item 3").
 * - `vague`: a generic word on its own ("More", "Details", "Info"). Sometimes fine in context, so
 *   it is listed in the outline question but never asks one on its own.
 *
 * The word lists live here until a shared list of vague phrases exists (see #195).
 */
export type GenericWording = 'placeholder' | 'numbered' | 'vague';

const PLACEHOLDER_HEADINGS = new Set([
  'heading',
  'subheading',
  'header',
  'title',
  'subtitle',
  'untitled',
  'heading text',
  'section title',
  'section heading',
  'title here',
  'heading here',
  'your heading here',
  'your title here',
  'placeholder',
  'tbd',
  'todo',
]);

const GENERIC_WORDS = new Set([
  'section',
  'part',
  'item',
  'block',
  'panel',
  'module',
  'content',
  'text',
  'info',
  'information',
  'details',
  'more',
  'misc',
  'miscellaneous',
  'other',
  'stuff',
]);

/** "1", "12", "II", "iv", "A": what follows a generic word in a numbered heading. */
function isOrdinal(word: string): boolean {
  if (word.length === 0 || word.length > 5) return false;
  if ([...word].every((c) => c >= '0' && c <= '9')) return true;
  if ([...word].every((c) => 'ivx'.includes(c))) return true;
  return word.length === 1 && word >= 'a' && word <= 'z';
}

/** Whether a heading's words name no topic, and how (see `GenericWording`). Pure, no regex on page text. */
export function genericHeading(name: string): GenericWording | undefined {
  const words = headingKey(name)
    .split(' ')
    .map((w) => {
      let end = w.length;
      while (end > 0 && ':.#'.includes(w.charAt(end - 1))) end--;
      let start = 0;
      while (start < end && w.charAt(start) === '#') start++;
      return w.slice(start, end);
    })
    .filter(Boolean);
  if (words.length === 0 || words.length > 6) return undefined;
  const text = words.join(' ');
  if (PLACEHOLDER_HEADINGS.has(text) || text.startsWith('lorem ipsum')) return 'placeholder';
  const [first, second] = words;
  if (words.length === 2 && PLACEHOLDER_HEADINGS.has(first!) && isOrdinal(second!))
    return 'placeholder';
  if (words.length === 1 && GENERIC_WORDS.has(first!)) return 'vague';
  if (words.length === 2 && GENERIC_WORDS.has(first!) && isOrdinal(second!)) return 'numbered';
  return undefined;
}

/**
 * True for problems that ask the outline question on their own. Vague words and a lone skip (the
 * page's title heading, then a single deeper heading) only join a question another problem asks.
 * So do template leftovers ("Heading 2", "Lorem ipsum"): `at/template-text-left` reports each of
 * them on its own (`leftoverText`), so asking about them again would be two findings for one
 * heading.
 */
export const asksOutlineQuestion = (p: OutlineProblem): boolean =>
  (p.kind === 'skipped' && !p.lone) ||
  p.kind === 'duplicate' ||
  (p.kind === 'generic' && p.wording === 'numbered');

// ---------------------------------------------------------------------------------------------
// at/template-text-left

/**
 * How a label, name or heading is text left over from a template:
 * - `placeholder`: a template's stand-in words ("Label", "Button", "Heading 2", "Lorem ipsum").
 * - `token`: a template variable the page never filled in (`{{label}}`, `${title}`, `{name}`).
 * - `missing-value`: what code prints for a value that isn't there (`undefined`, `null`, `NaN`,
 *   `[object Object]`).
 */
export type LeftoverKind = 'placeholder' | 'token' | 'missing-value';

/** Where the text is read: a heading, a form field's label, or the name of another control. */
export type LeftoverPlace = 'heading' | 'field' | 'control';

/**
 * Stand-in words for a field's label. Words that are real labels in some forms are left out:
 * "Title" (Mr, Ms), "Link" (a share-link field), "Text", "Input" and "Field" (converters and
 * filter builders).
 */
const PLACEHOLDER_LABELS = new Set([
  'label',
  'field label',
  'input label',
  'form label',
  'label text',
  'label here',
  'your label',
  'your label here',
  'label goes here',
  'enter label',
  'placeholder',
  'placeholder text',
]);

/**
 * Stand-in words for the name of a button, link or other control. "Label", "Title" and "Heading"
 * are left out: they name real actions (apply a label, sort by title, a text editor's heading
 * button). So is "Link": test pages and demos use it for links that are not the point.
 */
const PLACEHOLDER_NAMES = new Set([
  'button',
  'button text',
  'button label',
  'link text',
  'placeholder',
  'placeholder text',
]);

/**
 * Template-only words that `genericHeading` counts as placeholders but that are real headings in
 * some pages: "Todo" is the first column of a task board.
 */
const REAL_HEADINGS = new Set(['todo', 'to do']);

/** Longest text read. Every listed word is far shorter, so longer text is never a leftover. */
const MAX_LEFTOVER_CHARS = 200;

/** Text with whitespace collapsed and a trailing ":" or required "*" taken off. No regex. */
function leftoverKey(text: string): string {
  const one = clean(text.slice(0, MAX_LEFTOVER_CHARS * 2));
  let end = one.length;
  while (end > 0 && ' :*'.includes(one.charAt(end - 1))) end--;
  return one.slice(0, end);
}

/** `undefined`, `null`, `NaN` as code prints them, one or more times ("undefined undefined"). */
const MISSING_VALUES = new Set(['undefined', 'null', 'NaN']);

/** Letters, digits and the separators of a variable path (`user.first_name`, `item-title`). */
const isPathChar = (c: string) =>
  (c >= 'a' && c <= 'z') ||
  (c >= 'A' && c <= 'Z') ||
  (c >= '0' && c <= '9') ||
  c === '_' ||
  c === '.' ||
  c === '-' ||
  c === '$';

/** A whole template variable: `{{ … }}`, `{% … %}`, `<% … %>`, `${…}`, `#{…}`, or `{path}`. */
function isTemplateToken(text: string): boolean {
  const pairs: Array<[string, string]> = [
    ['{{', '}}'],
    ['{%', '%}'],
    ['<%', '%>'],
    ['${', '}'],
    ['#{', '}'],
  ];
  for (const [open, close] of pairs) {
    if (
      text.length > open.length + close.length &&
      text.startsWith(open) &&
      text.endsWith(close) &&
      text.slice(open.length, -close.length).trim().length > 0
    )
      return true;
  }
  // `{name}`: one variable path in single braces, as i18n and component templates write it.
  if (text.length < 3 || text.charAt(0) !== '{' || text.charAt(text.length - 1) !== '}')
    return false;
  const inner = text.slice(1, -1);
  return (
    [...inner].every(isPathChar) &&
    [...inner].some((c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'))
  );
}

/**
 * Whether a heading, field label or control name is text left over from a template, and how
 * (see `LeftoverKind`). Matches the whole text only, after collapsing whitespace and taking off a
 * trailing ":" or "*": "Title deeds" and "Label printer settings" are real words that start with a
 * template word. Stand-in words are compared without case; `undefined`, `null` and `NaN` only as
 * code prints them, so "Nan" (a name) and "Null" stay. Headings reuse `genericHeading`'s
 * placeholders ("Heading", "Heading 2", "Untitled"). Pure, and no regex runs on page text.
 */
export function leftoverText(text: string, place: LeftoverPlace): LeftoverKind | undefined {
  if (text.length > MAX_LEFTOVER_CHARS * 4) return undefined;
  const key = leftoverKey(text);
  if (!key || key.length > MAX_LEFTOVER_CHARS) return undefined;
  if (isTemplateToken(key)) return 'token';
  const words = key.split(' ');
  if (words.every((w) => MISSING_VALUES.has(w))) return 'missing-value';
  if (words.every((w) => w === '[object' || w === 'Object]') && key.includes('[object Object]'))
    return 'missing-value';
  const lower = key.toLowerCase();
  if (lower.startsWith('lorem ipsum')) return 'placeholder';
  if (place === 'heading') {
    if (REAL_HEADINGS.has(lower)) return undefined;
    return genericHeading(key) === 'placeholder' ? 'placeholder' : undefined;
  }
  if (place === 'field') {
    if (PLACEHOLDER_LABELS.has(lower)) return 'placeholder';
    // "Label 2", "Field 3": a stand-in word and a number.
    const [first, second] = lower.split(' ');
    if (words.length === 2 && (first === 'label' || first === 'field') && isOrdinal(second!))
      return 'placeholder';
    return undefined;
  }
  return PLACEHOLDER_NAMES.has(lower) ? 'placeholder' : undefined;
}

/**
 * The start of the section under a heading, from the linear reading: the text read after the
 * heading and before the next one, up to the end of its first sentence (at most `max` characters).
 * A starting point for a better heading.
 */
export function sectionLead(
  items: readonly SpokenItem[],
  selector: string,
  max = 120,
): string | undefined {
  const isHeading = (it: SpokenItem) => !it.text && it.phrase.startsWith('heading,');
  const start = items.findIndex((it) => it.selector === selector && isHeading(it));
  if (start < 0) return undefined;
  // The heading's own words are read as text stops inside it, up to "end of heading".
  let from = start + 1;
  for (let i = from; i < items.length && i < start + 20; i++) {
    const it = items[i]!;
    if (isHeading(it)) break;
    if (!it.text && it.phrase.startsWith('end of heading')) {
      from = i + 1;
      break;
    }
  }
  let text = '';
  for (let i = from; i < items.length && text.length < max * 2; i++) {
    const it = items[i]!;
    if (isHeading(it)) break;
    if (!it.text || it.selector === selector) continue;
    text = text ? `${text} ${clean(it.phrase)}` : clean(it.phrase);
  }
  if (!text) return undefined;
  for (let i = 0; i < text.length - 1 && i < max; i++) {
    if ('.!?'.includes(text.charAt(i)) && text.charAt(i + 1) === ' ') return text.slice(0, i + 1);
  }
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export const outlineText = (headings: readonly Heading[]): string =>
  headings
    .map((h) => `${'  '.repeat(Math.max(0, h.level - 1))}h${h.level} ${h.name || '(empty)'}`)
    .join('\n');

// ---------------------------------------------------------------------------------------------
// at/landmark-navigation

export interface Landmark {
  role: string;
  name: string;
  selector?: string;
}

const LANDMARK_ROLES = [
  'banner',
  'complementary',
  'contentinfo',
  'form',
  'main',
  'navigation',
  'region',
  'search',
];

/** Roles that are landmarks only when they have an accessible name. */
const NAMED_ONLY = new Set(['form', 'region']);

/** Parses "navigation, Main" or "banner" into a landmark; undefined for anything else. */
export function parseLandmark(phrase: string): Landmark | undefined {
  const [role, ...rest] = clean(phrase).split(', ');
  if (!role || !LANDMARK_ROLES.includes(role)) return undefined;
  return { role, name: clean(rest.join(', ')) };
}

/**
 * Landmarks a screen reader user can't tell apart: two or more of the same role announced with
 * the same name (or none), like "navigation", "navigation". Returns each later duplicate with
 * the landmarks it is confused with. `banner`, `main` and `contentinfo` normally appear once, so
 * a repeat of those counts too. A `form` or `region` without a name is not a landmark (HTML-AAM,
 * WAI-ARIA), so real screen readers don't list it, even though the virtual one says "form".
 */
export function duplicateLandmarks(
  landmarks: readonly Landmark[],
): Array<{ landmark: Landmark; same: Landmark[] }> {
  const seen = new Map<string, Landmark[]>();
  const out: Array<{ landmark: Landmark; same: Landmark[] }> = [];
  for (const l of landmarks) {
    if (NAMED_ONLY.has(l.role) && !l.name) continue;
    const key = `${l.role}|${l.name.toLowerCase()}`;
    const earlier = seen.get(key) ?? [];
    if (earlier.length) out.push({ landmark: l, same: [...earlier] });
    seen.set(key, [...earlier, l]);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// at/announcement-redundant

/**
 * The phrase without a `<button>`'s value, which the virtual reader speaks after the name
 * ("button, Cancel, cancel" -> "button, Cancel") and real screen readers don't. The phrase is the
 * role, name, value, description and states joined with ", ". The value is taken out only after
 * the name: when the name is the same as the value, or empty, the reader says the value once,
 * right after the role, and that is left alone.
 */
export function withoutButtonValue(phrase: string, value: string | undefined): string {
  if (!value) return phrase;
  const role = phrase.indexOf(', ');
  if (role < 0) return phrase;
  const needle = `, ${value}`;
  for (let at = phrase.indexOf(needle, role + 1); at >= 0; at = phrase.indexOf(needle, at + 1)) {
    const end = at + needle.length;
    if (end === phrase.length || phrase.startsWith(', ', end)) {
      return phrase.slice(0, at) + phrase.slice(end);
    }
  }
  return phrase;
}

const ROLE_PREFIX =
  /^(link|button|image|img|graphic|figure|heading|checkbox|radio|switch|tab|menuitem|option|textbox|combobox)(?:, |$)/;

/** The text part of a phrase: "link, Cart" -> "Cart". */
export function spokenText(phrase: string): string {
  const p = clean(phrase);
  const m = ROLE_PREFIX.exec(p);
  return m ? clean(p.slice(m[0].length).replace(/, level \d$/, '')) : p;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** True when a name is the same words said twice: "Cart Cart", "Jane Doe Jane Doe". */
export function isDoubled(name: string): boolean {
  const words = norm(name).split(' ').filter(Boolean);
  if (words.length < 2 || words.length % 2) return false;
  const half = words.length / 2;
  return words.slice(0, half).join(' ') === words.slice(half).join(' ');
}

export type Redundancy =
  | { kind: 'doubled-name'; item: SpokenItem }
  | { kind: 'repeated'; item: SpokenItem; text: SpokenItem }
  | { kind: 'verbose'; item: SpokenItem; words: number };

const IMAGE = /^(image|img|graphic)(, |$)/;
const CONTROL = /^(link|button)(, |$)/;
/** A link or button name longer than this many words is read in full on every visit. */
export const VERBOSE_WORDS = 25;

/**
 * Announcements a screen reader user hears twice or at length:
 * - a link or button whose name is the same words twice (an icon's alt text repeats its text);
 * - an image followed by the same words as text (alt text duplicating a caption or name);
 * - a link or button whose name runs past `VERBOSE_WORDS` words (a whole card as a link name).
 */
export function findRedundancies(items: readonly SpokenItem[]): Redundancy[] {
  const out: Redundancy[] = [];
  const reported = new Set<string>();
  const once = (r: Redundancy) => {
    const key = `${r.kind}|${r.item.selector ?? r.item.index}`;
    if (reported.has(key)) return;
    reported.add(key);
    out.push(r);
  };
  const doubled = new Set<string>();
  for (const it of items) {
    const phrase = clean(it.phrase);
    if (!CONTROL.test(phrase)) continue;
    const name = spokenText(phrase);
    if (isDoubled(name)) {
      once({ kind: 'doubled-name', item: it });
      if (it.selector) doubled.add(it.selector);
    }
    const words = norm(name).split(' ').filter(Boolean).length;
    if (words > VERBOSE_WORDS) once({ kind: 'verbose', item: it, words });
  }
  // An image and the nearest run of text after it (skipping the containers in between, like
  // "paragraph") saying the same words.
  items.forEach((it, i) => {
    if (!IMAGE.test(clean(it.phrase))) return;
    const alt = norm(spokenText(it.phrase));
    if (alt.length < 3) return;
    const next = items.slice(i + 1, i + 4).find((n) => n.text);
    if (!next || norm(next.phrase) !== alt) return;
    if (next.selector && doubled.has(next.selector)) return; // already the link's doubled name
    once({ kind: 'repeated', item: it, text: next });
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// at/announcement-order

/** One visible piece of a control's accessible name, in the order the name uses it. */
export interface NamePart {
  text: string;
  rect: Rect;
}

/**
 * True when the pieces a control's name is built from (its text, or the elements
 * `aria-labelledby` points at) are read in a different order than they appear on screen:
 * the button shows "Lamp" then "Qty 2" but is announced "Qty 2 Lamp".
 */
export function partsOutOfOrder(parts: readonly NamePart[]): boolean {
  const visible = parts.filter((p) => norm(p.text) && p.rect.width > 0 && p.rect.height > 0);
  if (visible.length < 2) return false;
  const visual = visualOrder(visible);
  return visual.some((p, i) => p !== visible[i]);
}
