import type { Page } from '@clear-a11y/browser';
import type { Box } from './geometry.js';

/**
 * Pure parts of SC 2.5.8 target discovery that run in the page (#562): placing a target of a
 * same-origin frame in the top page, and choosing the children a parent's click listener acts on
 * (delegation). Installed as `window.__ca11yTargetPage` by `ensureProbe(page)`, before the visual
 * probe, and used by its `targets()`.
 *
 * Each function is self-contained (no imports, no module scope, no calls to the others), because
 * its source is sent to the page as-is, the way `shadow-walk.ts` is.
 */

/**
 * Where a frame shows its content, from `window.__ca11yComposed.frame(el)`: the offset from the
 * element's own viewport to the top viewport (frame borders, padding and nesting included), and
 * the part of the top viewport the frame's content box covers (cut by every frame around it).
 */
export interface FrameShift {
  x: number;
  y: number;
  bounds?: Box;
}

/**
 * Pure: the page box (top-document coordinates) of a target in a same-origin frame, from its box
 * in the frame's own viewport (`getBoundingClientRect`, which already counts the frame's scroll),
 * the frame's shift, and the top window's scroll. Undefined when the frame doesn't show the whole
 * target (scrolled out of the frame or cut by it, within `slack` CSS px): only a target people can
 * see in full is compared with the targets around it in the top page. Without `bounds` (the top
 * document) the box is only moved by the scroll.
 */
export function frameTargetBox(
  local: Box,
  frame: FrameShift,
  scroll: { x: number; y: number },
  slack = 0.5,
): Box | undefined {
  const x = local.x + frame.x;
  const y = local.y + frame.y;
  const b = frame.bounds;
  if (b) {
    if (b.width <= 0 || b.height <= 0) return undefined;
    if (x < b.x - slack || y < b.y - slack) return undefined;
    if (x + local.width > b.x + b.width + slack) return undefined;
    if (y + local.height > b.y + b.height + slack) return undefined;
  }
  return { x: x + scroll.x, y: y + scroll.y, width: local.width, height: local.height };
}

/**
 * Pure: whether a child a parent's click listener handles carries an attribute that names it as
 * an action of its own: a `data-*` attribute whose last word names an action (`data-action`,
 * `data-cmd`, `data-command`, `data-click`, `data-handler`, `data-trigger`, `data-op`;
 * `data-nav-action` too). Words like `data-id` or `data-value` say what the child is, not that
 * clicking it does something. Children with a control role (`button`, `option`, `menuitem`...)
 * are measured as targets already. Attribute names are split by hand (no regular expression).
 */
export function hasActionAttribute(attributeNames: readonly string[]): boolean {
  const words = ['action', 'act', 'cmd', 'command', 'click', 'handler', 'trigger', 'op'];
  for (const raw of attributeNames) {
    const name = String(raw).toLowerCase();
    if (name.length > 64 || name.slice(0, 5) !== 'data-') continue;
    const last = name.slice(name.lastIndexOf('-') + 1);
    if (words.indexOf(last) >= 0) return true;
  }
  return false;
}

/** What `delegatedKinds` reads from each child of a parent with a click listener. */
export interface DelegatedChildFacts {
  /** `hasActionAttribute`: an action attribute of its own. */
  action: boolean;
  /** Its computed `cursor` is `pointer`. */
  pointer: boolean;
}

/**
 * How a child of a parent with a click listener was taken as a target of its own:
 * - `action`: it carries an action attribute (`hasActionAttribute`).
 * - `cursor`: only a pointer cursor the parent doesn't have, shared by at least one sibling.
 */
export type DelegatedKind = 'action' | 'cursor';

/**
 * Pure: which children of a parent with its own click listener look like separate actions the
 * listener acts on, one entry per child (undefined: not taken). A child with an action attribute
 * is taken (`action`). A pointer cursor alone is taken (`cursor`) only when the parent's
 * own cursor isn't a pointer (the page marked each child, not the whole parent, as clickable) and
 * at least two children show it (one listener acting per child); a lone pointer child may be the
 * only spot that does anything, which the parent's own size already covers. Conservative on
 * purpose: children with neither sign are never taken.
 */
export function delegatedKinds(
  parentPointer: boolean,
  kids: readonly DelegatedChildFacts[],
): (DelegatedKind | undefined)[] {
  const out: (DelegatedKind | undefined)[] = kids.map((k) => (k.action ? 'action' : undefined));
  if (parentPointer) return out;
  let pointers = 0;
  for (let i = 0; i < kids.length; i++) if (!out[i] && kids[i]?.pointer) pointers++;
  if (pointers < 2) return out;
  for (let i = 0; i < kids.length; i++) if (!out[i] && kids[i]?.pointer) out[i] = 'cursor';
  return out;
}

/** The functions as the page sees them (`window.__ca11yTargetPage`). */
export interface TargetPage {
  frameTargetBox: typeof frameTargetBox;
  hasActionAttribute: typeof hasActionAttribute;
  delegatedKinds: typeof delegatedKinds;
}

declare global {
  interface Window {
    /** Installed by `ensureProbe(page)` (engine-visual), before the visual probe. */
    __ca11yTargetPage?: TargetPage;
  }
}

/**
 * The expression that installs `window.__ca11yTargetPage` (idempotent). Evaluated as a string
 * through the DevTools protocol, so a page's Content-Security-Policy doesn't block it.
 */
export const TARGET_PAGE_SCRIPT = `(() => {
  if (Object.prototype.hasOwnProperty.call(window, '__ca11yTargetPage')) return;
  const frameTargetBox = ${frameTargetBox.toString()};
  const hasActionAttribute = ${hasActionAttribute.toString()};
  const delegatedKinds = ${delegatedKinds.toString()};
  Object.defineProperty(window, '__ca11yTargetPage', {
    value: Object.freeze({ frameTargetBox, hasActionAttribute, delegatedKinds }),
    configurable: true,
  });
})()`;

/** Installs `window.__ca11yTargetPage` in the page's top document. */
export async function installTargetPage(page: Page): Promise<void> {
  await page.evaluate(TARGET_PAGE_SCRIPT);
}
