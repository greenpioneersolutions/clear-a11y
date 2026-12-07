import type { ClientMessage, ServerMessage } from '@clear-a11y/bridge/protocol';
import { errorMessage, isRecord } from './util.js';

// Forwards CDP between the local bridge and chrome.debugger for ONE tab: the tab the user started a
// Local scan on (security model item 5, ADR 0026). Every cdp-* message for any other tab is refused.

/** The chrome.debugger API surface we use. index.ts adapts `chrome.debugger` to it; tests pass a fake. */
export interface DebuggerApi {
  attach(target: { tabId: number }, version: string): Promise<void>;
  detach(target: { tabId: number }): Promise<void>;
  sendCommand(
    target: { tabId: number; sessionId?: string },
    method: string,
    params?: object,
  ): Promise<unknown>;
  onEvent: {
    addListener(
      cb: (source: { tabId?: number; sessionId?: string }, method: string, params?: object) => void,
    ): void;
  };
  onDetach: { addListener(cb: (source: { tabId?: number }, reason: string) => void): void };
}

export type RelayRequest = Extract<
  ServerMessage,
  { type: 'cdp-attach' | 'cdp-command' | 'cdp-detach' }
>;

export const CDP_VERSION = '1.3';
export const OTHER_TAB_MESSAGE = 'Clear A11Y only attaches to the tab you scan';
export const NOT_ATTACHED_MESSAGE = 'Clear A11Y is not attached to this tab';
export const REFUSED_METHOD_MESSAGE = 'Not available through the Clear A11Y extension';

/**
 * Defense in depth: the bridge's relay already refuses these, but the extension must not let a
 * command create, close or dispose targets and contexts in the user's own browser either.
 */
const REFUSED_METHODS = new Set([
  'Target.createTarget',
  'Target.createBrowserContext',
  'Target.disposeBrowserContext',
  'Target.closeTarget',
  'Browser.close',
  'Page.close',
]);

export class DebuggerRelay {
  private allowed: number | undefined;
  private readonly attached = new Set<number>();

  constructor(
    private readonly api: DebuggerApi,
    private readonly emit: (message: ClientMessage) => void,
  ) {
    api.onEvent.addListener((source, method, params) => {
      if (source.tabId === undefined || !this.attached.has(source.tabId)) return;
      this.emit({
        type: 'cdp-event',
        tabId: source.tabId,
        ...(source.sessionId !== undefined ? { sessionId: source.sessionId } : {}),
        method,
        ...(params !== undefined ? { params } : {}),
      });
    });
    api.onDetach.addListener((source, reason) => {
      if (source.tabId === undefined || !this.attached.delete(source.tabId)) return;
      this.emit({ type: 'cdp-detached', tabId: source.tabId, reason });
    });
  }

  /** The tab a Local scan may attach to, or undefined outside a scan. */
  get allowedTab(): number | undefined {
    return this.allowed;
  }

  /** Only this tab may be attached; set by the service worker when the user starts a Local scan. */
  allowTab(tabId: number | undefined): void {
    this.allowed = tabId;
    for (const attachedTab of [...this.attached]) {
      if (attachedTab !== tabId) void this.detachTab(attachedTab);
    }
  }

  /** Handles cdp-attach / cdp-command / cdp-detach from the bridge; replies with cdp-response. */
  async handle(message: RelayRequest): Promise<void> {
    switch (message.type) {
      case 'cdp-attach':
        await this.reply(message.reqId, () => this.attach(message.tabId));
        break;
      case 'cdp-command':
        await this.reply(message.reqId, () => this.command(message));
        break;
      case 'cdp-detach':
        // Detaching is always allowed: it can only reduce access.
        await this.reply(message.reqId, async () => {
          await this.detachTab(message.tabId);
          return {};
        });
        break;
    }
  }

  async detachAll(): Promise<void> {
    await Promise.all([...this.attached].map((tabId) => this.detachTab(tabId)));
  }

  private async reply(reqId: number, work: () => Promise<unknown>): Promise<void> {
    try {
      const result = await work();
      this.emit({ type: 'cdp-response', reqId, result });
    } catch (error) {
      this.emit({ type: 'cdp-response', reqId, error: errorMessage(error) });
    }
  }

  private assertAllowed(tabId: number): void {
    if (this.allowed === undefined || tabId !== this.allowed) throw new Error(OTHER_TAB_MESSAGE);
  }

  private async attach(tabId: number): Promise<unknown> {
    this.assertAllowed(tabId);
    if (!this.attached.has(tabId)) {
      await this.api.attach({ tabId }, CDP_VERSION);
      this.attached.add(tabId);
      // The scan may have ended (or moved on) while Chrome was attaching.
      if (this.allowed !== tabId) {
        await this.detachTab(tabId);
        throw new Error(OTHER_TAB_MESSAGE);
      }
    }
    const info = await this.api.sendCommand({ tabId }, 'Target.getTargetInfo');
    const targetInfo = isRecord(info) ? info['targetInfo'] : undefined;
    if (!isRecord(targetInfo)) throw new Error('Chrome did not describe the tab');
    return { targetInfo };
  }

  private async command(message: Extract<RelayRequest, { type: 'cdp-command' }>): Promise<unknown> {
    const { tabId, sessionId, method } = message;
    this.assertAllowed(tabId);
    if (!this.attached.has(tabId)) throw new Error(NOT_ATTACHED_MESSAGE);
    if (REFUSED_METHODS.has(method)) throw new Error(REFUSED_METHOD_MESSAGE);
    const target = sessionId === undefined ? { tabId } : { tabId, sessionId };
    const params = isRecord(message.params) ? message.params : undefined;
    const result = await this.api.sendCommand(target, method, params);
    return result ?? {};
  }

  private async detachTab(tabId: number): Promise<void> {
    if (!this.attached.delete(tabId)) return;
    try {
      await this.api.detach({ tabId });
    } catch {
      // Already detached: the tab closed or the user dismissed the debugging banner.
    }
  }
}
