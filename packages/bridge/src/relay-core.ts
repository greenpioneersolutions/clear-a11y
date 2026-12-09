// CDP relay between Playwright's `chromium.connectOverCDP` socket and the extension's `chrome.debugger`.
//
// chrome.debugger attaches to one tab target, not to the browser, so the relay answers Playwright's
// browser-level handshake itself and shows Playwright exactly one page target (the user's tab) under
// the fixed session id TAB_SESSION. Other commands are forwarded to the tab only if they are on the
// allow-list (cdp-methods.ts); the rest are refused.
//
// Handshake checked against playwright-core 1.61.1 (CRBrowser.connect with `persistent`, which is what
// connectOverCDP uses):
//   1. Browser.getVersion                      -> answered here.
//   2. Target.setAutoAttach (root)             -> answered here; emits Target.attachedToTarget first.
//      then Target.getTargetInfo (root)        -> answered here (Playwright ignores the result).
//   2'. In parallel: Browser.setDownloadBehavior (browserContextId undefined) -> answered here.
//   3. The page session (TAB_SESSION) then sends Page.*, Runtime.*, Network.*, Emulation.*,
//      Target.setAutoAttach, Runtime.runIfWaitingForDebugger... -> forwarded to the tab.
// Playwright 1.61 never sends Target.getBrowserContexts or Target.setDiscoverTargets on connectOverCDP;
// they are answered anyway for other CDP clients. Closing a connectOverCDP browser only closes the
// socket (no Browser.close), but Browser.close is still swallowed in case a client sends it.
//
// context.newCDPSession(page), which the voice engine uses, is answered here too (Playwright 1.61
// CRBrowserContext.newCDPSession): Target.attachToBrowserTarget on the root gets BROWSER_SESSION, a
// virtual session on which only Target.attachToTarget for the scanned tab and Target.detachFromTarget of
// a client session are allowed. Each attach gets a new client session id that maps to the tab itself,
// like TAB_SESSION, with the same allow-list. chrome.debugger can't attach to the browser target, so
// none of this reaches the extension.

import { RELAY_CDP_METHODS } from './cdp-methods.js';

export const TAB_SESSION = 'clear-a11y-tab';
/** The virtual browser session that Target.attachToBrowserTarget answers with. */
export const BROWSER_SESSION = 'clear-a11y-browser';
/** Client sessions (context.newCDPSession) are `${CLIENT_SESSION_PREFIX}<n>`; Chrome's own ids are hex. */
export const CLIENT_SESSION_PREFIX = 'clear-a11y-client-';

/**
 * Playwright asserts that an attached target has a browserContextId (CRBrowser._onAttachedToTarget) and
 * falls back to its default context when the id is unknown. chrome.debugger normally reports one; this
 * placeholder is used only if it does not.
 */
export const FALLBACK_BROWSER_CONTEXT_ID = 'clear-a11y-default-context';

/** What the relay answers Browser.getVersion with when the extension did not say which browser it is. */
export const PLACEHOLDER_BROWSER = {
  product: 'Chrome/ClearA11yRelay',
  userAgent: 'ClearA11yRelay',
};

const RELAY_ERROR_CODE = -32000;
export const NOT_AVAILABLE = 'Not available through the Clear A11Y extension relay';
const DETACHED = 'The Clear A11Y extension detached from the tab';

export interface CdpRequest {
  id: number;
  method: string;
  params?: Record<string, unknown>;
  sessionId?: string;
}

export interface ExtensionPort {
  /** Ask the extension to attach the debugger to the tab; resolves with Target.getTargetInfo's targetInfo. */
  attach(): Promise<Record<string, unknown>>;
  /**
   * Forward a command; sessionId undefined = the tab itself. Rejects with the CDP error message.
   * `arrived` must be called synchronously when the extension's answer arrives, before the promise
   * settles, so the relay can keep the reply in order with the events that follow it.
   */
  command(
    method: string,
    params: Record<string, unknown> | undefined,
    sessionId: string | undefined,
    arrived?: () => void,
  ): Promise<unknown>;
}

/** A reply whose answer has arrived from the extension but is still on its way through handlePlaywright. */
interface ReplySlot {
  message?: object;
}

class RelayError extends Error {}

type State = 'idle' | 'attaching' | 'attached' | 'detached';

interface QueuedEvent {
  sessionId?: string;
  method: string;
  params?: unknown;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : String(error);
}

export class RelayCore {
  private state: State = 'idle';
  private attachPromise: Promise<void> | undefined;
  private targetInfo: Record<string, unknown> | undefined;
  private queued: QueuedEvent[] = [];
  /**
   * What goes to Playwright, in the order it arrived from the extension. Chrome sends a command's reply
   * and the events after it in order, and Playwright depends on that: it sends Page.getFrameTree and
   * Runtime.enable together and only listens for execution contexts once it has the frame tree. A reply
   * goes out a few awaits after the extension's message settles it, while an event used to go out at
   * once; when both arrived in one network chunk (ws delivers them back to back, with no microtask in
   * between), the event overtook the reply, Playwright dropped the page's context and every
   * page.evaluate waited forever. So a reply holds its place from the moment it arrives, and events
   * behind it wait. With nothing waiting, an event goes out at once.
   */
  private outbox: Array<{ event: QueuedEvent } | { reply: ReplySlot } | { detached: object }> = [];
  private detachedEmitted = false;
  /** Open client sessions (context.newCDPSession), all on the tab. */
  private clientSessions = new Set<string>();
  private nextClientSession = 1;

  constructor(
    private readonly port: ExtensionPort,
    private readonly send: (message: object) => void,
    /** The user's browser, from the extension's hello; Browser.getVersion reports it. */
    private readonly browser: { product: string; userAgent: string } = PLACEHOLDER_BROWSER,
  ) {}

  get attached(): boolean {
    return this.state === 'attached';
  }

  /** Handles one message from Playwright; replies (and events) go through `send`. Never throws. */
  async handlePlaywright(request: CdpRequest): Promise<void> {
    const { id, sessionId } = request;
    const slot: { reply?: ReplySlot } = {};
    let message: object;
    try {
      const result = await this.dispatch(request, slot);
      message = sessionId === undefined ? { id, result } : { id, sessionId, result };
    } catch (error) {
      const err = { code: RELAY_ERROR_CODE, message: errorMessage(error) };
      message = sessionId === undefined ? { id, error: err } : { id, sessionId, error: err };
    }
    if (slot.reply) {
      slot.reply.message = message;
      this.flush();
    } else {
      // Answered by the relay itself, or the extension never answered (timeout, disconnect).
      this.emit(message);
    }
  }

  /** An event from the extension's chrome.debugger.onEvent. */
  handleExtensionEvent(event: { sessionId?: string; method: string; params?: unknown }): void {
    if (this.state === 'detached') return;
    if (this.state !== 'attached') {
      this.queued.push(event);
      return;
    }
    if (this.outbox.length === 0) this.emitEvent(event);
    else this.outbox.push({ event });
  }

  /** The extension or user detached the debugger. Emits Target.detachedFromTarget once. */
  handleDetached(): void {
    const wasAttached = this.state === 'attached';
    this.state = 'detached';
    this.queued = [];
    if (!wasAttached || this.detachedEmitted) return;
    this.detachedEmitted = true;
    // Playwright's CRBrowser._onDetachedFromTarget finds the page by targetId, so send it when known.
    const targetId = this.targetInfo?.['targetId'];
    const withTarget = (params: Record<string, unknown>) =>
      typeof targetId === 'string' ? { ...params, targetId } : params;
    const messages: object[] = [
      { method: 'Target.detachedFromTarget', params: withTarget({ sessionId: TAB_SESSION }) },
      // Each client session closes when its browser session hears that it was detached.
      ...[...this.clientSessions].map((sessionId) => ({
        method: 'Target.detachedFromTarget',
        sessionId: BROWSER_SESSION,
        params: withTarget({ sessionId }),
      })),
    ];
    this.clientSessions.clear();
    for (const detached of messages) {
      // After the replies and events that arrived before it; events still waiting are kept, not dropped.
      if (this.outbox.length === 0) this.emit(detached);
      else this.outbox.push({ detached });
    }
  }

  private async dispatch(request: CdpRequest, slot: { reply?: ReplySlot }): Promise<unknown> {
    const { method, params, sessionId } = request;
    if (sessionId === undefined) return this.dispatchRoot(method, params, slot);
    if (sessionId === TAB_SESSION) {
      if (method === 'Browser.close') return {};
      return this.forward(method, params, undefined, slot);
    }
    if (sessionId === BROWSER_SESSION) return this.dispatchBrowserSession(method, params);
    if (sessionId.startsWith(CLIENT_SESSION_PREFIX)) {
      if (!this.clientSessions.has(sessionId)) {
        throw new RelayError(`${NOT_AVAILABLE}: session ${sessionId} is closed`);
      }
      return this.forward(method, params, undefined, slot);
    }
    // A child session (frame or worker) that Chrome reported through the tab.
    return this.forward(method, params, sessionId, slot);
  }

  private async dispatchRoot(
    method: string,
    params: Record<string, unknown> | undefined,
    slot: { reply?: ReplySlot },
  ): Promise<unknown> {
    switch (method) {
      case 'Browser.getVersion':
        return {
          protocolVersion: '1.3',
          product: this.browser.product,
          revision: '',
          userAgent: this.browser.userAgent,
          jsVersion: '',
        };
      case 'Target.setAutoAttach':
        await this.ensureAttached();
        return {};
      case 'Target.getTargetInfo':
        await this.ensureAttached();
        return { targetInfo: this.targetInfo };
      case 'Target.setDiscoverTargets':
      case 'Browser.setDownloadBehavior':
      case 'Browser.close':
        // Browser.close is never forwarded: closing Playwright must not close the user's browser.
        return {};
      case 'Target.getBrowserContexts':
        return { browserContextIds: [] };
      case 'Target.attachToBrowserTarget':
        // Virtual: what can be done on this session is limited to dispatchBrowserSession.
        return { sessionId: BROWSER_SESSION };
      case 'Target.detachFromTarget':
        // Not in the brief's table. Detaching the tab's own session is the extension's job (it ends the
        // scan), so a root-level detach of TAB_SESSION is acknowledged and not forwarded. Detaching a child
        // session is forwarded below: the tab is the parent of child sessions in chrome.debugger.
        if (params?.['sessionId'] === TAB_SESSION) return {};
        return this.forward(method, params, undefined, slot);
      default:
        return this.forward(method, params, undefined, slot);
    }
  }

  /** The virtual browser session: opening and closing client sessions on the scanned tab, nothing else. */
  private async dispatchBrowserSession(
    method: string,
    params: Record<string, unknown> | undefined,
  ): Promise<unknown> {
    switch (method) {
      case 'Target.attachToTarget': {
        await this.ensureAttached();
        // Only the tab the user is scanning, and only as a flat session (ids on this one socket).
        if (
          params?.['targetId'] !== this.targetInfo?.['targetId'] ||
          params?.['flatten'] !== true
        ) {
          throw new RelayError(`${NOT_AVAILABLE}: ${method} (only the scanned tab)`);
        }
        const sessionId = `${CLIENT_SESSION_PREFIX}${this.nextClientSession++}`;
        this.clientSessions.add(sessionId);
        return { sessionId };
      }
      case 'Target.detachFromTarget': {
        const sessionId = params?.['sessionId'];
        // Closing a client session only forgets it; the debugger stays on the tab for the scan.
        if (typeof sessionId === 'string' && this.clientSessions.delete(sessionId)) return {};
        throw new RelayError(`${NOT_AVAILABLE}: ${method}`);
      }
      default:
        throw new RelayError(`${NOT_AVAILABLE}: ${method}`);
    }
  }

  private async forward(
    method: string,
    params: Record<string, unknown> | undefined,
    sessionId: string | undefined,
    slot: { reply?: ReplySlot },
  ): Promise<unknown> {
    // Allow-list (ADR 0027): only what Playwright needs to read the page reaches the user's tab. It
    // keeps out anything that would close the tab, open targets, navigate, or read other sites' data.
    if (!RELAY_CDP_METHODS.has(method)) throw new RelayError(`${NOT_AVAILABLE}: ${method}`);
    if (this.state === 'detached') throw new RelayError(DETACHED);
    return this.port.command(method, params, sessionId, () => {
      // The answer just arrived: hold this reply's place ahead of any event that arrives after it.
      const reply: ReplySlot = {};
      slot.reply = reply;
      this.outbox.push({ reply });
    });
  }

  /** Sends everything at the head of the outbox that is ready, stopping at a reply still on its way. */
  private flush(): void {
    while (this.outbox.length > 0) {
      const head = this.outbox[0];
      if (head === undefined) break;
      if ('reply' in head) {
        if (head.reply.message === undefined) return;
        this.emit(head.reply.message);
      } else if ('event' in head) {
        // Accepted while attached; events after a detach never get in (handleExtensionEvent).
        this.emitEvent(head.event);
      } else {
        this.emit(head.detached);
      }
      this.outbox.shift();
    }
  }

  private ensureAttached(): Promise<void> {
    if (this.state === 'detached') return Promise.reject(new RelayError(DETACHED));
    if (this.state === 'attached') return Promise.resolve();
    if (!this.attachPromise) {
      this.state = 'attaching';
      this.attachPromise = this.attach().catch((error: unknown) => {
        // Let a later Target.setAutoAttach try again.
        this.attachPromise = undefined;
        if (this.state === 'attaching') this.state = 'idle';
        this.queued = [];
        throw error;
      });
    }
    return this.attachPromise;
  }

  private async attach(): Promise<void> {
    const info = await this.port.attach();
    // The tab may have been detached while the extension was attaching.
    if (this.state !== 'attaching') throw new RelayError(DETACHED);
    const browserContextId =
      typeof info['browserContextId'] === 'string' && info['browserContextId'] !== ''
        ? info['browserContextId']
        : FALLBACK_BROWSER_CONTEXT_ID;
    this.targetInfo = { ...info, browserContextId };
    this.state = 'attached';
    this.emit({
      method: 'Target.attachedToTarget',
      params: {
        sessionId: TAB_SESSION,
        targetInfo: { ...this.targetInfo, attached: true },
        waitingForDebugger: false,
      },
    });
    const queued = this.queued;
    this.queued = [];
    for (const event of queued) this.emitEvent(event);
  }

  private emitEvent(event: QueuedEvent): void {
    const message: Record<string, unknown> = {
      method: event.method,
      sessionId: event.sessionId ?? TAB_SESSION,
    };
    if (event.params !== undefined) message['params'] = event.params;
    this.emit(message);
  }

  private emit(message: object): void {
    try {
      this.send(message);
    } catch {
      // The Playwright socket went away; the owner of `send` handles the close.
    }
  }
}
