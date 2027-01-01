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
 * - the click is a mouse click at exactly that point (`page.mouse.click`), with no offset for
 *   Playwright to work out and no `force`.
 * No input is sent before the check passes: actionability is waited for with element states, not a
 * trial click (a trial click sends real mouse events the page can see).
 *
 * It needs Chromium's DevTools protocol. In another browser the step fails, with a reason.
 */

/**
 * What counts as a control of its own inside or over a flow step's target: a click that lands on
 * one of these (other than the target) would press it, not the target. Frames and embedded
 * objects count too: what they hold can't be seen from the page. `[onclick]` is a partial
 * measure: a nested element that only listens for clicks through `addEventListener` can't be
 * told apart from plain content. Passed to in-page code.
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
export type WalkResult = true | 'nested' | 'outside' | 'shadow' | 'unknown';

/**
 * Runs in an isolated world, on the element the browser's hit test found (`this`). Walks up from
 * it (through `parentNode`, and from a shadow root to its host) to the element carrying
 * `attr="nonce"`, the target. The point is on the target when the walk reaches it without passing:
 * a control (`interactive`), a label whose control isn't the target, or a shadow host other than
 * the target (the point is inside someone else's shadow tree, open or closed, whose controls the
 * walk can't judge). When the target is a label, the control it labels counts as the target; when
 * the point isn't inside the target, it still counts if it is inside one of the target's labels
 * with nothing of the above between. Self-contained: it is sent as source text.
 */
export function walkFromHit(
  this: Node,
  attr: string,
  nonce: string,
  interactive: string,
): WalkResult {
  const isTarget = (n: Node | null): boolean =>
    n instanceof Element && n.getAttribute(attr) === nonce;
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
  const target = chain.find((c) => isTarget(c.el))?.el;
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
      if (el instanceof HTMLLabelElement && el.control && !isTarget(el.control)) return 'nested';
    }
    return undefined;
  };
  if (target) return between(target) ?? true;
  for (const { el } of chain) {
    if (el instanceof HTMLLabelElement && isTarget(el.control)) return between(el) ?? true;
  }
  return 'outside';
}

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

/**
 * Finds the point to click on the target `loc` on `page` (see the module comment): the first of
 * `candidatePoints` where the browser's hit test and `walkFromHit` land on the target. A point
 * that lands outside the target moves on to the next; one on another control inside it, in a
 * shadow tree or that can't be checked stops the check. Never sends input. `cdp` is the page's
 * DevTools session.
 */
export async function findClickPoint(
  page: Page,
  cdp: CDPSession,
  loc: Locator,
  box: ClickBox | null,
  viewport: { width: number; height: number },
): Promise<{ point: { x: number; y: number } } | { refused: Exclude<WalkResult, true> }> {
  const nonce = randomUUID();
  const marked = await loc
    .evaluate(
      (el, [attr, value]) => el.setAttribute(attr as string, value as string),
      [CLICK_CHECK_ATTR, nonce],
    )
    .then(
      () => true,
      () => false,
    );
  if (!marked) return { refused: 'unknown' };
  const release = async (objectId: string | undefined): Promise<void> => {
    if (objectId) await cdp.send('Runtime.releaseObject', { objectId }).catch(() => undefined);
  };
  try {
    // The target as Playwright finds it (outside the page's scripts) must be the one element
    // carrying the mark.
    const mark = page.locator(`css=[${CLICK_CHECK_ATTR}="${nonce}"]`);
    if ((await mark.count()) !== 1 || (await loc.and(mark).count()) !== 1) {
      return { refused: 'unknown' };
    }
    const { frameTree } = await cdp.send('Page.getFrameTree');
    const mainFrame = frameTree.frame.id;
    const world = await cdp.send('Page.createIsolatedWorld', {
      frameId: mainFrame,
      worldName: 'clear-a11y-click-check',
      grantUniveralAccess: false,
    });
    const contextId = world.executionContextId;
    // The target's boxes, as the browser lays them out.
    const found = await cdp.send('Runtime.evaluate', {
      expression: `(${findMarked.toString()})(${JSON.stringify(CLICK_CHECK_ATTR)}, ${JSON.stringify(nonce)})`,
      contextId,
    });
    const targetId = found.result.objectId;
    if (!targetId || found.exceptionDetails) return { refused: 'unknown' };
    const { quads } = await cdp
      .send('DOM.getContentQuads', { objectId: targetId })
      .catch(() => ({ quads: [] as number[][] }));
    await release(targetId);
    const metrics = await cdp.send('Page.getLayoutMetrics');
    const vv = metrics.cssVisualViewport;
    // Pinch zoom, or a scroll offset between pixels: the page point isn't a whole pixel.
    if (vv.scale !== 1 || !Number.isInteger(vv.pageX) || !Number.isInteger(vv.pageY)) {
      return { refused: 'unknown' };
    }
    for (const point of candidatePoints(quads, box, viewport)) {
      const hit = await cdp.send('DOM.getNodeForLocation', {
        x: vv.pageX + point.x,
        y: vv.pageY + point.y,
        includeUserAgentShadowDOM: false,
        ignorePointerEventsNone: false,
      });
      // A point in a child frame: whatever is there, it isn't the target.
      if (hit.frameId !== mainFrame) return { refused: 'nested' };
      const { object } = await cdp.send('DOM.resolveNode', {
        backendNodeId: hit.backendNodeId,
        executionContextId: contextId,
      });
      if (!object.objectId) return { refused: 'unknown' };
      const { result, exceptionDetails } = await cdp.send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: walkFromHit.toString(),
        arguments: [{ value: CLICK_CHECK_ATTR }, { value: nonce }, { value: INTERACTIVE_SELECTOR }],
        returnByValue: true,
      });
      await release(object.objectId);
      if (exceptionDetails) return { refused: 'unknown' };
      const value: unknown = result.value;
      if (value === true) return { point };
      if (value === 'outside') continue;
      return { refused: value === 'nested' || value === 'shadow' ? value : 'unknown' };
    }
    return { refused: 'outside' };
  } catch {
    return { refused: 'unknown' };
  } finally {
    await loc
      .evaluate((el, attr) => el.removeAttribute(attr), CLICK_CHECK_ATTR)
      .catch(() => undefined);
  }
}
