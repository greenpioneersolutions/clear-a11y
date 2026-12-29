import type { Page } from '@clear-a11y/browser';

/**
 * The open-shadow-root walk: the elements of one document, including the content of every open
 * shadow root (web components), without entering frames. Installed in the page as
 * `window.__ca11yShadowWalk` by `ensureProbe(page)`, so any in-page check can find controls and
 * triggers that `document.querySelectorAll` never returns: visual/target-size uses it for
 * buttons inside web components (#207), and the hover content checks use it for web-component tooltips (#211, `shadow-hover.ts`).
 *
 * `window.__ca11yComposed` (composed.ts) walks frames too and answers geometry questions across
 * them; use this walk when the caller compares boxes in the top viewport, where a frame's
 * content has coordinates of its own. Closed shadow roots can't be reached and are not walked.
 *
 * The functions are pure over the small node shapes below (so they unit-test with plain
 * objects) and self-contained (no imports, no module scope), because their source is sent to
 * the page as-is.
 */

/** What the walk reads from a node: its element children and its open shadow root. */
export interface WalkNode {
  readonly children: ArrayLike<WalkNode>;
  /** Null for no root, a closed root, or the browser's own (an `<input>`'s parts). */
  readonly shadowRoot?: { readonly children: ArrayLike<WalkNode> } | null;
  matches?(selector: string): boolean;
}

/** What `composedParent` reads from an element. */
export interface ParentNode {
  readonly parentElement: ParentNode | null;
  getRootNode(): unknown;
}

/**
 * Pure: every element under `root` (not `root` itself), in tree order, with the content of each
 * open shadow root right after its host and before the host's own children. With `selector`,
 * only the elements that match it (an invalid selector matches nothing).
 */
export function openShadowElements<N extends WalkNode>(root: WalkNode, selector?: string): N[] {
  const out: N[] = [];
  const keep = (n: WalkNode): boolean => {
    if (selector === undefined) return true;
    try {
      return typeof n.matches === 'function' && n.matches(selector);
    } catch {
      return false;
    }
  };
  const visit = (parent: { readonly children: ArrayLike<WalkNode> }): void => {
    const kids = parent.children;
    for (let i = 0; i < kids.length; i++) {
      const child = kids[i];
      if (!child) continue;
      if (keep(child)) out.push(child as N);
      if (child.shadowRoot) visit(child.shadowRoot);
      visit(child);
    }
  };
  visit(root);
  return out;
}

/**
 * Pure: the parent element, else the host of the shadow root the element is in, else null. Does
 * not leave the element's document (a frame's root element has no composed parent here).
 */
export function composedParent<N extends ParentNode>(el: N): N | null {
  if (el.parentElement) return el.parentElement as N;
  const root = el.getRootNode() as { host?: unknown } | null;
  const host = root && typeof root === 'object' && 'host' in root ? root.host : null;
  return host ? (host as N) : null;
}

/** Pure: true when the element is inside an open shadow root (its root node has a host). */
export function inShadowRoot(el: ParentNode): boolean {
  const root = el.getRootNode() as { host?: unknown } | null;
  return !!root && typeof root === 'object' && 'host' in root && !!root.host;
}

/** The walk as the page sees it (`window.__ca11yShadowWalk`). */
export interface ShadowWalk {
  /** `openShadowElements` over a document or element: matching elements in open shadow roots too. */
  elements(root: Document | Element | ShadowRoot, selector?: string): Element[];
  /** `composedParent`: the parent element, else the shadow host. */
  parent(el: Element): Element | null;
  /** True when the element is inside an open shadow root. */
  inShadow(el: Element): boolean;
}

declare global {
  interface Window {
    /** Installed by `ensureProbe(page)` (engine-visual), before the visual probe. */
    __ca11yShadowWalk: ShadowWalk;
  }
}

/**
 * The expression that installs `window.__ca11yShadowWalk` (idempotent). Evaluated as a string
 * through the DevTools protocol, so a page's Content-Security-Policy doesn't block it.
 */
export const SHADOW_WALK_SCRIPT = `(() => {
  if (Object.prototype.hasOwnProperty.call(window, '__ca11yShadowWalk')) return;
  const openShadowElements = ${openShadowElements.toString()};
  const composedParent = ${composedParent.toString()};
  const inShadowRoot = ${inShadowRoot.toString()};
  Object.defineProperty(window, '__ca11yShadowWalk', {
    value: {
      elements: (root, selector) =>
        openShadowElements(root && root.body ? root.body : root, selector),
      parent: composedParent,
      inShadow: inShadowRoot,
    },
    configurable: true,
  });
})()`;

/** Installs `window.__ca11yShadowWalk` in the page's top document. */
export async function installShadowWalk(page: Page): Promise<void> {
  await page.evaluate(SHADOW_WALK_SCRIPT);
}
