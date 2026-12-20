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
  /**
   * For a control whose name is built from several visible pieces (`aria-labelledby` with more
   * than one id, or text that CSS reorders inside it): the pieces in the order the name uses.
   */
  nameParts?: NamePart[];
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

export interface ReorderedContainer {
  container: string;
  /** What moved the items, each cause once: "float: right", "order: 2, order: 3". */
  kind: string;
  direction: Direction;
  /** The container's moved children, as spoken (first phrase of each), in reading order. */
  spoken: Array<{ item: string; phrase: string; rect: Rect }>;
  /** The same children in the order they appear on screen. */
  visual: Array<{ item: string; phrase: string; rect: Rect }>;
}

/**
 * Containers whose CSS shows their children in a different order than a screen reader reads
 * them: a reversed flex direction, `order`, explicit grid placement, or (compared by geometry)
 * floats, absolute or offset positioning and translations. Each child counts once, with the box
 * of the child itself, and only visible children with something spoken take part.
 */
export function findReorderedContainers(items: readonly SpokenItem[]): ReorderedContainer[] {
  const texts = new Set<object>();
  const byContainer = new Map<
    string,
    {
      kinds: string[];
      direction: Direction;
      children: Map<string, { item: string; phrase: string; rect: Rect }>;
    }
  >();
  for (const it of items) {
    if (!it.reorder || !it.rect || isEndPhrase(it.phrase) || !clean(it.phrase)) continue;
    const c = byContainer.get(it.reorder.container) ?? {
      kinds: [] as string[],
      direction: it.reorder.direction ?? 'ltr',
      children: new Map(),
    };
    byContainer.set(it.reorder.container, c);
    if (!c.kinds.includes(it.reorder.kind)) c.kinds.push(it.reorder.kind);
    const child = c.children.get(it.reorder.item);
    if (child) {
      child.rect = union(child.rect, it.rect);
      // Prefer the child's words to its role ("Step 1: ..." over "paragraph").
      if (it.text && !texts.has(child)) {
        child.phrase = clean(it.phrase);
        texts.add(child);
      }
    } else {
      const added = { item: it.reorder.item, phrase: clean(it.phrase), rect: it.rect };
      c.children.set(it.reorder.item, added);
      if (it.text) texts.add(added);
    }
  }
  const out: ReorderedContainer[] = [];
  for (const [container, { kinds, direction, children }] of byContainer) {
    const spoken = [...children.values()];
    if (spoken.length < 2 || !visualOrderDiffers(spoken, direction)) continue;
    const visual = visualOrder(spoken, direction);
    out.push({ container, kind: kinds.slice(0, 4).join(', '), direction, spoken, visual });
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
  { kind: 'empty'; heading: Heading } | { kind: 'skipped'; heading: Heading; previous: Heading };

/**
 * What heading navigation reveals: headings that are announced with no text, and headings that
 * go more than one level deeper than the heading before them (h2 then h4), so the outline a
 * screen reader user builds from the "H" key has a hole in it.
 */
export function outlineProblems(headings: readonly Heading[]): OutlineProblem[] {
  const out: OutlineProblem[] = [];
  let previous: Heading | undefined;
  for (const h of headings) {
    if (!h.name) out.push({ kind: 'empty', heading: h });
    else if (previous && h.level > previous.level + 1)
      out.push({ kind: 'skipped', heading: h, previous });
    if (h.name) previous = h;
  }
  return out;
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
