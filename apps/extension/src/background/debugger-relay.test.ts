import type { ClientMessage } from '@clear-a11y/bridge/protocol';
import { describe, expect, it } from 'vitest';
import {
  DebuggerRelay,
  NOT_ATTACHED_MESSAGE,
  OTHER_TAB_MESSAGE,
  REFUSED_METHOD_MESSAGE,
  type DebuggerApi,
} from './debugger-relay.js';

type EventListener = Parameters<DebuggerApi['onEvent']['addListener']>[0];
type DetachListener = Parameters<DebuggerApi['onDetach']['addListener']>[0];

const TARGET_INFO = {
  targetId: 'T1',
  type: 'page',
  title: 'Shop',
  url: 'https://shop.test/',
  attached: true,
};

class FakeDebugger implements DebuggerApi {
  attachCalls: Array<{ tabId: number; version: string }> = [];
  detachCalls: number[] = [];
  commands: Array<{
    target: { tabId: number; sessionId?: string };
    method: string;
    params?: object;
  }> = [];
  failWith: string | undefined;
  private readonly eventListeners: EventListener[] = [];
  private readonly detachListeners: DetachListener[] = [];

  onEvent: DebuggerApi['onEvent'] = { addListener: (cb) => void this.eventListeners.push(cb) };
  onDetach: DebuggerApi['onDetach'] = { addListener: (cb) => void this.detachListeners.push(cb) };

  async attach(target: { tabId: number }, version: string): Promise<void> {
    this.attachCalls.push({ tabId: target.tabId, version });
  }

  async detach(target: { tabId: number }): Promise<void> {
    this.detachCalls.push(target.tabId);
  }

  async sendCommand(
    target: { tabId: number; sessionId?: string },
    method: string,
    params?: object,
  ): Promise<unknown> {
    this.commands.push({ target, method, ...(params !== undefined ? { params } : {}) });
    if (this.failWith !== undefined) throw new Error(this.failWith);
    if (method === 'Target.getTargetInfo') return { targetInfo: TARGET_INFO };
    return { echoed: method };
  }

  fireEvent(source: { tabId?: number; sessionId?: string }, method: string, params?: object): void {
    for (const cb of this.eventListeners) cb(source, method, params);
  }

  fireDetach(source: { tabId?: number }, reason: string): void {
    for (const cb of this.detachListeners) cb(source, reason);
  }
}

function setup() {
  const api = new FakeDebugger();
  const sent: ClientMessage[] = [];
  const relay = new DebuggerRelay(api, (m) => sent.push(m));
  return { api, sent, relay };
}

async function attached(tabId = 7) {
  const t = setup();
  t.relay.allowTab(tabId);
  await t.relay.handle({ type: 'cdp-attach', reqId: 1, tabId });
  t.sent.length = 0;
  t.api.commands.length = 0;
  return t;
}

describe('DebuggerRelay', () => {
  it('attaches to the allowed tab and replies with its targetInfo', async () => {
    const { api, sent, relay } = setup();
    relay.allowTab(7);
    await relay.handle({ type: 'cdp-attach', reqId: 1, tabId: 7 });
    expect(api.attachCalls).toEqual([{ tabId: 7, version: '1.3' }]);
    expect(api.commands).toEqual([{ target: { tabId: 7 }, method: 'Target.getTargetInfo' }]);
    expect(sent).toEqual([{ type: 'cdp-response', reqId: 1, result: { targetInfo: TARGET_INFO } }]);
  });

  it('refuses to attach to another tab and never calls attach', async () => {
    const { api, sent, relay } = setup();
    relay.allowTab(7);
    await relay.handle({ type: 'cdp-attach', reqId: 2, tabId: 8 });
    expect(api.attachCalls).toEqual([]);
    expect(sent).toEqual([{ type: 'cdp-response', reqId: 2, error: OTHER_TAB_MESSAGE }]);
  });

  it('refuses to attach when no scan allowed a tab', async () => {
    const { api, sent, relay } = setup();
    await relay.handle({ type: 'cdp-attach', reqId: 3, tabId: 7 });
    expect(api.attachCalls).toEqual([]);
    expect(sent).toEqual([{ type: 'cdp-response', reqId: 3, error: OTHER_TAB_MESSAGE }]);
  });

  it('forwards a command with its sessionId and params', async () => {
    const { api, sent, relay } = await attached();
    await relay.handle({
      type: 'cdp-command',
      reqId: 4,
      tabId: 7,
      sessionId: 'S1',
      method: 'Runtime.evaluate',
      params: { expression: '1+1' },
    });
    expect(api.commands).toEqual([
      {
        target: { tabId: 7, sessionId: 'S1' },
        method: 'Runtime.evaluate',
        params: { expression: '1+1' },
      },
    ]);
    expect(sent).toEqual([
      { type: 'cdp-response', reqId: 4, result: { echoed: 'Runtime.evaluate' } },
    ]);
  });

  it('sends a command without a sessionId to the tab itself', async () => {
    const { api, relay } = await attached();
    await relay.handle({ type: 'cdp-command', reqId: 5, tabId: 7, method: 'Page.enable' });
    expect(api.commands).toEqual([{ target: { tabId: 7 }, method: 'Page.enable' }]);
  });

  it('turns a rejected command into an error reply', async () => {
    const { api, sent, relay } = await attached();
    api.failWith = 'Cannot find context with specified id';
    await relay.handle({ type: 'cdp-command', reqId: 6, tabId: 7, method: 'Runtime.evaluate' });
    expect(sent).toEqual([
      { type: 'cdp-response', reqId: 6, error: 'Cannot find context with specified id' },
    ]);
  });

  it('refuses commands for another tab without sending them', async () => {
    const { api, sent, relay } = await attached();
    await relay.handle({ type: 'cdp-command', reqId: 7, tabId: 8, method: 'Runtime.evaluate' });
    expect(api.commands).toEqual([]);
    expect(sent).toEqual([{ type: 'cdp-response', reqId: 7, error: OTHER_TAB_MESSAGE }]);
  });

  it('refuses commands before attach', async () => {
    const { api, sent, relay } = setup();
    relay.allowTab(7);
    await relay.handle({ type: 'cdp-command', reqId: 8, tabId: 7, method: 'Page.enable' });
    expect(api.commands).toEqual([]);
    expect(sent).toEqual([{ type: 'cdp-response', reqId: 8, error: NOT_ATTACHED_MESSAGE }]);
  });

  it('refuses commands that would close or create targets in the user browser', async () => {
    const { api, sent, relay } = await attached();
    await relay.handle({ type: 'cdp-command', reqId: 9, tabId: 7, method: 'Page.close' });
    await relay.handle({ type: 'cdp-command', reqId: 10, tabId: 7, method: 'Target.createTarget' });
    expect(api.commands).toEqual([]);
    expect(sent).toEqual([
      { type: 'cdp-response', reqId: 9, error: REFUSED_METHOD_MESSAGE },
      { type: 'cdp-response', reqId: 10, error: REFUSED_METHOD_MESSAGE },
    ]);
  });

  it('emits events from the attached tab with their sessionId and ignores other tabs', async () => {
    const { api, sent } = await attached();
    api.fireEvent({ tabId: 8 }, 'Page.loadEventFired', { timestamp: 1 });
    api.fireEvent({}, 'Page.loadEventFired');
    api.fireEvent({ tabId: 7, sessionId: 'S2' }, 'Runtime.consoleAPICalled', { type: 'log' });
    api.fireEvent({ tabId: 7 }, 'Page.loadEventFired');
    expect(sent).toEqual([
      {
        type: 'cdp-event',
        tabId: 7,
        sessionId: 'S2',
        method: 'Runtime.consoleAPICalled',
        params: { type: 'log' },
      },
      { type: 'cdp-event', tabId: 7, method: 'Page.loadEventFired' },
    ]);
  });

  it('emits cdp-detached when Chrome detaches and forgets the tab', async () => {
    const { api, sent, relay } = await attached();
    api.fireDetach({ tabId: 7 }, 'canceled_by_user');
    expect(sent).toEqual([{ type: 'cdp-detached', tabId: 7, reason: 'canceled_by_user' }]);
    api.fireEvent({ tabId: 7 }, 'Page.loadEventFired');
    await relay.handle({ type: 'cdp-command', reqId: 11, tabId: 7, method: 'Page.enable' });
    expect(sent.at(-1)).toEqual({ type: 'cdp-response', reqId: 11, error: NOT_ATTACHED_MESSAGE });
    expect(sent).toHaveLength(2);
  });

  it('ignores Chrome detaching a tab it never attached', () => {
    const { api, sent } = setup();
    api.fireDetach({ tabId: 9 }, 'target_closed');
    expect(sent).toEqual([]);
  });

  it('allowTab(undefined) detaches the attached tab and refuses it afterwards', async () => {
    const { api, sent, relay } = await attached();
    relay.allowTab(undefined);
    expect(api.detachCalls).toEqual([7]);
    await relay.handle({ type: 'cdp-command', reqId: 12, tabId: 7, method: 'Page.enable' });
    await relay.handle({ type: 'cdp-attach', reqId: 13, tabId: 7 });
    expect(api.attachCalls).toHaveLength(1);
    expect(sent).toEqual([
      { type: 'cdp-response', reqId: 12, error: OTHER_TAB_MESSAGE },
      { type: 'cdp-response', reqId: 13, error: OTHER_TAB_MESSAGE },
    ]);
  });

  it('cdp-detach detaches and replies with an empty result', async () => {
    const { api, sent, relay } = await attached();
    await relay.handle({ type: 'cdp-detach', reqId: 14, tabId: 7 });
    expect(api.detachCalls).toEqual([7]);
    expect(sent).toEqual([{ type: 'cdp-response', reqId: 14, result: {} }]);
  });

  it('detachAll detaches every attached tab once', async () => {
    const { api, relay } = await attached();
    await relay.detachAll();
    await relay.detachAll();
    expect(api.detachCalls).toEqual([7]);
  });
});
