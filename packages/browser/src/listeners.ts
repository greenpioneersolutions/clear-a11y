import type { CDPSession, Page } from 'playwright';
import { getCdpSession } from './session.js';

/**
 * Shared event-listener discovery over the DevTools protocol: the elements a page attached
 * listeners of some types to. Any engine may use it: engine-visual for hover and focus triggers
 * (1.4.13) and click targets (2.5.8), engine-keyboard for click, key, delegated and focus
 * handlers, engine-at for an element's own listener types, engine-voice for click targets and
 * engine-widgets for drag handles. See docs/decisions/2026-12-28-listener-discovery-in-browser.md.
 *
 * `readDocumentListeners` reads `DOMDebugger.getEventListeners` over the whole document
 * (`depth: -1`, piercing shadow roots and same-origin frames) once on a session the caller owns;
 * `markListenedElements` opens its own session, reads, then resolves each listener's node and
 * calls a marking function on it in the page. Listeners on `window` have no node.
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

/** A listener with its handler function's remote object, for callers that read the handler. */
export interface EventListenerRecord extends ListenerRecord {
  handler?: { objectId?: string };
}

/** The part of a DevTools session the reads use (a Playwright `CDPSession`). */
export type ListenerSession = Pick<CDPSession, 'send'>;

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

/**
 * Pure: each node (DevTools `backendNodeId`) with a listener of one of `events`, with the types
 * it listens to, each once. Nodes and types are in the order the protocol listed them. Listeners
 * without a node (on `window`) are left out.
 */
export function listenerTypesByNode(
  listeners: readonly ListenerRecord[],
  events: readonly string[],
): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const l of listeners) {
    if (l.backendNodeId === undefined || !events.includes(l.type)) continue;
    const types = out.get(l.backendNodeId) ?? [];
    if (!types.includes(l.type)) types.push(l.type);
    out.set(l.backendNodeId, types);
  }
  return out;
}

/** Pure: the event types of `listeners`, each once, in the order the protocol listed them. */
export function uniqueListenerTypes(listeners: readonly ListenerRecord[]): string[] {
  return [...new Set(listeners.map((l) => l.type))];
}

/** What `DOMDebugger.getEventListeners` is asked besides the object. */
export interface ReadListenersOptions {
  /** How deep below the object to read: `-1` for the whole subtree. The protocol's default is 1. */
  depth?: number;
  /** Read inside shadow roots and frames too. */
  pierce?: boolean;
}

/**
 * The listeners on a remote object (`DOMDebugger.getEventListeners`). With no options, only the
 * object's own listeners. A DevTools error is thrown.
 */
export async function readListeners(
  cdp: ListenerSession,
  objectId: string,
  options: ReadListenersOptions = {},
): Promise<EventListenerRecord[]> {
  const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId, ...options });
  return listeners;
}

export interface ReadDocumentListenersOptions {
  /** Object group for the `document` (and `window`) remote objects; the caller releases it. */
  objectGroup?: string;
  /**
   * Call `DOM.getDocument` (`depth: 0`) first, so listeners carry their nodes. Default true;
   * a caller whose session already asked for the document may skip it.
   */
  requestDocument?: boolean;
  /**
   * Also evaluate `window` (right after `document`) and return its remote object id, for a caller
   * that reads the listeners on `window` itself (`readListeners` with `depth: 0`).
   */
  window?: boolean;
}

export interface DocumentListeners {
  /** The `document` remote object. */
  documentObjectId: string;
  /** The `window` remote object, when `window` was asked for and it has one. */
  windowObjectId?: string;
  /** Every listener in the document, the whole tree, shadow roots and frames pierced. */
  listeners: EventListenerRecord[];
}

/**
 * Reads every listener in the page's document over a session the caller owns: `DOM.getDocument`
 * (unless `requestDocument` is false), `Runtime.evaluate('document')`, then
 * `DOMDebugger.getEventListeners` with `depth: -1` and `pierce: true`. Undefined when the document
 * has no remote object (nothing is read). A DevTools error is thrown: callers decide whether a
 * failed read is a failure or a fallback.
 */
export async function readDocumentListeners(
  cdp: ListenerSession,
  options: ReadDocumentListenersOptions = {},
): Promise<DocumentListeners | undefined> {
  const { objectGroup, requestDocument = true, window: withWindow = false } = options;
  const group = objectGroup === undefined ? {} : { objectGroup };
  if (requestDocument) await cdp.send('DOM.getDocument', { depth: 0 });
  const doc = await cdp.send('Runtime.evaluate', { expression: 'document', ...group });
  const win = withWindow
    ? await cdp.send('Runtime.evaluate', { expression: 'window', ...group })
    : undefined;
  const documentObjectId = doc.result.objectId;
  if (!documentObjectId) return undefined;
  const listeners = await readListeners(cdp, documentObjectId, { depth: -1, pierce: true });
  const windowObjectId = win?.result.objectId;
  return windowObjectId === undefined
    ? { documentObjectId, listeners }
    : { documentObjectId, windowObjectId, listeners };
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
    const read = await readDocumentListeners(cdp);
    if (!read) return { marked: 0, left: false, failed: true };
    const nodes = listenerNodeIds(read.listeners, events);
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
