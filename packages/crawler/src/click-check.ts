import { randomUUID } from 'node:crypto';
import type { CDPSession, Locator, Page } from '@clear-a11y/browser';

/**
 * The check a replay makes before it clicks a flow step's target (ADR 0035, Amendment 6): the
 * point it is about to click must land on the target itself, not on another control inside it
 * (a nested "Delete" button that text spacing moved under the point) or over it.
 *
 * Everything that decides is measured outside the page's own JavaScript, which the page can
 * change:
 * - the point comes from Playwright's box for the target (`boundingBox`, read by the browser);
 * - the element at the point comes from the browser's hit test over the DevTools protocol
 *   (`DOM.getNodeForLocation`), which reaches into closed shadow roots;
 * - the walk from that element up to the target runs in an isolated world (`Page.createIsolatedWorld`),
 *   whose built-ins the page can't replace; the target is found there by a random attribute put on
 *   it for the check and taken off after;
 * - elements between the hit and the target are asked about over the protocol too: a shadow root
 *   (even a closed one: a `<button>` in it wrapping a `<slot>` gets clicks on slotted content) or
 *   a click listener of their own makes them a control;
 * - the pointer moves onto the point first, what hovering starts is waited for, and the whole
 *   check runs again (a `:hover` rule can reveal or move a nested action); only when it passes
 *   at the same point do the button press and release follow, with no further move. No offset
 *   for Playwright to work out and no `force`.
 * No input is sent before the check passes: actionability is waited for with element states, not a
 * trial click (a trial click sends real mouse events the page can see).
 *
 * It needs Chromium's DevTools protocol. In another browser the step fails, with a reason.
 */

/**
 * What counts as a control of its own inside or over a flow step's target: a click that lands on
 * one of these (other than the target) would press it, not the target. Frames and embedded
 * objects count too: what they hold can't be seen from the page. `[onclick]` is a partial
 * measure: listeners added with `addEventListener` on the elements between the hit and the target
 * are read over CDP afterwards (`controlBetween`), but a listener on the document or another
 * ancestor (delegated events, as in React) can't be tied to a nested element, so such an element
 * can't be told apart from plain content. Passed to in-page code.
 */
export const INTERACTIVE_SELECTOR = [
  'button',
  'a[href]',
  'area[href]',
  'input',
  'select',
  'textarea',
  'summary',
  'iframe',
  'frame',
  'object',
  'embed',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="tab"]',
  '[role="option"]',
  '[tabindex]',
  '[contenteditable]:not([contenteditable="false"])',
  '[onclick]',
].join(', ');

/** The attribute the target carries while it is checked. */
export const CLICK_CHECK_ATTR = 'data-clear-a11y-click-check';

/** Why the walk refused a point (`walkFromHit`), or `true` when the point is on the target. */
export type WalkResult = true | 'nested' | 'outside' | 'shadow' | 'moved' | 'unknown';

/**
 * Runs in an isolated world, on the element the browser's hit test found (`this`). Walks up from
 * it (through `parentNode`, and from a shadow root to its host) to `target`, compared by identity.
 * The point is on the target when the walk reaches it without passing: a control
 * (`interactive`), a label whose control isn't the target, or a shadow host other than the target
 * (the point is inside someone else's shadow tree, open or closed, whose controls the walk can't
 * judge). When the target is a label, the control it labels counts as the target; when the point
 * isn't inside the target, it still counts if it is inside one of the target's labels with
 * nothing of the above between. Shadow roots on the elements between (closed ones included) and
 * their listeners are checked from Node afterwards (`elementsBeforeStop`). Self-contained: it is
 * sent as source text.
 */
export function walkFromHit(this: Node, target: Element, interactive: string): WalkResult {
  // The hit element and its ancestors, with the shadow hosts crossed on the way.
  const chain: { el: Element; crossed: boolean }[] = [];
  let node: Node | null = this.nodeType === 1 ? this : this.parentNode;
  let crossed = false;
  for (let depth = 0; node && depth < 5_000; depth++) {
    if (node instanceof ShadowRoot) {
      node = node.host;
      crossed = true;
      continue;
    }
    if (!(node instanceof Element)) break;
    chain.push({ el: node, crossed });
    crossed = false;
    node = node.parentNode;
  }
  // What stands between the hit and `stop` on the chain (`stop` itself doesn't count, and may hold
  // the hit in its own shadow tree).
  const between = (stop: Element): 'nested' | 'shadow' | undefined => {
    for (const { el, crossed: fromShadow } of chain) {
      if (el === stop) return undefined;
      if (fromShadow) return 'shadow';
      if (el.matches(interactive)) {
        if (stop instanceof HTMLLabelElement && stop.control === el) continue;
        return 'nested';
      }
      if (el instanceof HTMLLabelElement && el.control && el.control !== target) return 'nested';
    }
    return undefined;
  };
  if (chain.some((c) => c.el === target)) return between(target) ?? true;
  for (const { el } of chain) {
    if (el instanceof HTMLLabelElement && el.control === target) return between(el) ?? true;
  }
  return 'outside';
}

/**
 * Runs in an isolated world, on the hit element (`this`), after `walkFromHit` passed: the elements
 * from the hit up to (not including) where the walk stopped (`target`, or the target's label),
 * or null when there are more than `max`. Node then asks the browser about each: a shadow root,
 * even a closed one the walk can't see (a `<button>` in it wrapping a `<slot>` gets the click for
 * slotted content), or a click listener. Self-contained: it is sent as source text.
 */
export function elementsBeforeStop(this: Node, target: Element, max: number): Element[] | null {
  const chain: Element[] = [];
  let node: Node | null = this.nodeType === 1 ? this : this.parentNode;
  for (let depth = 0; node && depth < 5_000; depth++) {
    if (node instanceof ShadowRoot) {
      node = node.host;
      continue;
    }
    if (!(node instanceof Element)) break;
    chain.push(node);
    node = node.parentNode;
  }
  let at = chain.indexOf(target);
  if (at < 0) at = chain.findIndex((e) => e instanceof HTMLLabelElement && e.control === target);
  if (at < 0 || at > max) return null;
  return chain.slice(0, at);
}

/** Most elements between the hit and the target that are asked about shadow roots and listeners. */
const MAX_BETWEEN = 40;

/** Event types whose listeners make an element between the hit and the target a control. */
const CLICK_LISTENER_TYPES = new Set([
  'click',
  'dblclick',
  'auxclick',
  'mousedown',
  'mouseup',
  'pointerdown',
  'pointerup',
  'touchstart',
  'touchend',
]);

/** A box from Playwright (`boundingBox`), in the viewport, in CSS pixels. */
export interface ClickBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Most of the target's boxes whose centres are tried. */
const MAX_QUADS = 3;

/**
 * The whole CSS pixels to try clicking, in order: the centre of each of the target's first boxes
 * (`quads`, from the browser's `DOM.getContentQuads`: the first is where Playwright itself clicks;
 * an inline target that wraps has one per line), then the centre of its bounding box. Only points
 * inside the bounding box and the viewport are kept. The browser's hit test takes whole pixels,
 * so the click goes to the same whole pixel. Pure.
 */
export function candidatePoints(
  quads: readonly (readonly number[])[],
  box: ClickBox | null,
  viewport: { width: number; height: number },
): { x: number; y: number }[] {
  if (!box || ![box.x, box.y, box.width, box.height].every(finite)) return [];
  if (box.width < 1 || box.height < 1) return [];
  const centres: { x: number; y: number }[] = [];
  for (const q of quads.slice(0, MAX_QUADS)) {
    if (q.length !== 8 || !q.every(finite)) continue;
    const xs = [q[0], q[2], q[4], q[6]] as number[];
    const ys = [q[1], q[3], q[5], q[7]] as number[];
    centres.push({ x: xs.reduce((a, b) => a + b, 0) / 4, y: ys.reduce((a, b) => a + b, 0) / 4 });
  }
  centres.push({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  const out: { x: number; y: number }[] = [];
  for (const c of centres) {
    const x = Math.floor(c.x);
    const y = Math.floor(c.y);
    const inBox = x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;
    const inView = x >= 0 && y >= 0 && x < viewport.width && y < viewport.height;
    if (inBox && inView && !out.some((p) => p.x === x && p.y === y)) out.push({ x, y });
  }
  return out;
}

/** Why the check refused, in words safe to show (no page text). */
export const CLICK_CHECK_REASONS: Record<Exclude<WalkResult, true> | 'setup', string> = {
  nested: 'the click point is on another control inside the target',
  outside: 'the click point is not on the target',
  shadow: 'the click point is inside a shadow tree the check cannot judge',
  moved: 'hovering the target changed what is at the click point',
  unknown: 'the click point on the target could not be checked',
  setup: 'the click point on the target could not be checked in this browser',
};

/**
 * Runs in the isolated world: the element carrying `attr="nonce"`, in the document or an open
 * shadow root. Self-contained: it is sent as source text.
 */
function findMarked(attr: string, nonce: string): Element | null {
  const find = (root: Document | ShadowRoot, depth: number): Element | null => {
    const hit = root.querySelector(`[${attr}="${nonce}"]`);
    if (hit || depth > 10) return hit;
    for (const e of root.querySelectorAll('*')) {
      if (e.shadowRoot) {
        const inner = find(e.shadowRoot, depth + 1);
        if (inner) return inner;
      }
    }
    return null;
  };
  return find(document, 0);
}

/** Runs in the isolated world, on the pinned target: swaps the first mark for a second one. */
function swapMark(this: Element, attr: string, second: string): void {
  this.removeAttribute(attr);
  this.setAttribute(`${attr}-pinned`, second);
}

/** Runs in the isolated world, on the pinned target: whether it still has the second mark; removes it. */
function takeMark(this: Element, attr: string, second: string): boolean {
  const ok = this.getAttribute(`${attr}-pinned`) === second;
  this.removeAttribute(`${attr}-pinned`);
  return ok;
}

/** What `pinTarget` holds for one check: the isolated world and the target in it. */
export interface PinnedTarget {
  contextId: number;
  mainFrame: string;
  targetId: string;
}

/**
 * Finds the target `loc` in a new isolated world and holds it there by identity. The page's own
 * scripts can see the marks this puts on the target for a moment, so each step is verified:
 * 1. a random mark put on the element Playwright resolves (in the page's world);
 * 2. Playwright, outside the page's scripts: exactly one element has it, and it is `loc`;
 * 3. the isolated world finds that element and holds it, takes the mark off and puts a second
 *    random mark on it (the isolated world's DOM calls are the browser's own);
 * 4. Playwright again: exactly one element has the second mark, and it is `loc`;
 * 5. the held element still has the second mark, which is then taken off.
 * A page that moves a mark between the steps makes one of them fail. Undefined when any fails.
 */
async function pinTarget(
  page: Page,
  cdp: CDPSession,
  loc: Locator,
): Promise<PinnedTarget | undefined> {
  const first = randomUUID();
  const second = randomUUID();
  const isOnlyLoc = async (selector: string): Promise<boolean> => {
    const mark = page.locator(`css=${selector}`);
    return (await mark.count()) === 1 && (await loc.and(mark).count()) === 1;
  };
  const marked = await loc
    .evaluate(
      (el, [attr, value]) => el.setAttribute(attr as string, value as string),
      [CLICK_CHECK_ATTR, first],
    )
    .then(
      () => true,
      () => false,
    );
  let targetId: string | undefined;
  try {
    if (!marked || !(await isOnlyLoc(`[${CLICK_CHECK_ATTR}="${first}"]`))) return undefined;
    const { frameTree } = await cdp.send('Page.getFrameTree');
    const mainFrame = frameTree.frame.id;
    const world = await cdp.send('Page.createIsolatedWorld', {
      frameId: mainFrame,
      worldName: 'clear-a11y-click-check',
      grantUniveralAccess: false,
    });
    const contextId = world.executionContextId;
    const found = await cdp.send('Runtime.evaluate', {
      expression: `(${findMarked.toString()})(${JSON.stringify(CLICK_CHECK_ATTR)}, ${JSON.stringify(first)})`,
      contextId,
    });
    targetId = found.result.objectId;
    if (!targetId || found.exceptionDetails) return undefined;
    const swapped = await cdp.send('Runtime.callFunctionOn', {
      objectId: targetId,
      functionDeclaration: swapMark.toString(),
      arguments: [{ value: CLICK_CHECK_ATTR }, { value: second }],
    });
    if (swapped.exceptionDetails) return undefined;
    const still = await isOnlyLoc(`[${CLICK_CHECK_ATTR}-pinned="${second}"]`);
    const taken = await cdp.send('Runtime.callFunctionOn', {
      objectId: targetId,
      functionDeclaration: takeMark.toString(),
      arguments: [{ value: CLICK_CHECK_ATTR }, { value: second }],
      returnByValue: true,
    });
    if (!still || taken.exceptionDetails || taken.result.value !== true) return undefined;
    const pinned = { contextId, mainFrame, targetId };
    targetId = undefined;
    return pinned;
  } catch {
    return undefined;
  } finally {
    if (targetId)
      await cdp.send('Runtime.releaseObject', { objectId: targetId }).catch(() => undefined);
    // Whatever happened, no mark stays on the page.
    await loc
      .evaluate((el, attr) => {
        el.removeAttribute(attr);
        el.removeAttribute(`${attr}-pinned`);
      }, CLICK_CHECK_ATTR)
      .catch(() => undefined);
  }
}

/**
 * Whether the browser reports, for an element between the hit and the target, a shadow root (open
 * or closed) or a listener for a click, press or touch on the element itself. Either makes it a
 * control the walk can't judge.
 */
async function controlBetween(
  cdp: CDPSession,
  objectId: string,
): Promise<'shadow' | 'nested' | undefined> {
  const { node } = await cdp.send('DOM.describeNode', { objectId });
  if ((node.shadowRoots?.length ?? 0) > 0) return 'shadow';
  const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId, depth: 1 });
  const own = listeners.filter(
    (l) => l.backendNodeId === undefined || l.backendNodeId === node.backendNodeId,
  );
  return own.some((l) => CLICK_LISTENER_TYPES.has(l.type)) ? 'nested' : undefined;
}

/**
 * Checks one whole-pixel point for the pinned target: the browser's hit test, `walkFromHit`, then
 * the browser's own view of every element between the hit and the target (`controlBetween`).
 */
async function checkPoint(
  cdp: CDPSession,
  pinned: PinnedTarget,
  page: { x: number; y: number },
): Promise<WalkResult> {
  const release = async (objectId: string | undefined): Promise<void> => {
    if (objectId) await cdp.send('Runtime.releaseObject', { objectId }).catch(() => undefined);
  };
  const hit = await cdp.send('DOM.getNodeForLocation', {
    x: page.x,
    y: page.y,
    includeUserAgentShadowDOM: false,
    ignorePointerEventsNone: false,
  });
  // A point in a child frame: whatever is there, it isn't the target.
  if (hit.frameId !== pinned.mainFrame) return 'nested';
  const { object } = await cdp.send('DOM.resolveNode', {
    backendNodeId: hit.backendNodeId,
    executionContextId: pinned.contextId,
  });
  const hitId = object.objectId;
  if (!hitId) return 'unknown';
  let listId: string | undefined;
  try {
    const walked = await cdp.send('Runtime.callFunctionOn', {
      objectId: hitId,
      functionDeclaration: walkFromHit.toString(),
      arguments: [{ objectId: pinned.targetId }, { value: INTERACTIVE_SELECTOR }],
      returnByValue: true,
    });
    if (walked.exceptionDetails) return 'unknown';
    const value: unknown = walked.result.value;
    if (value !== true) {
      return value === 'nested' || value === 'shadow' || value === 'outside' ? value : 'unknown';
    }
    const list = await cdp.send('Runtime.callFunctionOn', {
      objectId: hitId,
      functionDeclaration: elementsBeforeStop.toString(),
      arguments: [{ objectId: pinned.targetId }, { value: MAX_BETWEEN }],
    });
    listId = list.result.objectId;
    if (list.exceptionDetails || !listId) return 'unknown';
    const { result } = await cdp.send('Runtime.getProperties', {
      objectId: listId,
      ownProperties: true,
    });
    const elements = result.filter((p) => /^\d+$/.test(p.name) && p.value?.objectId);
    try {
      for (const e of elements) {
        const found = await controlBetween(cdp, e.value?.objectId as string);
        if (found) return found;
      }
    } finally {
      for (const e of elements) await release(e.value?.objectId);
    }
    return true;
  } finally {
    await release(listId);
    await release(hitId);
  }
}

/**
 * Finds the point to click on the target `loc` on `page` (see the module comment): the first of
 * `candidatePoints` where the browser's hit test, `walkFromHit` and the browser's view of the
 * elements between (`controlBetween`) all land on the target. A point that lands outside the
 * target moves on to the next; one on another control inside it, in a shadow tree or that can't
 * be checked stops the check. Never sends input. `cdp` is the page's DevTools session.
 */
export async function findClickPoint(
  page: Page,
  cdp: CDPSession,
  loc: Locator,
  box: ClickBox | null,
  viewport: { width: number; height: number },
): Promise<{ point: { x: number; y: number } } | { refused: Exclude<WalkResult, true> }> {
  const pinned = await pinTarget(page, cdp, loc);
  if (!pinned) return { refused: 'unknown' };
  try {
    // The target's boxes, as the browser lays them out.
    const { quads } = await cdp
      .send('DOM.getContentQuads', { objectId: pinned.targetId })
      .catch(() => ({ quads: [] as number[][] }));
    const metrics = await cdp.send('Page.getLayoutMetrics');
    const vv = metrics.cssVisualViewport;
    // Pinch zoom, or a scroll offset between pixels: the page point isn't a whole pixel.
    if (vv.scale !== 1 || !Number.isInteger(vv.pageX) || !Number.isInteger(vv.pageY)) {
      return { refused: 'unknown' };
    }
    for (const point of candidatePoints(quads, box, viewport)) {
      const verdict = await checkPoint(cdp, pinned, {
        x: vv.pageX + point.x,
        y: vv.pageY + point.y,
      });
      if (verdict === true) return { point };
      if (verdict === 'outside') continue;
      return { refused: verdict };
    }
    return { refused: 'outside' };
  } catch {
    return { refused: 'unknown' };
  } finally {
    await cdp.send('Runtime.releaseObject', { objectId: pinned.targetId }).catch(() => undefined);
  }
}

/**
 * Waits, after the pointer moved onto the point, for what hovering starts: running transitions
 * and animations with an end (a delayed `:hover` reveal), at most `capMs`, then two animation
 * frames. Runs in a fresh isolated world, whose timers and frame callbacks the page can't
 * replace. Never throws.
 */
export async function settleAfterHover(cdp: CDPSession, capMs = 1_000): Promise<void> {
  try {
    const { frameTree } = await cdp.send('Page.getFrameTree');
    const world = await cdp.send('Page.createIsolatedWorld', {
      frameId: frameTree.frame.id,
      worldName: 'clear-a11y-click-settle',
      grantUniveralAccess: false,
    });
    await cdp.send('Runtime.evaluate', {
      expression: `new Promise((resolve) => {
        let wait = 0;
        for (const a of document.getAnimations()) {
          if (a.playState !== 'running' || !a.effect) continue;
          const end = Number(a.effect.getComputedTiming().endTime);
          const now = Number(a.currentTime ?? 0);
          if (Number.isFinite(end) && Number.isFinite(now)) wait = Math.max(wait, end - now);
        }
        const frames = () => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
        setTimeout(frames, Math.min(Math.max(0, wait), ${capMs}));
        setTimeout(() => resolve(true), ${capMs + 500});
      })`,
      contextId: world.executionContextId,
      awaitPromise: true,
      returnByValue: true,
    });
  } catch {
    // Nothing to wait for, or the page went away: the check that follows decides.
  }
}
