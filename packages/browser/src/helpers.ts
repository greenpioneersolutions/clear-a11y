import type { BrowserContext, ElementHandle, Frame, Page } from 'playwright';
import type { ClipBox, LabelPiece } from './label-text.js';
import type { PageHelpers } from './types.js';

/** How `installHelpers` runs (#529). Serializable: it is passed into the page. */
export interface InstallHelpersOptions {
  /**
   * Init-script mode (`guardHelpers`): runs before any of the page's scripts and defines
   * `window.__clearA11y` non-writable and non-configurable, so the page can neither define it
   * first nor replace it later.
   */
  lock?: boolean;
  /**
   * Every document of this page got the locked helpers from `guardHelpers` before its own scripts
   * ran, so a locked `window.__clearA11y` already there is ours. Without it, a locked one is the
   * page's, and installing throws.
   */
  trustLocked?: boolean;
}

/**
 * Runs inside the page. Must be self-contained: no imports, no closures over module scope.
 * Installs `window.__clearA11y`.
 *
 * The page is untrusted (#529). An object the page defined under that name is never used: this
 * always installs a fresh copy over it, and throws when the page locked the name so it can't be
 * replaced (unless `trustLocked` says the lock is ours). The helpers whose output becomes a
 * selector or evidence text (`selector`, `deepSelector`, `query`, `snippet`, `escape`) use
 * built-ins taken when this runs (`CSS.escape`, the DOM getters, `querySelector(All)`, string
 * methods), called through `Reflect.apply`, so a page that patches them afterwards changes nothing.
 * Run from `guardHelpers`' init script, that is before any page script, so they are the browser's
 * own. The object is frozen. The measurement helpers (`isVisible`, `rect`, `labelPieces`, ...)
 * read styles and boxes through the page's APIs, as the engines' own in-page code does.
 */
export function installHelpers(options?: InstallHelpersOptions): void {
  const lock = options?.lock === true;
  const trustLocked = options?.trustLocked === true;

  // Built-ins, taken before anything else runs.
  type Fn = (...args: never[]) => unknown;
  const apply = Reflect.apply;
  const define = Object.defineProperty;
  const freeze = Object.freeze;
  const describe = Object.getOwnPropertyDescriptor;
  const protoOf = Object.getPrototypeOf;
  const call = <T>(fn: Fn, self: unknown, args: ArrayLike<unknown>): T =>
    apply(fn, self, args) as T;
  const getter = (proto: object, name: string): Fn =>
    describe(proto, name)?.get ??
    (function (this: Record<string, unknown>) {
      return this[name];
    } as Fn);
  const doc = document;
  const cssNs = typeof CSS !== 'undefined' ? CSS : undefined;
  const cssEscape = cssNs && typeof cssNs.escape === 'function' ? (cssNs.escape as Fn) : undefined;
  const strSlice = String.prototype.slice as Fn;
  const strIndexOf = String.prototype.indexOf as Fn;
  const strLower = String.prototype.toLowerCase as Fn;
  const strCode = String.prototype.charCodeAt as Fn;
  const docQsa = Document.prototype.querySelectorAll as Fn;
  const docQs = Document.prototype.querySelector as Fn;
  const fragQsa = DocumentFragment.prototype.querySelectorAll as Fn;
  const getDocEl = getter(Document.prototype, 'documentElement');
  const getBody = getter(Document.prototype, 'body');
  const getId = getter(Element.prototype, 'id');
  const getTag = getter(Element.prototype, 'tagName');
  const getChildren = getter(Element.prototype, 'children');
  const getFragChildren = getter(DocumentFragment.prototype, 'children');
  const getShadowRoot = getter(Element.prototype, 'shadowRoot');
  const getOuterHtml = getter(Element.prototype, 'outerHTML');
  const getParentEl = getter(Node.prototype, 'parentElement');
  const rootNodeOf = Node.prototype.getRootNode as Fn;
  const getHost = getter(ShadowRoot.prototype, 'host');
  const listLength = getter(NodeList.prototype, 'length');
  const listItem = NodeList.prototype.item as Fn;
  const collLength = getter(HTMLCollection.prototype, 'length');
  const collItem = HTMLCollection.prototype.item as Fn;
  const shadowRootProto: unknown = ShadowRoot.prototype;

  // `instanceof ShadowRoot`, without the page's `Symbol.hasInstance`.
  const isShadowRoot = (node: unknown): node is ShadowRoot => {
    let p: unknown = node !== null && typeof node === 'object' ? protoOf(node) : null;
    while (p) {
      if (p === shadowRootProto) return true;
      p = protoOf(p);
    }
    return false;
  };

  // `CSS.escape`; without it, a backslash before each character other than [A-Za-z0-9_-].
  const esc = (s: string): string => {
    if (cssEscape) return call<string>(cssEscape, cssNs, [s]);
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i] as string;
      const word =
        (c >= 'a' && c <= 'z') ||
        (c >= 'A' && c <= 'Z') ||
        (c >= '0' && c <= '9') ||
        c === '_' ||
        c === '-';
      out += word ? c : `\\${c}`;
    }
    return out;
  };

  const tagOf = (el: Element): string => call<string>(getTag, el, []);
  const lowerTag = (el: Element): string => call<string>(strLower, tagOf(el), []);
  const count = (list: NodeList): number => call<number>(listLength, list, []);

  // The element's tag, with `:nth-of-type` when siblings share it.
  const step = (node: Element, siblings: HTMLCollection): string => {
    const tagName = tagOf(node);
    const n = call<number>(collLength, siblings, []);
    let same = 0;
    let index = -1;
    for (let i = 0; i < n; i++) {
      const c = call<Element>(collItem, siblings, [i]);
      if (tagOf(c) !== tagName) continue;
      if (c === node) index = same;
      same++;
    }
    const tag = call<string>(strLower, tagName, []);
    return same > 1 ? `${tag}:nth-of-type(${index + 1})` : tag;
  };

  const selector = (el: Element): string => {
    const docEl = call<Element | null>(getDocEl, doc, []);
    const body = call<Element | null>(getBody, doc, []);
    if (el === docEl) return 'html';
    if (el === body) return 'body';
    let out = '';
    const unshift = (part: string) => {
      out = out ? `${part} > ${out}` : part;
    };
    let node: Element | null = el;
    while (node && node !== docEl) {
      const id = call<string>(getId, node, []);
      if (id && count(call<NodeList>(docQsa, doc, [`#${esc(id)}`])) === 1) {
        unshift(`#${esc(id)}`);
        break;
      }
      const parent: Element | null = call<Element | null>(getParentEl, node, []);
      if (!parent) {
        unshift(lowerTag(node));
        break;
      }
      unshift(step(node, call<HTMLCollection>(getChildren, parent, [])));
      node = parent === body ? null : parent;
      if (parent === body) unshift('body');
    }
    return out;
  };

  // Path from the top of the element's own shadow root, built like `selector` but scoped to that
  // root, with `:nth-of-type` among the root's top-level children too.
  const pathInShadow = (el: Element, root: ShadowRoot): string => {
    let out = '';
    const unshift = (part: string) => {
      out = out ? `${part} > ${out}` : part;
    };
    let node: Element | null = el;
    while (node) {
      const id = call<string>(getId, node, []);
      if (id && count(call<NodeList>(fragQsa, root, [`#${esc(id)}`])) === 1) {
        unshift(`#${esc(id)}`);
        break;
      }
      const parent: Element | null = call<Element | null>(getParentEl, node, []);
      const siblings = parent
        ? call<HTMLCollection>(getChildren, parent, [])
        : call<HTMLCollection>(getFragChildren, root, []);
      unshift(step(node, siblings));
      node = parent;
    }
    return out;
  };

  const deepSelector = (el: Element): string => {
    const root = call<Node>(rootNodeOf, el, []);
    return isShadowRoot(root)
      ? `${deepSelector(call<Element>(getHost, root, []))} >>> ${pathInShadow(el, root)}`
      : selector(el);
  };

  const query = (sel: string): Element | null => {
    const SEP = ' >>> ';
    try {
      let cut = call<number>(strIndexOf, sel, [SEP]);
      const first = cut < 0 ? sel : call<string>(strSlice, sel, [0, cut]);
      let el = call<Element | null>(docQs, doc, [first]);
      while (cut >= 0) {
        const start = cut + SEP.length;
        cut = call<number>(strIndexOf, sel, [SEP, start]);
        const part =
          cut < 0
            ? call<string>(strSlice, sel, [start])
            : call<string>(strSlice, sel, [start, cut]);
        const root = el ? call<ShadowRoot | null>(getShadowRoot, el, []) : null;
        if (!root) return null;
        // A path from the top of the root can also match deeper elements; keep the one it names.
        const found = call<NodeList>(fragQsa, root, [part]);
        const n = count(found);
        el = null;
        for (let i = 0; i < n; i++) {
          const c = call<Element>(listItem, found, [i]);
          if (pathInShadow(c, root) === part) {
            el = c;
            break;
          }
        }
      }
      return el;
    } catch {
      return null;
    }
  };

  // The elements a page may attach a shadow root to (DOM standard, `attachShadow`), besides custom
  // elements. A shadow root on any other host (the fields of a date input, a video's controls) is
  // the browser's own: page scripts can't reach it, but CDP and the accessibility tree do.
  const AUTHOR_SHADOW_HOSTS = new Set([
    'article',
    'aside',
    'blockquote',
    'body',
    'div',
    'footer',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'header',
    'main',
    'nav',
    'p',
    'section',
    'span',
  ]);
  const inUserAgentShadow = (el: Element): boolean => {
    let root: Node = el.getRootNode();
    while (isShadowRoot(root)) {
      const host = root.host;
      if (!host.localName.includes('-') && !AUTHOR_SHADOW_HOSTS.has(host.localName)) return true;
      root = host.getRootNode();
    }
    return false;
  };

  const deepActive = (): Element | null => {
    let el: Element | null = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    return !el || el === document.body || el === document.documentElement ? null : el;
  };

  const isVisible = (el: Element): boolean => {
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0)
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const FOCUSABLE =
    'a[href], area[href], button, input, select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const isFocusable = (el: Element): boolean => {
    if (!(el instanceof HTMLElement) || !el.matches(FOCUSABLE)) return false;
    if ((el as HTMLButtonElement).disabled) return false;
    if (el.tabIndex < 0 && !el.hasAttribute('tabindex')) return false;
    return isVisible(el);
  };

  const rect = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height };
  };

  // The element's markup with each run of white space (as `\s` matches it) read as one space,
  // cut to `max` characters with an ellipsis. Built by hand from the captured `outerHTML` getter,
  // so a patched getter, `replace` or `RegExp.prototype.exec` can't change it.
  const isSpace = (c: number): boolean =>
    c === 32 ||
    (c >= 9 && c <= 13) ||
    c === 0xa0 ||
    c === 0x1680 ||
    (c >= 0x2000 && c <= 0x200a) ||
    c === 0x2028 ||
    c === 0x2029 ||
    c === 0x202f ||
    c === 0x205f ||
    c === 0x3000 ||
    c === 0xfeff;
  const snippet = (el: Element, max = 200): string => {
    const html = call<string>(getOuterHtml, el, []);
    let out = '';
    let inSpace = false;
    for (let i = 0; i < html.length; i++) {
      if (isSpace(call<number>(strCode, html, [i]))) {
        if (!inSpace) out += ' ';
        inSpace = true;
      } else {
        out += html[i] as string;
        inSpace = false;
      }
      if (out.length > max) return `${call<string>(strSlice, out, [0, max - 1])}…`;
    }
    return out;
  };

  // The text of an element as it is drawn (see `PageHelpers.labelPieces`). The decisions (hidden,
  // icon) are made outside the page by the pure functions in label-text.ts.
  const SKIP_TEXT = 'script, style, template, noscript, select, textarea, datalist, option';
  const labelPieces = (root: Element, options: { whenShown?: boolean } = {}): LabelPiece[] => {
    const out: LabelPiece[] = [];
    // `whenShown`: the root is a control, and hiding applied to it as a whole (moved off the page,
    // or clipped by its own clip, as skip links are until they take focus) is left out, so the
    // pieces are its text as it reads once it is on screen. Text hidden inside it stays hidden.
    const whenShown = options.whenShown === true;
    const rootBox = root.getBoundingClientRect();
    const rootOffscreen =
      whenShown && (rootBox.right + window.scrollX <= 0 || rootBox.bottom + window.scrollY <= 0);
    const clipCache = new Map<Element, ClipBox[]>();
    const clipsOf = (el: Element): ClipBox[] => {
      const cached = clipCache.get(el);
      if (cached) return cached;
      const own: ClipBox[] = [];
      const s = getComputedStyle(el);
      const overflow =
        s.overflowX === 'visible' && s.overflowY === 'visible' ? 'visible' : 'hidden';
      const clip = s.clip || 'auto';
      if (
        !(whenShown && el === root) &&
        (s.clipPath !== 'none' || clip !== 'auto' || overflow !== 'visible')
      ) {
        const r = el.getBoundingClientRect();
        own.push({ width: r.width, height: r.height, clipPath: s.clipPath, clip, overflow });
      }
      const parent = el === root ? null : el.parentElement;
      const all = parent ? [...own, ...clipsOf(parent)] : own;
      clipCache.set(el, all);
      return all;
    };
    const generated = (el: Element, which: '::before' | '::after'): void => {
      const s = getComputedStyle(el, which);
      const c = s.content;
      if (!c || c === 'none' || c === 'normal' || s.display === 'none') return;
      if (s.visibility !== 'visible') return;
      // The part before " / " is what is drawn; the part after is alternative text.
      const drawn = c.split(/\s\/\s(?=(?:[^"]*"[^"]*")*[^"]*$)/)[0] ?? '';
      let text = '';
      for (const m of drawn.matchAll(
        /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|attr\(\s*([\w-]+)\s*\)/g,
      )) {
        text += m[3] ? (el.getAttribute(m[3]) ?? '') : (m[1] ?? m[2] ?? '').replace(/\\(.)/g, '$1');
      }
      if (!text) return;
      const block = !s.display.startsWith('inline');
      if (block) out.push({ kind: 'break' });
      out.push({
        kind: 'text',
        from: 'pseudo',
        text,
        fontSize: parseFloat(s.fontSize),
        fontFamily: s.fontFamily,
        clips: clipsOf(el),
      });
      if (block) out.push({ kind: 'break' });
    };
    const walk = (node: Node, isRoot: boolean): void => {
      if (node.nodeType === Node.TEXT_NODE) {
        const parent = node.parentElement;
        const text = node.textContent ?? '';
        if (!parent || !text) return;
        const s = getComputedStyle(parent);
        if (s.visibility !== 'visible') return;
        const range = document.createRange();
        range.selectNodeContents(node);
        // No boxes: not rendered (collapsed white space, or inside display: none).
        if (range.getClientRects().length === 0) return;
        const b = range.getBoundingClientRect();
        out.push({
          kind: 'text',
          from: 'node',
          text,
          width: b.width,
          height: b.height,
          offscreen:
            !rootOffscreen && (b.right + window.scrollX <= 0 || b.bottom + window.scrollY <= 0),
          fontSize: parseFloat(s.fontSize),
          fontFamily: s.fontFamily,
          clips: clipsOf(parent),
        });
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as Element;
      if (!isRoot && el.matches(SKIP_TEXT)) return;
      const s = getComputedStyle(el);
      if (s.display === 'none') return;
      if (el.localName === 'br') {
        out.push({ kind: 'break' });
        return;
      }
      // Absolutely positioned and floated boxes are blockified but out of flow: they don't put
      // the text around them on separate lines.
      const outOfFlow = s.position === 'absolute' || s.position === 'fixed' || s.float !== 'none';
      const block =
        !isRoot && !outOfFlow && !s.display.startsWith('inline') && s.display !== 'contents';
      if (block) out.push({ kind: 'break' });
      generated(el, '::before');
      for (const child of Array.from(el.childNodes)) walk(child, false);
      generated(el, '::after');
      if (block) out.push({ kind: 'break' });
      else if (s.display === 'table-cell') out.push({ kind: 'text', from: 'node', text: ' ' });
    };
    walk(root, true);
    return out;
  };

  const helpers: PageHelpers = freeze({
    selector,
    deepSelector,
    query,
    deepActive,
    inUserAgentShadow,
    isVisible,
    isFocusable,
    rect,
    snippet,
    labelPieces,
    escape: esc,
  });
  if (lock) {
    try {
      define(window, '__clearA11y', {
        value: helpers,
        configurable: false,
        writable: false,
        enumerable: false,
      });
    } catch {
      // Locked already by an earlier init script of ours: no page script runs before them.
    }
    return;
  }
  let locked = false;
  try {
    define(window, '__clearA11y', {
      value: helpers,
      configurable: true,
      writable: false,
      enumerable: false,
    });
  } catch {
    locked = true;
  }
  const now = window.__clearA11y;
  const trusted = locked ? trustLocked && typeof now === 'object' && now !== null : now === helpers;
  if (!trusted) {
    throw new Error(
      "the page defines window.__clearA11y itself and it can't be replaced, so the scanner's page helpers can't be trusted here",
    );
  }
}

const guardedContexts = new WeakSet<BrowserContext>();
const guardedPages = new WeakSet<Page>();

/**
 * Installs the page helpers in every document of `target` (a browser context, or one page) before
 * any of the page's own scripts run, locked (#529): the page can't define `window.__clearA11y`
 * first, replace it, or patch the built-ins its selectors use. Call it before the first
 * navigation. `launchBrowser`'s pages and the live session's tabs are guarded already. Idempotent.
 */
export async function guardHelpers(target: BrowserContext | Page): Promise<void> {
  if ('mainFrame' in target) {
    if (helpersGuarded(target)) return;
    await target.addInitScript(installHelpers, { lock: true });
    guardedPages.add(target);
    return;
  }
  if (guardedContexts.has(target)) return;
  await target.addInitScript(installHelpers, { lock: true });
  guardedContexts.add(target);
}

/** True when `guardHelpers` covers this page's documents. */
export function helpersGuarded(page: Page): boolean {
  if (guardedPages.has(page)) return true;
  // Stand-in pages in unit tests may have no context.
  return typeof page.context === 'function' && guardedContexts.has(page.context());
}

/**
 * Installs the in-page helpers into the current document (idempotent). On a page `guardHelpers`
 * covers, the locked copy is kept; elsewhere a fresh copy replaces whatever the page put there,
 * and a copy the page locked makes this throw.
 */
export async function ensureHelpers(page: Page): Promise<void> {
  await page.evaluate(installHelpers, { trustLocked: helpersGuarded(page) });
}

/** `ensureHelpers` for one frame (a child frame's document). */
export async function ensureFrameHelpers(frame: Frame): Promise<void> {
  await frame.evaluate(installHelpers, { trustLocked: helpersGuarded(frame.page()) });
}

/**
 * The one shared stable-selector helper: `#id` when unique, otherwise a short CSS path.
 * Every engine uses it so dedupe and benchmark matching line up across engines.
 */
export async function selectorFor(handle: ElementHandle<Element>): Promise<string> {
  const frame = await handle.ownerFrame();
  if (frame) await ensureFrameHelpers(frame);
  return handle.evaluate((el) => window.__clearA11y!.selector(el));
}
