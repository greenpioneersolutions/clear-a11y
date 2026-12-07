// CDP relay between Playwright's `chromium.connectOverCDP` socket and the extension's `chrome.debugger`.
//
// chrome.debugger attaches to one tab target, not to the browser, so the relay answers Playwright's
// browser-level handshake itself and shows Playwright exactly one page target (the user's tab) under
// the fixed session id TAB_SESSION. Everything else is forwarded to the tab.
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

export const TAB_SESSION = 'clear-a11y-tab';

/**
 * Playwright asserts that an attached target has a browserContextId (CRBrowser._onAttachedToTarget) and
 * falls back to its default context when the id is unknown. chrome.debugger normally reports one; this
 * placeholder is used only if it does not.
 */
export const FALLBACK_BROWSER_CONTEXT_ID = 'clear-a11y-default-context';

const RELAY_ERROR_CODE = -32000;
const NOT_AVAILABLE = 'Not available through the Clear A11Y extension relay';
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
  /** Forward a command; sessionId undefined = the tab itself. Rejects with the CDP error message. */
  command(
    method: string,
    params: Record<string, unknown> | undefined,
    sessionId: string | undefined,
  ): Promise<unknown>;
}

/** Root-session methods that would create or destroy targets or contexts in the user's own browser. */
const REFUSED_ROOT_METHODS = new Set([
  'Target.createTarget',
  'Target.createBrowserContext',
  'Target.disposeBrowserContext',
  'Target.closeTarget',
]);

/**
 * Tab-session methods refused for the same reason. Playwright sends Page.close on the page session for
 * `page.close({ runBeforeUnload: true })`; forwarding it would close the user's tab.
 */
const REFUSED_TAB_METHODS = new Set(['Page.close']);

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
  private detachedEmitted = false;

  constructor(
    private readonly port: ExtensionPort,
    private readonly send: (message: object) => void,
  ) {}

  get attached(): boolean {
    return this.state === 'attached';
  }

  /** Handles one message from Playwright; replies (and events) go through `send`. Never throws. */
  async handlePlaywright(request: CdpRequest): Promise<void> {
    const { id, sessionId } = request;
    try {
      const result = await this.dispatch(request);
      this.emit(sessionId === undefined ? { id, result } : { id, sessionId, result });
    } catch (error) {
      const err = { code: RELAY_ERROR_CODE, message: errorMessage(error) };
      this.emit(sessionId === undefined ? { id, error: err } : { id, sessionId, error: err });
    }
  }

  /** An event from the extension's chrome.debugger.onEvent. */
  handleExtensionEvent(event: { sessionId?: string; method: string; params?: unknown }): void {
    if (this.state === 'detached') return;
    if (this.state !== 'attached') {
      this.queued.push(event);
      return;
    }
    this.emitEvent(event);
  }

  /** The extension or user detached the debugger. Emits Target.detachedFromTarget once. */
  handleDetached(): void {
    const wasAttached = this.state === 'attached';
    this.state = 'detached';
    this.queued = [];
    if (!wasAttached || this.detachedEmitted) return;
    this.detachedEmitted = true;
    const params: Record<string, unknown> = { sessionId: TAB_SESSION };
    // Playwright's CRBrowser._onDetachedFromTarget finds the page by targetId, so send it when known.
    const targetId = this.targetInfo?.['targetId'];
    if (typeof targetId === 'string') params['targetId'] = targetId;
    this.emit({ method: 'Target.detachedFromTarget', params });
  }

  private async dispatch(request: CdpRequest): Promise<unknown> {
    const { method, params, sessionId } = request;
    if (sessionId === undefined) return this.dispatchRoot(method, params);
    if (sessionId === TAB_SESSION) {
      if (REFUSED_TAB_METHODS.has(method)) throw new RelayError(NOT_AVAILABLE);
      return this.forward(method, params, undefined);
    }
    // A child session (frame or worker) that Chrome reported through the tab.
    return this.forward(method, params, sessionId);
  }

  private async dispatchRoot(
    method: string,
    params: Record<string, unknown> | undefined,
  ): Promise<unknown> {
    if (REFUSED_ROOT_METHODS.has(method)) throw new RelayError(NOT_AVAILABLE);
    switch (method) {
      case 'Browser.getVersion':
        return {
          protocolVersion: '1.3',
          product: 'Chrome/ClearA11yRelay',
          revision: '',
          userAgent: 'ClearA11yRelay',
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
      case 'Target.detachFromTarget':
        // Not in the brief's table. Detaching the tab's own session is the extension's job (it ends the
        // scan), so a root-level detach of TAB_SESSION is acknowledged and not forwarded. Detaching a child
        // session is forwarded below: the tab is the parent of child sessions in chrome.debugger.
        if (params?.['sessionId'] === TAB_SESSION) return {};
        return this.forward(method, params, undefined);
      default:
        return this.forward(method, params, undefined);
    }
  }

  private async forward(
    method: string,
    params: Record<string, unknown> | undefined,
    sessionId: string | undefined,
  ): Promise<unknown> {
    if (this.state === 'detached') throw new RelayError(DETACHED);
    return this.port.command(method, params, sessionId);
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
