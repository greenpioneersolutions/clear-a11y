import type { Page } from 'playwright';
import { getCdpSession } from './session.js';

/**
 * Shared event-listener discovery over the DevTools protocol: the elements a page attached
 * listeners of some types to. Any engine may use it; engine-visual uses it for hover and focus
 * triggers (1.4.13) and for click targets (2.5.8). See
 * docs/decisions/2026-12-28-listener-discovery-in-browser.md.
 *
 * It reads `DOMDebugger.getEventListeners` over the whole document (`depth: -1`, piercing shadow
 * roots and same-origin frames) once, then resolves each listener's node and calls a marking
 * function on it in the page. Listeners on `window` have no node and are never returned.
 */

/** Event types that make an element act like a mouse control. */
export const CLICK_EVENTS: readonly string[] = [
  'click',
  'mousedown',
  'pointerdown',
  'mouseup',
  'pointerup',
];

/** One listener as `DOMDebugger.getEventListeners` returns it (only what is read here). */
export interface ListenerRecord {
  type: string;
  backendNodeId?: number;
}

/**
 * Pure: the nodes (DevTools `backendNodeId`s) with a listener of one of `events`, each once, in
 * the order the protocol listed them. Listeners without a node (on `window`) are left out.
 */
export function listenerNodeIds(
  listeners: readonly ListenerRecord[],
  events: readonly string[],
): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const l of listeners) {
    if (l.backendNodeId === undefined || !events.includes(l.type)) continue;
    if (seen.has(l.backendNodeId)) continue;
    seen.add(l.backendNodeId);
    out.push(l.backendNodeId);
  }
  return out;
}

export interface MarkListenedOptions {
  /** Event types whose listeners count. */
  events: readonly string[];
  /**
   * A function declaration (source text) called on each listener's node as `this`, with `args`.
   * It marks the node in the page (a `window` property of the caller's own) and returns `true`
   * when it counted the node.
   */
  mark: string;
  /** Arguments passed to `mark`, as JSON values. */
  args?: readonly unknown[];
  /** Most nodes counted. */
  max: number;
  /** Nodes examined at most, per `max` (bounds the DevTools round trips on huge pages). Default 4. */
  examineFactor?: number;
}

export interface MarkListenedResult {
  /** Nodes `mark` counted. */
  marked: number;
  /** Nodes with a listener were left unexamined (`max` or the examine bound was reached). */
  left: boolean;
  /** The DevTools read did not work: nothing was examined. */
  failed: boolean;
}

/**
 * Calls `options.mark` on each node with a listener of one of `options.events` (the whole
 * document, shadow roots pierced), until `max` were counted or `max * examineFactor` were
 * examined. Never throws: a failed DevTools read returns `failed`, so callers fall back to the
 * sources of their own.
 */
export async function markListenedElements(
  page: Page,
  options: MarkListenedOptions,
): Promise<MarkListenedResult> {
  const { events, mark, args = [], max, examineFactor = 4 } = options;
  if (max <= 0) return { marked: 0, left: false, failed: false };
  let cdp: Awaited<ReturnType<typeof getCdpSession>> | undefined;
  try {
    cdp = await getCdpSession(page);
    await cdp.send('DOM.getDocument', { depth: 0 });
    const { result } = await cdp.send('Runtime.evaluate', { expression: 'document' });
    if (!result.objectId) return { marked: 0, left: false, failed: true };
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', {
      objectId: result.objectId,
      depth: -1,
      pierce: true,
    });
    const nodes = listenerNodeIds(listeners, events);
    let marked = 0;
    for (const [i, backendNodeId] of nodes.entries()) {
      if (marked >= max || i >= max * examineFactor) return { marked, left: true, failed: false };
      const { object } = await cdp
        .send('DOM.resolveNode', { backendNodeId })
        .catch(() => ({ object: undefined }));
      if (!object?.objectId) continue;
      const { result: ok } = await cdp.send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: mark,
        arguments: args.map((value) => ({ value })),
        returnByValue: true,
      });
      if (ok.value === true) marked++;
    }
    return { marked, left: false, failed: false };
  } catch {
    return { marked: 0, left: false, failed: true };
  } finally {
    await cdp?.detach().catch(() => undefined);
  }
}
