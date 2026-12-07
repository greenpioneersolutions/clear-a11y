import { describe, expect, it } from 'vitest';
import {
  FALLBACK_BROWSER_CONTEXT_ID,
  RelayCore,
  TAB_SESSION,
  type ExtensionPort,
} from './relay-core.js';

const tabInfo = {
  targetId: 'T1',
  type: 'page',
  title: 'Example',
  url: 'https://example.com/',
  attached: true,
  browserContextId: 'C1',
};

interface Call {
  method: string;
  params: Record<string, unknown> | undefined;
  sessionId: string | undefined;
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function setup(
  options: {
    attach?: () => Promise<Record<string, unknown>>;
    command?: (call: Call) => Promise<unknown>;
  } = {},
) {
  const sent: object[] = [];
  const calls: Call[] = [];
  let attachCount = 0;
  const port: ExtensionPort = {
    attach: () => {
      attachCount += 1;
      return options.attach ? options.attach() : Promise.resolve({ ...tabInfo });
    },
    command: (method, params, sessionId) => {
      const call = { method, params, sessionId };
      calls.push(call);
      return options.command ? options.command(call) : Promise.resolve({ ok: method });
    },
  };
  const relay = new RelayCore(port, (message) => sent.push(message));
  return { relay, sent, calls, attachCount: () => attachCount };
}

const attachedEvent = {
  method: 'Target.attachedToTarget',
  params: {
    sessionId: TAB_SESSION,
    targetInfo: { ...tabInfo, attached: true },
    waitingForDebugger: false,
  },
};

describe('RelayCore browser-level handshake', () => {
  it('answers Browser.getVersion itself', async () => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({ id: 1, method: 'Browser.getVersion' });
    expect(sent).toEqual([
      {
        id: 1,
        result: {
          protocolVersion: '1.3',
          product: 'Chrome/ClearA11yRelay',
          revision: '',
          userAgent: 'ClearA11yRelay',
          jsVersion: '',
        },
      },
    ]);
    expect(calls).toEqual([]);
  });

  it('sends Target.attachedToTarget before the setAutoAttach reply and attaches once', async () => {
    const { relay, sent, attachCount } = setup();
    expect(relay.attached).toBe(false);
    await relay.handlePlaywright({
      id: 1,
      method: 'Target.setAutoAttach',
      params: { autoAttach: true, waitForDebuggerOnStart: true, flatten: true },
    });
    await relay.handlePlaywright({ id: 2, method: 'Target.setAutoAttach', params: {} });
    expect(sent).toEqual([attachedEvent, { id: 1, result: {} }, { id: 2, result: {} }]);
    expect(attachCount()).toBe(1);
    expect(relay.attached).toBe(true);
  });

  it('attaches once when two setAutoAttach calls overlap', async () => {
    const gate = deferred<Record<string, unknown>>();
    const { relay, sent, attachCount } = setup({ attach: () => gate.promise });
    const first = relay.handlePlaywright({ id: 1, method: 'Target.setAutoAttach' });
    const second = relay.handlePlaywright({ id: 2, method: 'Target.setAutoAttach' });
    gate.resolve({ ...tabInfo });
    await Promise.all([first, second]);
    expect(attachCount()).toBe(1);
    expect(sent[0]).toEqual(attachedEvent);
    expect(sent.slice(1)).toEqual(
      expect.arrayContaining([
        { id: 1, result: {} },
        { id: 2, result: {} },
      ]),
    );
  });

  it('answers Target.getTargetInfo from the cached target info', async () => {
    const { relay, sent, attachCount } = setup();
    await relay.handlePlaywright({ id: 1, method: 'Target.setAutoAttach' });
    await relay.handlePlaywright({ id: 2, method: 'Target.getTargetInfo' });
    expect(sent.at(-1)).toEqual({ id: 2, result: { targetInfo: tabInfo } });
    expect(attachCount()).toBe(1);
  });

  it('attaches first when Target.getTargetInfo comes before setAutoAttach', async () => {
    const { relay, sent, attachCount } = setup();
    await relay.handlePlaywright({ id: 1, method: 'Target.getTargetInfo' });
    expect(sent).toEqual([attachedEvent, { id: 1, result: { targetInfo: tabInfo } }]);
    await relay.handlePlaywright({ id: 2, method: 'Target.setAutoAttach' });
    expect(sent.at(-1)).toEqual({ id: 2, result: {} });
    expect(attachCount()).toBe(1);
  });

  it('fills in a browserContextId when the tab reports none', async () => {
    const withoutContext: Record<string, unknown> = { ...tabInfo };
    delete withoutContext['browserContextId'];
    const { relay, sent } = setup({ attach: () => Promise.resolve({ ...withoutContext }) });
    await relay.handlePlaywright({ id: 1, method: 'Target.setAutoAttach' });
    expect(sent[0]).toEqual({
      ...attachedEvent,
      params: {
        ...attachedEvent.params,
        targetInfo: { ...tabInfo, browserContextId: FALLBACK_BROWSER_CONTEXT_ID },
      },
    });
  });

  it('acknowledges the no-op browser methods without forwarding them', async () => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({ id: 1, method: 'Target.setDiscoverTargets', params: {} });
    await relay.handlePlaywright({
      id: 2,
      method: 'Browser.setDownloadBehavior',
      params: { behavior: 'deny', eventsEnabled: true },
    });
    await relay.handlePlaywright({ id: 3, method: 'Target.getBrowserContexts' });
    expect(sent).toEqual([
      { id: 1, result: {} },
      { id: 2, result: {} },
      { id: 3, result: { browserContextIds: [] } },
    ]);
    expect(calls).toEqual([]);
  });

  it('replies to Browser.close and never forwards it', async () => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({ id: 9, method: 'Browser.close' });
    expect(sent).toEqual([{ id: 9, result: {} }]);
    expect(calls).toEqual([]);
  });

  it.each([
    'Target.createTarget',
    'Target.createBrowserContext',
    'Target.disposeBrowserContext',
    'Target.closeTarget',
  ])('refuses %s with an error reply', async (method) => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({ id: 4, method, params: { url: 'about:blank' } });
    expect(sent).toEqual([
      {
        id: 4,
        error: { code: -32000, message: 'Not available through the Clear A11Y extension relay' },
      },
    ]);
    expect(calls).toEqual([]);
  });

  it('forwards other root methods to the tab', async () => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({ id: 5, method: 'Storage.getCookies', params: {} });
    expect(calls).toEqual([{ method: 'Storage.getCookies', params: {}, sessionId: undefined }]);
    expect(sent).toEqual([{ id: 5, result: { ok: 'Storage.getCookies' } }]);
  });

  it('acknowledges a root detach of the tab session without forwarding it', async () => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({
      id: 6,
      method: 'Target.detachFromTarget',
      params: { sessionId: TAB_SESSION },
    });
    expect(sent).toEqual([{ id: 6, result: {} }]);
    expect(calls).toEqual([]);
  });

  it('replies with an error when attach rejects, and a later call retries', async () => {
    let fail = true;
    const { relay, sent, attachCount } = setup({
      attach: () =>
        fail
          ? Promise.reject(new Error('Cannot attach to this tab'))
          : Promise.resolve({ ...tabInfo }),
    });
    await relay.handlePlaywright({ id: 1, method: 'Target.setAutoAttach' });
    expect(sent).toEqual([
      { id: 1, error: { code: -32000, message: 'Cannot attach to this tab' } },
    ]);
    expect(relay.attached).toBe(false);
    fail = false;
    await relay.handlePlaywright({ id: 2, method: 'Target.setAutoAttach' });
    expect(sent.slice(1)).toEqual([attachedEvent, { id: 2, result: {} }]);
    expect(attachCount()).toBe(2);
  });
});

describe('RelayCore sessions', () => {
  it('forwards a tab command with no sessionId and echoes TAB_SESSION', async () => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({
      id: 10,
      sessionId: TAB_SESSION,
      method: 'Runtime.evaluate',
      params: { expression: '1+1' },
    });
    expect(calls).toEqual([
      { method: 'Runtime.evaluate', params: { expression: '1+1' }, sessionId: undefined },
    ]);
    expect(sent).toEqual([{ id: 10, sessionId: TAB_SESSION, result: { ok: 'Runtime.evaluate' } }]);
  });

  it('forwards a tab-session Target.setAutoAttach to the tab (frames and workers)', async () => {
    const { relay, calls } = setup();
    await relay.handlePlaywright({
      id: 11,
      sessionId: TAB_SESSION,
      method: 'Target.setAutoAttach',
      params: { autoAttach: true, waitForDebuggerOnStart: true, flatten: true },
    });
    expect(calls).toEqual([
      {
        method: 'Target.setAutoAttach',
        params: { autoAttach: true, waitForDebuggerOnStart: true, flatten: true },
        sessionId: undefined,
      },
    ]);
  });

  it('forwards a child session unchanged', async () => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({ id: 12, sessionId: 'CHILD', method: 'Runtime.enable' });
    expect(calls).toEqual([{ method: 'Runtime.enable', params: undefined, sessionId: 'CHILD' }]);
    expect(sent).toEqual([{ id: 12, sessionId: 'CHILD', result: { ok: 'Runtime.enable' } }]);
  });

  it('turns a command rejection into an error reply', async () => {
    const { relay, sent } = setup({
      command: () => Promise.reject(new Error('Cannot find context with specified id')),
    });
    await relay.handlePlaywright({ id: 13, sessionId: TAB_SESSION, method: 'Runtime.evaluate' });
    expect(sent).toEqual([
      {
        id: 13,
        sessionId: TAB_SESSION,
        error: { code: -32000, message: 'Cannot find context with specified id' },
      },
    ]);
  });

  it('refuses Page.close on the tab session so the user tab stays open', async () => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({ id: 14, sessionId: TAB_SESSION, method: 'Page.close' });
    expect(sent).toEqual([
      {
        id: 14,
        sessionId: TAB_SESSION,
        error: { code: -32000, message: 'Not available through the Clear A11Y extension relay' },
      },
    ]);
    expect(calls).toEqual([]);
  });

  it('refuses Page.close on the root session', async () => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({ id: 15, method: 'Page.close' });
    expect(sent).toEqual([
      {
        id: 15,
        error: { code: -32000, message: 'Not available through the Clear A11Y extension relay' },
      },
    ]);
    expect(calls).toEqual([]);
  });

  it('refuses Target.createTarget on the tab session and Target.closeTarget on a child session', async () => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({ id: 16, sessionId: TAB_SESSION, method: 'Target.createTarget' });
    await relay.handlePlaywright({ id: 17, sessionId: 'child', method: 'Target.closeTarget' });
    expect(sent.map((m) => (m as { error?: { message: string } }).error?.message)).toEqual([
      'Not available through the Clear A11Y extension relay',
      'Not available through the Clear A11Y extension relay',
    ]);
    expect(calls).toEqual([]);
  });

  it('answers Browser.close on the tab session with a no-op', async () => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({ id: 18, sessionId: TAB_SESSION, method: 'Browser.close' });
    expect(sent).toEqual([{ id: 18, sessionId: TAB_SESSION, result: {} }]);
    expect(calls).toEqual([]);
  });

  it('never throws, even when send throws', async () => {
    const port: ExtensionPort = {
      attach: () => Promise.resolve({ ...tabInfo }),
      command: () => Promise.resolve({}),
    };
    const relay = new RelayCore(port, () => {
      throw new Error('socket closed');
    });
    await expect(
      relay.handlePlaywright({ id: 1, method: 'Browser.getVersion' }),
    ).resolves.toBeUndefined();
    await expect(
      relay.handlePlaywright({ id: 2, method: 'Target.setAutoAttach' }),
    ).resolves.toBeUndefined();
    expect(() => relay.handleExtensionEvent({ method: 'Page.loadEventFired' })).not.toThrow();
  });
});

describe('RelayCore events', () => {
  async function attachedSetup() {
    const ctx = setup();
    await ctx.relay.handlePlaywright({ id: 1, method: 'Target.setAutoAttach' });
    ctx.sent.length = 0;
    return ctx;
  }

  it('sends an event without a sessionId under TAB_SESSION', async () => {
    const { relay, sent } = await attachedSetup();
    relay.handleExtensionEvent({ method: 'Page.loadEventFired', params: { timestamp: 1 } });
    expect(sent).toEqual([
      { method: 'Page.loadEventFired', sessionId: TAB_SESSION, params: { timestamp: 1 } },
    ]);
  });

  it('keeps a child sessionId on an event', async () => {
    const { relay, sent } = await attachedSetup();
    relay.handleExtensionEvent({
      sessionId: 'CHILD',
      method: 'Runtime.consoleAPICalled',
      params: { type: 'log' },
    });
    expect(sent).toEqual([
      { method: 'Runtime.consoleAPICalled', sessionId: 'CHILD', params: { type: 'log' } },
    ]);
  });

  it('queues events until attachedToTarget is sent', async () => {
    const gate = deferred<Record<string, unknown>>();
    const { relay, sent } = setup({ attach: () => gate.promise });
    relay.handleExtensionEvent({ method: 'Page.frameNavigated', params: { n: 1 } });
    const pending = relay.handlePlaywright({ id: 1, method: 'Target.setAutoAttach' });
    relay.handleExtensionEvent({ sessionId: 'CHILD', method: 'Runtime.enable', params: { n: 2 } });
    expect(sent).toEqual([]);
    gate.resolve({ ...tabInfo });
    await pending;
    expect(sent).toEqual([
      attachedEvent,
      { method: 'Page.frameNavigated', sessionId: TAB_SESSION, params: { n: 1 } },
      { method: 'Runtime.enable', sessionId: 'CHILD', params: { n: 2 } },
      { id: 1, result: {} },
    ]);
  });

  it('emits Target.detachedFromTarget exactly once', async () => {
    const { relay, sent } = await attachedSetup();
    relay.handleDetached();
    relay.handleDetached();
    expect(sent).toEqual([
      { method: 'Target.detachedFromTarget', params: { sessionId: TAB_SESSION, targetId: 'T1' } },
    ]);
    expect(relay.attached).toBe(false);
  });

  it('drops events and refuses tab commands after a detach', async () => {
    const { relay, sent, calls } = await attachedSetup();
    relay.handleDetached();
    sent.length = 0;
    relay.handleExtensionEvent({ method: 'Page.loadEventFired' });
    await relay.handlePlaywright({ id: 20, sessionId: TAB_SESSION, method: 'Runtime.evaluate' });
    expect(calls).toEqual([]);
    expect(sent).toEqual([
      {
        id: 20,
        sessionId: TAB_SESSION,
        error: { code: -32000, message: 'The Clear A11Y extension detached from the tab' },
      },
    ]);
  });

  it('fails a pending setAutoAttach when the tab detaches during the attach', async () => {
    const gate = deferred<Record<string, unknown>>();
    const { relay, sent } = setup({ attach: () => gate.promise });
    const pending = relay.handlePlaywright({ id: 1, method: 'Target.setAutoAttach' });
    relay.handleDetached();
    gate.resolve({ ...tabInfo });
    await pending;
    expect(sent).toEqual([
      {
        id: 1,
        error: { code: -32000, message: 'The Clear A11Y extension detached from the tab' },
      },
    ]);
  });
});
