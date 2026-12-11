import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { ensureHelpers, type Page } from '@clear-a11y/browser';
import type { Rect } from '@clear-a11y/core';
import type { SpokenItem, SpokenStop, VirtualReading } from './spoken.js';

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

  /** The nearest element (itself or an ancestor) that its parent's CSS moves out of DOM order. */
  const reordered = (el: Element | null) => {
    for (let node = el, depth = 0; node && node !== document.body && depth < 8; depth++) {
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
      if (kind) return { item: h.selector(node), container: h.selector(parent), kind };
      node = parent;
    }
    return undefined;
  };

  const CONTROL =
    'a[href], button, [role=button], [role=link], [role=tab], [role=menuitem], [role=option], [role=checkbox], [role=radio], [role=switch]';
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
    const moved = Array.from(el.querySelectorAll('*')).some((d) => reordered(d));
    if (!moved) return undefined;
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
    const moved = reordered(el);
    const parts = isText ? undefined : nameParts(el);
    return {
      phrase,
      selector: h.selector(el),
      text: isText,
      ...(rect ? { rect } : {}),
      ...(moved ? { reorder: moved } : {}),
      ...(parts ? { nameParts: parts } : {}),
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
  return page.evaluate(walkInPage, opts);
}

export type { Rect };
