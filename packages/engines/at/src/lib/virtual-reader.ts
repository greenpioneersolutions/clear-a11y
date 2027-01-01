import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { ensureHelpers, type Page } from '@clear-a11y/browser';
import type { Rect } from '@clear-a11y/core';
import {
  withoutButtonValue,
  type SpokenItem,
  type SpokenStop,
  type VirtualReading,
} from './spoken.js';

/**
 * Offline "what would be spoken" layer, using Guidepup's Virtual Screen Reader
 * (`@guidepup/virtual-screen-reader`, MIT). It walks the page's accessibility tree in the page
 * itself, the way a screen reader's virtual cursor does, and logs the phrase it would speak at
 * each stop. It is a model of a screen reader, not a real one: its own docs say it augments
 * real readers, so findings built on it are `likely` or `needs-review`, never `violation`.
 *
 * The package ships a self-contained browser bundle (an ES module). We turn its final export
 * clause into a window assignment and evaluate it through the DevTools protocol, which a page's
 * Content-Security-Policy does not block. Nothing is fetched: the bundle is read from disk.
 */

let bundle: string | undefined;

/** The browser bundle as a classic script that sets `window.__clearA11yVsr`. Cached. */
export function virtualReaderScript(): string {
  if (bundle) return bundle;
  const require = createRequire(import.meta.url);
  const source = readFileSync(
    require.resolve('@guidepup/virtual-screen-reader/browser.js'),
    'utf-8',
  );
  bundle = toClassicScript(source, '__clearA11yVsr');
  return bundle;
}

/** A plain JavaScript identifier: the only thing the export clause may contribute to code. */
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function identifier(name: string, what: string): string {
  if (!IDENTIFIER.test(name)) {
    throw new Error(`virtual screen reader bundle: ${what} "${name}" is not a plain identifier`);
  }
  return name;
}

/**
 * Pure: rewrites an ES module bundle that ends in `export{a as X,b as y}` into a script that
 * runs in a function scope and assigns `{X: a, y: b}` to `window[globalName]`. Throws when the
 * bundle has no export clause (a changed package layout must fail loudly, not silently), and
 * when a name in it, or `globalName`, is not a plain identifier: only identifiers become code.
 */
export function toClassicScript(source: string, globalName: string): string {
  const target = identifier(globalName, 'global name');
  const start = source.lastIndexOf('export{');
  const end = start < 0 ? -1 : source.indexOf('}', start);
  if (start < 0 || end < 0) throw new Error('virtual screen reader bundle has no export clause');
  const pairs = source
    .slice(start + 'export{'.length, end)
    .split(',')
    .map((p) => p.trim().split(/\s+as\s+/))
    .filter((p): p is [string, string] => p.length === 2 && Boolean(p[0]) && Boolean(p[1]))
    .map(([local, exported]) => [identifier(local, 'local name'), identifier(exported, 'export')]);
  if (!pairs.length) throw new Error('virtual screen reader bundle exports nothing');
  const body = source.slice(0, start) + source.slice(end + 1).replace(/;?\s*$/, '');
  const assign = `window.${target}={${pairs.map(([local, exported]) => `${exported}:${local}`).join(',')}};`;
  return `(function(){"use strict";${body.replace(/\/\/# sourceMappingURL=\S+/g, '')}\n${assign}})();`;
}

export interface WalkOptions {
  /** Stop after this many virtual cursor moves. */
  maxStops: number;
}

/**
 * Runs inside the page with the bundle loaded: walks the whole document with the virtual cursor
 * (like pressing the "next item" key until the end), then navigates by heading and by landmark
 * from the top. For every stop it records the phrase, the element (or the text node's parent),
 * where it is on screen, and the CSS that reorders it visually, if any. Self-contained. Throws
 * when the bundle or the helpers are missing (a page that replaced the `window` globals they
 * need): an empty reading would look like a page with nothing to read. Exported for tests.
 */
export async function walkInPage(opts: WalkOptions): Promise<VirtualReading> {
  type Vsr = {
    start(o: { container: Node }): Promise<void>;
    stop(): Promise<void>;
    next(): Promise<void>;
    perform(command: unknown): Promise<void>;
    commands: Record<string, unknown>;
    lastSpokenPhrase(): Promise<string>;
    activeNode: Node | null;
  };
  const w = window as unknown as {
    __clearA11yVsr?: { virtual: Vsr };
    __clearA11y?: { selector(el: Element): string; isVisible(el: Element): boolean };
  };
  const v = w.__clearA11yVsr?.virtual;
  const h = w.__clearA11y;
  if (!v) throw new Error('the virtual screen reader bundle is not loaded in the page');
  if (!h) throw new Error('the Clear A11Y page helpers are not installed in the page');

  const box = (r: DOMRect) => ({
    x: r.x + scrollX,
    y: r.y + scrollY,
    width: r.width,
    height: r.height,
  });

  const CONTROL =
    'a[href], button, [role=button], [role=link], [role=tab], [role=menuitem], [role=option], [role=checkbox], [role=radio], [role=switch]';
  /**
   * Landmarks, overlays and popups: where they sit on screen is not a reading sequence (a
   * sidebar beside the content, a menu or dialog over it).
   */
  const NOT_SEQUENCE =
    'nav, aside, main, header, footer, [role=navigation], [role=complementary], [role=main], [role=banner], [role=contentinfo], [role=search], [role=region], dialog, [role=dialog], [role=alertdialog], [role=tooltip], [role=menu], [role=listbox], [popover]';

  /** Text inside `el` that isn't part of a control: content a reader takes in, not a button. */
  const hasContentText = (el: Element) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(), i = 0; t && i < 200; t = walker.nextNode(), i++) {
      if (!(t.textContent ?? '').trim()) continue;
      const control = t.parentElement?.closest(CONTROL);
      if (!control || !el.contains(control)) return true;
    }
    return false;
  };

  /** A translation or offset counts when it moves a box by at least half its size (and 8 px). */
  const far = (dx: number, dy: number, r: DOMRect) =>
    Math.abs(dx) >= Math.max(8, r.width / 2) || Math.abs(dy) >= Math.max(8, r.height / 2);

  const geometryCache = new Map<Element, string | undefined>();
  /**
   * CSS on the element itself that can draw it away from its place in the flow: a float, absolute
   * positioning, or a relative offset or translation of at least half its size. Left out: fixed
   * and sticky boxes, which are pinned to the viewport (headers, sidebars, banners, chat buttons)
   * and have no place in the page's reading sequence; tiny and off-screen boxes (text only for
   * screen readers, skip links); controls (Tab order is checked by engine-keyboard); landmarks,
   * overlays and popups; boxes with no text of their own; and multi-column layout, which keeps
   * DOM order column by column.
   */
  const geometryKind = (node: Element, parent: Element, ps: CSSStyleDeclaration) => {
    if (geometryCache.has(node)) return geometryCache.get(node);
    const kind = ((): string | undefined => {
      const cs = getComputedStyle(node);
      if (cs.position === 'fixed' || cs.position === 'sticky') return undefined;
      const r = node.getBoundingClientRect();
      let k: string | undefined;
      if (cs.position === 'absolute') k = 'position: absolute';
      else if (cs.float !== 'none' && !ps.display.includes('flex') && !ps.display.includes('grid'))
        k = `float: ${cs.float}`;
      else {
        const px = (v: string) => parseFloat(v) || 0;
        if (
          cs.position === 'relative' &&
          far(px(cs.left) || -px(cs.right), px(cs.top) || -px(cs.bottom), r)
        )
          k = 'position: relative (offset)';
        else if (cs.transform !== 'none') {
          const m = new DOMMatrixReadOnly(cs.transform);
          if (far(m.e, m.f, r)) k = 'transform: translate';
        }
      }
      if (!k) return undefined;
      if (ps.columnCount !== 'auto' || ps.columnWidth !== 'auto') return undefined;
      if (r.width < 4 || r.height < 4 || r.right + scrollX <= 0 || r.bottom + scrollY <= 0)
        return undefined;
      if (node.closest(CONTROL) || node.matches(NOT_SEQUENCE) || node.querySelector(NOT_SEQUENCE))
        return undefined;
      if (parent.closest('[role=img], svg, math')) return undefined;
      return hasContentText(node) ? k : undefined;
    })();
    geometryCache.set(node, kind);
    return kind;
  };

  type Moved = {
    item: string;
    container: string;
    kind: string;
    direction: 'ltr' | 'rtl';
    /** Moved by its own float, position or transform, not by its parent's flex or grid. */
    geometry: boolean;
  };
  const movedCache = new Map<Element, Moved | null>();
  /** The nearest element (itself or an ancestor) that CSS moves out of DOM order. */
  const moved = (el: Element | null): Moved | undefined => {
    if (!el) return undefined;
    if (movedCache.has(el)) return movedCache.get(el) ?? undefined;
    let found: Moved | null = null;
    for (
      let node: Element | null = el, depth = 0;
      node && node !== document.body && depth < 8;
      depth++
    ) {
      const parent: Element | null = node.parentElement;
      if (!parent) break;
      const ps = getComputedStyle(parent);
      const cs = getComputedStyle(node);
      const flex = ps.display.includes('flex');
      const grid = ps.display.includes('grid');
      let kind: string | undefined;
      if (flex && ps.flexDirection.endsWith('-reverse'))
        kind = `flex-direction: ${ps.flexDirection}`;
      else if ((flex || grid) && cs.order !== '0') kind = `order: ${cs.order}`;
      else if (grid && (cs.gridRowStart !== 'auto' || cs.gridColumnStart !== 'auto'))
        kind = 'grid placement';
      else if (grid && ps.gridAutoFlow.includes('dense')) kind = 'grid-auto-flow: dense';
      const geometry = !kind;
      if (!kind) kind = geometryKind(node, parent, ps);
      if (kind) {
        const direction = ps.direction === 'rtl' ? 'rtl' : 'ltr';
        found = {
          item: h.selector(node),
          container: h.selector(parent),
          kind,
          direction,
          geometry,
        };
        break;
      }
      node = parent;
    }
    movedCache.set(el, found);
    return found ?? undefined;
  };
  /** What the stop reports: the move without the internal flag. */
  const reordered = (el: Element | null) => {
    const m = moved(el);
    return m
      ? { item: m.item, container: m.container, kind: m.kind, direction: m.direction }
      : undefined;
  };

  /** A grid line given by number or name (`grid-column: 2`, `grid-area: side`), not a bare span. */
  const explicitLine = (v: string) => v !== 'auto' && !v.startsWith('span');
  /** A flex or grid child that `order` or explicit grid placement draws out of DOM order. */
  const placed = (cs: CSSStyleDeclaration, grid: boolean) =>
    cs.order !== '0' ||
    (grid && (explicitLine(cs.gridRowStart) || explicitLine(cs.gridColumnStart)));
  const movesSomeCache = new Map<Element, boolean>();
  /**
   * A flex or grid container that moves some of its children with `order` or explicit grid
   * placement, so its unmoved children take part in the comparison (#199). Left out: a reversed
   * flex direction and `grid-auto-flow: dense`, which move every child already; containers inside
   * a control or a graphic; and moves of landmarks, overlays and popups (a sidebar placed beside
   * the content is not a reading sequence). At most the first 200 children are looked at.
   */
  const movesSome = (parent: Element, ps: CSSStyleDeclaration) => {
    const hit = movesSomeCache.get(parent);
    if (hit !== undefined) return hit;
    const flex = ps.display.includes('flex');
    const grid = ps.display.includes('grid');
    const result =
      (flex || grid) &&
      !(flex && ps.flexDirection.endsWith('-reverse')) &&
      !(grid && ps.gridAutoFlow.includes('dense')) &&
      !parent.closest(CONTROL) &&
      !parent.closest('[role=img], svg, math') &&
      Array.from(parent.children)
        .slice(0, 200)
        .some(
          (k) =>
            placed(getComputedStyle(k), grid) &&
            !k.matches(NOT_SEQUENCE) &&
            !k.querySelector(NOT_SEQUENCE),
        );
    movesSomeCache.set(parent, result);
    return result;
  };
  const siblingCache = new Map<
    Element,
    { item: string; container: string; direction: 'ltr' | 'rtl' } | null
  >();
  /**
   * The nearest unmoved child (itself or an ancestor) of a container that moves another child with
   * `order` or grid placement (`movesSome`). Such a child is compared with the moved one, unless it
   * is not part of the reading sequence: pinned or out of the flow (`position: fixed`, `sticky`,
   * `absolute`), moved by its own geometry, a landmark, overlay or popup (or holding one), or
   * tiny or off-screen (text only for screen readers). Hidden children have no box and never take
   * part; children with nothing to say are dropped outside the page (`isDecorativeChild`).
   */
  const siblingOf = (el: Element | null) => {
    if (!el) return undefined;
    const hit = siblingCache.get(el);
    if (hit !== undefined) return hit ?? undefined;
    let found: { item: string; container: string; direction: 'ltr' | 'rtl' } | null = null;
    for (
      let node: Element | null = el, depth = 0;
      node && node !== document.body && depth < 8;
      depth++
    ) {
      const parent: Element | null = node.parentElement;
      if (!parent) break;
      const ps = getComputedStyle(parent);
      if (movesSome(parent, ps)) {
        const cs = getComputedStyle(node);
        const r = node.getBoundingClientRect();
        const counts =
          !placed(cs, ps.display.includes('grid')) &&
          cs.position !== 'fixed' &&
          cs.position !== 'sticky' &&
          cs.position !== 'absolute' &&
          !geometryKind(node, parent, ps) &&
          !node.matches(NOT_SEQUENCE) &&
          !node.querySelector(NOT_SEQUENCE) &&
          r.width >= 4 &&
          r.height >= 4 &&
          r.right + scrollX > 0 &&
          r.bottom + scrollY > 0;
        if (counts) {
          found = {
            item: h.selector(node),
            container: h.selector(parent),
            direction: ps.direction === 'rtl' ? 'rtl' : 'ltr',
          };
          break;
        }
      }
      node = parent;
    }
    siblingCache.set(el, found);
    return found ?? undefined;
  };

  const textBox = (node: Node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? box(r) : undefined;
  };
  /** The visible pieces a control's name is built from, in name order; undefined when one piece. */
  const nameParts = (el: Element) => {
    if (!el.matches(CONTROL)) return undefined;
    const ids = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
    if (ids.length > 1) {
      const parts = ids.flatMap((id) => {
        const target = document.getElementById(id);
        if (!target || !h.isVisible(target)) return [];
        const text = (target.textContent ?? '').replace(/\s+/g, ' ').trim();
        return text ? [{ text, rect: box(target.getBoundingClientRect()) }] : [];
      });
      return parts.length > 1 ? parts : undefined;
    }
    if (el.hasAttribute('aria-label') || ids.length) return undefined;
    // Text a parent's flex or grid reorders inside the control. Geometry moves never start inside
    // a control (see geometryKind), so they leave the name alone.
    const reorderedInside = Array.from(el.querySelectorAll('*')).some((d) => {
      const m = moved(d);
      return !!m && !m.geometry;
    });
    if (!reorderedInside) return undefined;
    const parts: Array<{ text: string; rect: ReturnType<typeof box> }> = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const text = (t.textContent ?? '').replace(/\s+/g, ' ').trim();
      const rect = text ? textBox(t) : undefined;
      if (rect) parts.push({ text, rect });
    }
    return parts.length > 1 ? parts : undefined;
  };

  const stopOf = async (): Promise<SpokenStop> => {
    const phrase = await v.lastSpokenPhrase();
    const node = v.activeNode;
    const el = node instanceof Element ? node : (node?.parentElement ?? null);
    if (!el) return { phrase };
    const isText = node?.nodeType === Node.TEXT_NODE;
    const rect = isText
      ? textBox(node!)
      : h.isVisible(el)
        ? box(el.getBoundingClientRect())
        : undefined;
    const move = reordered(el);
    const sibling = siblingOf(el);
    const parts = isText ? undefined : nameParts(el);
    // The reader speaks a <button>'s value after its name; real screen readers don't. Taken out
    // of the phrase outside the page (withoutButtonValue).
    const buttonValue =
      !isText &&
      el instanceof HTMLButtonElement &&
      !el.getAttribute('aria-valuetext') &&
      !el.getAttribute('aria-valuenow')
        ? el.value
        : '';
    return {
      phrase,
      selector: h.selector(el),
      text: isText,
      ...(rect ? { rect } : {}),
      ...(move ? { reorder: move } : {}),
      ...(sibling ? { sibling } : {}),
      ...(parts ? { nameParts: parts } : {}),
      ...(buttonValue ? { buttonValue } : {}),
    };
  };

  const items: SpokenItem[] = [];
  let truncated = false;
  /**
   * Stops already read, by node and phrase. A linear read speaks each pair once ("list" and
   * "end of list" differ), so a repeat means the cursor is not moving forward: it stays put
   * on a page with nothing to read, and wraps inside an open modal dialog (which a screen
   * reader confines it to). Neither ever says "end of document" (#88).
   */
  const read = new Map<Node | null, Set<string>>();
  const firstTime = async () => {
    const node = v.activeNode;
    const phrase = await v.lastSpokenPhrase();
    const phrases = read.get(node) ?? new Set<string>();
    if (phrases.has(phrase)) return false;
    read.set(node, phrases.add(phrase));
    return true;
  };
  await v.start({ container: document.body });
  try {
    await firstTime();
    items.push({ ...(await stopOf()), index: 0 });
    let ended = false;
    while (items.length < opts.maxStops) {
      if ((await v.lastSpokenPhrase()) === 'end of document') {
        ended = true;
        break;
      }
      await v.next();
      if (!(await firstTime())) {
        ended = true;
        break;
      }
      items.push({ ...(await stopOf()), index: items.length });
    }
    truncated = !ended;
  } finally {
    await v.stop();
  }

  /** Presses a navigation key from the top until it stops finding new elements. */
  const navigate = async (command: string): Promise<SpokenStop[]> => {
    const out: SpokenStop[] = [];
    const seen = new Set<Node>();
    await v.start({ container: document.body });
    try {
      for (let i = 0; i < 200; i++) {
        await v.perform(v.commands[command]);
        const node = v.activeNode;
        if (!node || seen.has(node)) break;
        seen.add(node);
        out.push(await stopOf());
      }
    } finally {
      await v.stop();
    }
    return out;
  };

  const headings = await navigate('moveToNextHeading');
  const landmarks = await navigate('moveToNextLandmark');
  return { items, headings, landmarks, truncated };
}

/**
 * Loads the virtual screen reader into the page and reads it. Read-only: the virtual cursor
 * never focuses or clicks anything. Throws when the page can't run it (for example a page that
 * replaced `window` globals the bundle needs); the caller then reports the virtual rules
 * `incomplete` on the page view and skips them.
 */
export async function readWithVirtualScreenReader(
  page: Page,
  opts: WalkOptions,
): Promise<VirtualReading> {
  await ensureHelpers(page);
  await page.evaluate(virtualReaderScript());
  return asRealReadersSay(await page.evaluate(walkInPage, opts));
}

/** A stop as a real screen reader says it: without a `<button>`'s value. */
function spoken<T extends SpokenStop>(stop: T): T {
  const { buttonValue, ...rest } = stop;
  return { ...rest, phrase: withoutButtonValue(stop.phrase, buttonValue) } as T;
}

/**
 * Pure: the reading with each phrase as real screen readers say it. The virtual reader speaks a
 * `<button>` element's value after its name ("button, Cancel, cancel"), which made a dialog's
 * `<button value="cancel">Cancel</button>` read as a doubled name (at/announcement-redundant).
 */
export function asRealReadersSay(reading: VirtualReading): VirtualReading {
  return {
    ...reading,
    items: reading.items.map(spoken),
    headings: reading.headings.map(spoken),
    landmarks: reading.landmarks.map(spoken),
  };
}

export type { Rect };
