import { describe, expect, it } from 'vitest';
import { RELAY_CDP_METHODS } from './cdp-methods.js';
import {
  FALLBACK_BROWSER_CONTEXT_ID,
  NOT_AVAILABLE,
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
  /** What the server calls the moment the extension's answer arrives (before the promise settles). */
  arrived?: () => void;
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
    command: (method, params, sessionId, arrived) => {
      const call = { method, params, sessionId };
      calls.push(call);
      if (options.command) return options.command({ ...call, ...(arrived ? { arrived } : {}) });
      return Promise.resolve({ ok: method });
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

  it("reports the user's browser in Browser.getVersion when the extension named it", async () => {
    const sent: object[] = [];
    const browser = { product: 'Chrome/131.0.6778.86', userAgent: 'Mozilla/5.0 Chrome/131.0.0.0' };
    const relay = new RelayCore(
      { attach: () => Promise.resolve({}), command: () => Promise.resolve({}) },
      (m) => sent.push(m),
      browser,
    );
    await relay.handlePlaywright({ id: 1, method: 'Browser.getVersion' });
    expect(sent).toEqual([{ id: 1, result: expect.objectContaining(browser) }]);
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
    // Would create, close or dispose targets and contexts in the user's own browser.
    'Target.createTarget',
    'Target.createBrowserContext',
    'Target.disposeBrowserContext',
    'Target.closeTarget',
    // Would reach past the tab: other sites' cookies, the whole browser, or navigating the user's tab.
    'Storage.getCookies',
    'Network.getAllCookies',
    'Network.getCookies',
    // Attaching to a target goes only through the virtual browser session, and only to the tab.
    'Target.attachToTarget',
    'Page.navigate',
    'Input.dispatchKeyEvent',
  ])('refuses %s with an error reply that names it', async (method) => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({ id: 4, method, params: { url: 'about:blank' } });
    expect(sent).toEqual([
      { id: 4, error: { code: -32000, message: `${NOT_AVAILABLE}: ${method}` } },
    ]);
    expect(calls).toEqual([]);
  });

  it('forwards allowed root methods to the tab', async () => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({ id: 5, method: 'Runtime.evaluate', params: {} });
    expect(calls).toEqual([{ method: 'Runtime.evaluate', params: {}, sessionId: undefined }]);
    expect(sent).toEqual([{ id: 5, result: { ok: 'Runtime.evaluate' } }]);
  });

  it('allows only reading the page: no input, navigation, cookie, storage or target-creation methods', () => {
    for (const method of RELAY_CDP_METHODS) {
      expect(method, method).toMatch(
        /^(Page|Runtime|DOM|DOMDebugger|Accessibility|Network|Log|Emulation|Target)\./,
      );
      expect(method, method).not.toMatch(/^Input\./);
      expect(method, method).not.toMatch(
        /navigate|reload|close|Cookie|Storage|createTarget|BrowserContext|attachToBrowserTarget|setDeviceMetricsOverride/i,
      );
    }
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
        error: { code: -32000, message: `${NOT_AVAILABLE}: Page.close` },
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
        error: { code: -32000, message: `${NOT_AVAILABLE}: Page.close` },
      },
    ]);
    expect(calls).toEqual([]);
  });

  it('refuses Target.createTarget on the tab session and Target.closeTarget on a child session', async () => {
    const { relay, sent, calls } = setup();
    await relay.handlePlaywright({ id: 16, sessionId: TAB_SESSION, method: 'Target.createTarget' });
    await relay.handlePlaywright({ id: 17, sessionId: 'child', method: 'Target.closeTarget' });
    expect(sent.map((m) => (m as { error?: { message: string } }).error?.message)).toEqual([
      `${NOT_AVAILABLE}: Target.createTarget`,
      `${NOT_AVAILABLE}: Target.closeTarget`,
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

/** Names what Playwright saw, in order: `reply <id>` or the event's method. */
function seen(sent: object[]): string[] {
  return sent.map((m) =>
    'id' in m ? `reply ${String(m.id)}` : String((m as { method: string }).method),
  );
}

/**
 * A command whose answer the test delivers the way the server does: `arrive()` calls the relay's
 * arrival hook and settles the promise in the same tick, as onCdpResponse does.
 */
function heldCommand(method: string) {
  const answer = deferred<unknown>();
  let arrived: (() => void) | undefined;
  const command = (call: Call): Promise<unknown> => {
    if (call.method !== method) return Promise.resolve({});
    arrived = call.arrived;
    return answer.promise;
  };
  const arrive = (result: unknown): void => {
    arrived?.();
    answer.resolve(result);
  };
  return { command, arrive };
}

describe('RelayCore events', () => {
  async function attachedSetup(options: Parameters<typeof setup>[0] = {}) {
    const ctx = setup(options);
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

  it('never lets an event overtake a reply that arrived before it', async () => {
    // Playwright sends Page.getFrameTree and Runtime.enable together and only listens for execution
    // contexts once it has the frame tree; Chrome answers in that order. When the extension's reply and
    // the next event reach the bridge in one network chunk, ws hands them over back to back with no
    // microtask in between, while the reply still has awaits to go. Before the fix the event went out
    // first, Playwright dropped the page's context, and every page.evaluate waited forever (seen in CI).
    const frameTree = heldCommand('Page.getFrameTree');
    const { relay, sent } = await attachedSetup({ command: frameTree.command });
    const pending = relay.handlePlaywright({
      id: 2,
      sessionId: TAB_SESSION,
      method: 'Page.getFrameTree',
    });
    await Promise.resolve();
    frameTree.arrive({ frameTree: { frame: { id: 'F1' } } });
    relay.handleExtensionEvent({
      method: 'Runtime.executionContextCreated',
      params: { context: { id: 1, auxData: { frameId: 'F1' } } },
    });
    await pending;
    expect(seen(sent)).toEqual(['reply 2', 'Runtime.executionContextCreated']);
  });

  it('keeps an event that arrived before a reply ahead of it', async () => {
    const evaluate = heldCommand('Runtime.evaluate');
    const { relay, sent } = await attachedSetup({ command: evaluate.command });
    const pending = relay.handlePlaywright({
      id: 3,
      sessionId: TAB_SESSION,
      method: 'Runtime.evaluate',
    });
    await Promise.resolve();
    relay.handleExtensionEvent({ method: 'Page.loadEventFired' });
    evaluate.arrive({ result: { value: 2 } });
    await pending;
    expect(seen(sent)).toEqual(['Page.loadEventFired', 'reply 3']);
  });

  it('holds later events and a detach behind a reply still on its way, in order', async () => {
    const evaluate = heldCommand('Runtime.evaluate');
    const { relay, sent } = await attachedSetup({ command: evaluate.command });
    const pending = relay.handlePlaywright({
      id: 4,
      sessionId: TAB_SESSION,
      method: 'Runtime.evaluate',
    });
    await Promise.resolve();
    evaluate.arrive({ result: { value: 1 } });
    relay.handleExtensionEvent({ method: 'Page.frameStartedLoading', params: { n: 1 } });
    relay.handleExtensionEvent({ method: 'Page.frameNavigated', params: { n: 2 } });
    relay.handleDetached();
    expect(sent).toEqual([]);
    await pending;
    expect(seen(sent)).toEqual([
      'reply 4',
      'Page.frameStartedLoading',
      'Page.frameNavigated',
      'Target.detachedFromTarget',
    ]);
  });

  it('keeps an error reply in its place too', async () => {
    let arrived: (() => void) | undefined;
    let fail!: (error: Error) => void;
    const { relay, sent } = await attachedSetup({
      command: (call) => {
        arrived = call.arrived;
        return new Promise((_resolve, reject) => {
          fail = reject;
        });
      },
    });
    const pending = relay.handlePlaywright({
      id: 5,
      sessionId: TAB_SESSION,
      method: 'DOM.describeNode',
    });
    await Promise.resolve();
    // onCdpResponse calls `arrived`, then rejects, in the same tick.
    arrived?.();
    fail(new Error("'DOM.bogus' wasn't found"));
    relay.handleExtensionEvent({ method: 'Page.loadEventFired' });
    expect(sent).toEqual([]);
    await pending;
    expect(seen(sent)).toEqual(['reply 5', 'Page.loadEventFired']);
    expect(sent[0]).toMatchObject({ id: 5, error: { message: "'DOM.bogus' wasn't found" } });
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

describe('RelayCore client CDP sessions (context.newCDPSession)', () => {
  // Playwright 1.61 CRBrowserContext.newCDPSession: Target.attachToBrowserTarget on the root, then
  // Target.attachToTarget on that browser session. Detaching sends Runtime.runIfWaitingForDebugger on
  // the client session and Target.detachFromTarget on the browser session.
  async function attachedClient() {
    const ctx = setup();
    await ctx.relay.handlePlaywright({ id: 1, method: 'Target.setAutoAttach' });
    await ctx.relay.handlePlaywright({ id: 2, method: 'Target.attachToBrowserTarget' });
    const browser = (ctx.sent.at(-1) as { result: { sessionId: string } }).result.sessionId;
    await ctx.relay.handlePlaywright({
      id: 3,
      sessionId: browser,
      method: 'Target.attachToTarget',
      params: { targetId: 'T1', flatten: true },
    });
    const client = (ctx.sent.at(-1) as { result: { sessionId: string } }).result.sessionId;
    ctx.sent.length = 0;
    return { ...ctx, browser, client };
  }

  const errorOf = (m: object | undefined) => (m as { error?: { message: string } }).error?.message;

  it('opens a virtual browser session and a client session on the scanned tab without asking the extension', async () => {
    const { calls, browser, client } = await attachedClient();
    expect(browser).toEqual(expect.any(String));
    expect(client).toEqual(expect.any(String));
    expect(new Set([browser, client, TAB_SESSION]).size).toBe(3);
    expect(calls).toEqual([]);
  });

  it('forwards allow-listed commands on the client session to the tab itself', async () => {
    const { relay, sent, calls, client } = await attachedClient();
    await relay.handlePlaywright({
      id: 4,
      sessionId: client,
      method: 'Accessibility.getFullAXTree',
    });
    expect(calls).toEqual([
      { method: 'Accessibility.getFullAXTree', params: undefined, sessionId: undefined },
    ]);
    expect(sent).toEqual([
      { id: 4, sessionId: client, result: { ok: 'Accessibility.getFullAXTree' } },
    ]);
  });

  it('refuses commands off the allow-list on the client session', async () => {
    const { relay, sent, calls, client } = await attachedClient();
    await relay.handlePlaywright({ id: 5, sessionId: client, method: 'Page.navigate' });
    expect(calls).toEqual([]);
    expect(sent).toEqual([
      {
        id: 5,
        sessionId: client,
        error: { code: -32000, message: `${NOT_AVAILABLE}: Page.navigate` },
      },
    ]);
  });

  it('attaches only to the scanned tab, and allows nothing else on the browser session', async () => {
    const { relay, sent, calls, browser } = await attachedClient();
    await relay.handlePlaywright({
      id: 6,
      sessionId: browser,
      method: 'Target.attachToTarget',
      params: { targetId: 'OTHER', flatten: true },
    });
    await relay.handlePlaywright({
      id: 7,
      sessionId: browser,
      method: 'Target.attachToTarget',
      params: { targetId: 'T1' },
    });
    await relay.handlePlaywright({ id: 8, sessionId: browser, method: 'Target.createTarget' });
    await relay.handlePlaywright({ id: 9, sessionId: browser, method: 'Runtime.evaluate' });
    expect(calls).toEqual([]);
    expect(sent.map(errorOf)).toEqual([
      `${NOT_AVAILABLE}: Target.attachToTarget (only the scanned tab)`,
      `${NOT_AVAILABLE}: Target.attachToTarget (only the scanned tab)`,
      `${NOT_AVAILABLE}: Target.createTarget`,
      `${NOT_AVAILABLE}: Runtime.evaluate`,
    ]);
  });

  it('detaches a client session without forwarding; the session is then closed', async () => {
    const { relay, sent, calls, browser, client } = await attachedClient();
    await relay.handlePlaywright({
      id: 10,
      sessionId: browser,
      method: 'Target.detachFromTarget',
      params: { sessionId: client },
    });
    await relay.handlePlaywright({ id: 11, sessionId: client, method: 'Runtime.evaluate' });
    await relay.handlePlaywright({
      id: 12,
      sessionId: browser,
      method: 'Target.detachFromTarget',
      params: { sessionId: TAB_SESSION },
    });
    expect(calls).toEqual([]);
    expect(sent[0]).toEqual({ id: 10, sessionId: browser, result: {} });
    expect(errorOf(sent[1])).toBe(`${NOT_AVAILABLE}: session ${client} is closed`);
    expect(errorOf(sent[2])).toBe(`${NOT_AVAILABLE}: Target.detachFromTarget`);
  });

  it('tells the client session when the tab is detached', async () => {
    const { relay, sent, browser, client } = await attachedClient();
    relay.handleDetached();
    expect(sent).toContainEqual({
      method: 'Target.detachedFromTarget',
      sessionId: browser,
      params: { sessionId: client, targetId: 'T1' },
    });
  });

  it('opens no client session when the tab cannot be attached', async () => {
    const { relay, sent, calls } = setup({ attach: () => Promise.reject(new Error('no tab')) });
    await relay.handlePlaywright({ id: 1, method: 'Target.attachToBrowserTarget' });
    const browser = (sent.at(-1) as { result: { sessionId: string } }).result.sessionId;
    await relay.handlePlaywright({
      id: 2,
      sessionId: browser,
      method: 'Target.attachToTarget',
      params: { targetId: 'T1', flatten: true },
    });
    expect(calls).toEqual([]);
    expect(errorOf(sent.at(-1))).toBe('no tab');
  });
});
