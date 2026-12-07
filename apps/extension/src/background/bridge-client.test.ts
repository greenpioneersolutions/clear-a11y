import type { ClientMessage } from '@clear-a11y/bridge/protocol';
import { SCAN_RESULT_SCHEMA_VERSION, summarize, type ScanResult } from '@clear-a11y/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PanelEvent, TabInfo } from '../shared/messages.js';
import { loadSettings, type StorageLike } from '../shared/settings.js';
import {
  BridgeClient,
  SCAN_TIMEOUT_MESSAGE,
  SCAN_TIMEOUT_MS,
  VERSION_MISMATCH_MESSAGE,
  unpairedReadyMessage,
  unreachableMessage,
  type RelayLike,
  type SocketLike,
} from './bridge-client.js';
import type { RelayRequest } from './debugger-relay.js';

function memoryStorage(initial: Record<string, unknown> = {}): StorageLike {
  const data = new Map<string, unknown>(Object.entries(initial));
  return {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(list.filter((k) => data.has(k)).map((k) => [k, data.get(k)]));
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) data.set(k, v);
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) data.delete(k);
    },
  };
}

class FakeSocket implements SocketLike {
  sent: ClientMessage[] = [];
  closed = false;
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as ClientMessage);
  }

  close(): void {
    this.closed = true;
  }

  /** A message from the bridge: an object is JSON-encoded, a string is sent as is. */
  receive(message: unknown): void {
    this.onmessage?.({ data: typeof message === 'string' ? message : JSON.stringify(message) });
  }
}

class FakeRelay implements RelayLike {
  allowed: Array<number | undefined> = [];
  handled: RelayRequest[] = [];
  detachAllCalls = 0;

  allowTab(tabId: number | undefined): void {
    this.allowed.push(tabId);
  }

  async handle(message: RelayRequest): Promise<void> {
    this.handled.push(message);
  }

  async detachAll(): Promise<void> {
    this.detachAllCalls++;
  }
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const TAB: TabInfo = { id: 42, url: 'https://shop.test/cart', title: 'Cart' };

const READY = {
  type: 'ready',
  protocol: 1,
  bridgeVersion: '0.1.0',
  engines: ['static', 'keyboard'],
  aiProvider: 'none',
};

function scanResult(): ScanResult {
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: '0.1.0' },
    startedAt: '2026-12-06T10:00:00.000Z',
    finishedAt: '2026-12-06T10:00:05.000Z',
    targets: [TAB.url],
    pages: [{ url: TAB.url, viewport: 'desktop', states: ['default'] }],
    findings: [],
    errors: [],
    summary: summarize([]),
  };
}

function setup(stored: Record<string, unknown> = {}) {
  const storage = memoryStorage(stored);
  const sockets: FakeSocket[] = [];
  const urls: string[] = [];
  const events: PanelEvent[] = [];
  const relay = new FakeRelay();
  const client = new BridgeClient({
    openSocket: (url) => {
      urls.push(url);
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    storage,
    relay,
    extensionVersion: '0.1.0',
    onEvent: (e) => events.push(e),
    newId: () => 'scan-1',
  });
  const socket = (): FakeSocket => {
    const last = sockets.at(-1);
    if (!last) throw new Error('no socket opened');
    return last;
  };
  return { storage, sockets, urls, events, relay, client, socket };
}

async function opened(stored: Record<string, unknown> = {}) {
  const t = setup(stored);
  t.client.connect(7341);
  t.socket().onopen?.();
  await flush();
  // connect() starts with a teardown that revokes debugger access; forget those calls so each test
  // sees only what the code under test does.
  t.relay.allowed = [];
  t.relay.detachAllCalls = 0;
  return t;
}

async function ready() {
  const t = await opened({ token: 'tok' });
  t.socket().receive(READY);
  t.events.length = 0;
  return t;
}

function connections(events: PanelEvent[]) {
  return events.filter((e) => e.type === 'connection');
}

describe('BridgeClient', () => {
  it('opens ws://127.0.0.1:<port>/extension and says hello with the stored token', async () => {
    const { urls, socket, client, events } = await opened({ token: 'tok' });
    expect(urls).toEqual(['ws://127.0.0.1:7341/extension']);
    expect(socket().sent).toEqual([
      { type: 'hello', protocol: 1, extensionVersion: '0.1.0', token: 'tok' },
    ]);
    expect(client.state).toBe('connecting');
    expect(connections(events)[0]).toMatchObject({ connection: 'connecting', port: 7341 });
  });

  it('says hello without a token when none is stored', async () => {
    const { socket } = await opened();
    expect(socket().sent).toEqual([{ type: 'hello', protocol: 1, extensionVersion: '0.1.0' }]);
  });

  it('ready moves to the ready state in Local mode', async () => {
    const { socket, client, events } = await opened({ token: 'tok' });
    socket().receive(READY);
    expect(client.state).toBe('ready');
    expect(events.at(-1)).toEqual({
      type: 'connection',
      connection: 'ready',
      mode: 'local',
      port: 7341,
      bridgeVersion: '0.1.0',
      aiProvider: 'none',
    });
  });

  it('pair-required after a hello with a token clears the stored token', async () => {
    const { socket, client, storage } = await opened({ token: 'stale' });
    socket().receive({ type: 'pair-required' });
    await flush();
    expect(client.state).toBe('pair-required');
    expect((await loadSettings(storage)).token).toBeUndefined();
  });

  it('pair sends the code, and paired saves the token and says hello again', async () => {
    const { socket, client, storage, events } = await opened();
    socket().receive({ type: 'pair-required' });
    client.pair(' ABCD2345 ');
    expect(socket().sent.at(-1)).toEqual({ type: 'pair', code: 'ABCD2345' });
    socket().receive({ type: 'paired', token: 'new-token' });
    await flush();
    expect((await loadSettings(storage)).token).toBe('new-token');
    expect(events).toContainEqual({ type: 'pair-result', ok: true });
    expect(socket().sent.at(-1)).toEqual({
      type: 'hello',
      protocol: 1,
      extensionVersion: '0.1.0',
      token: 'new-token',
    });
  });

  it('pair-failed becomes a failed pair-result with the bridge message', async () => {
    const { socket, events } = await opened();
    socket().receive({
      type: 'pair-failed',
      reason: 'wrong-code',
      message: 'That code is not right.',
    });
    expect(events.at(-1)).toEqual({
      type: 'pair-result',
      ok: false,
      message: 'That code is not right.',
    });
  });

  it('protocol-mismatch becomes an error with the message, kept after the close', async () => {
    const { socket, client, events } = await opened();
    socket().receive({ type: 'protocol-mismatch', expected: 2, message: 'Update the extension.' });
    expect(client.state).toBe('error');
    socket().onclose?.();
    expect(client.state).toBe('error');
    expect(events.at(-1)).toMatchObject({ connection: 'error', message: 'Update the extension.' });
  });

  it('answers ping with pong', async () => {
    const { socket } = await ready();
    socket().receive({ type: 'ping' });
    expect(socket().sent.at(-1)).toEqual({ type: 'pong' });
  });

  it('ignores invalid JSON and messages that do not match the protocol', async () => {
    const { socket, client, events } = await opened();
    const before = events.length;
    socket().receive('{not json');
    socket().receive({ type: 'ready' });
    socket().receive({ type: 'launch-missiles' });
    expect(client.state).toBe('connecting');
    expect(events).toHaveLength(before);
  });

  it('a close moves to off (Solo), clears the allowed tab and detaches all', async () => {
    const { socket, client, relay, events } = await ready();
    socket().onclose?.();
    expect(client.state).toBe('off');
    expect(events.at(-1)).toMatchObject({ type: 'connection', connection: 'off', mode: 'solo' });
    expect(relay.allowed).toEqual([undefined]);
    expect(relay.detachAllCalls).toBe(1);
  });

  it('a close before the socket opened says the engine could not be reached', () => {
    const { client, socket, events } = setup();
    client.connect(7341);
    socket().onclose?.();
    expect(client.state).toBe('error');
    expect(events.at(-1)).toMatchObject({ connection: 'error', message: unreachableMessage(7341) });
  });

  it('a scan sends a scan message with an id and allows only that tab until scan-result', async () => {
    const t = await ready();
    t.client.scan(TAB, 'https://shop.test');
    expect(t.socket().sent.at(-1)).toEqual({
      type: 'scan',
      id: 'scan-1',
      tabId: 42,
      url: TAB.url,
      title: 'Cart',
      interactive: true,
      interactiveOrigin: 'https://shop.test',
    });
    expect(t.relay.allowed).toEqual([42]);

    t.socket().receive({ type: 'scan-progress', id: 'scan-1', message: 'Opening menus' });
    t.socket().receive({ type: 'scan-progress', id: 'other', message: 'Not ours' });
    const result = scanResult();
    t.socket().receive({
      type: 'scan-result',
      id: 'scan-1',
      result,
      html: '<html></html>',
      savedTo: '/tmp/r',
    });

    // Every scan event names the tab it is for, so only that tab's panel applies it.
    expect(t.events).toEqual([
      { type: 'scan-progress', message: 'Opening menus', tabId: 42 },
      { type: 'scan-result', result, html: '<html></html>', savedTo: '/tmp/r', tabId: 42 },
    ]);
    expect(t.relay.allowed).toEqual([42, undefined]);
  });

  it('a read-only scan sends no interactive origin', async () => {
    const t = await ready();
    t.client.scan(TAB);
    expect(t.socket().sent.at(-1)).toEqual({
      type: 'scan',
      id: 'scan-1',
      tabId: 42,
      url: TAB.url,
      title: 'Cart',
      interactive: false,
    });
  });

  it('scan-error clears the allowed tab', async () => {
    const t = await ready();
    t.client.scan(TAB);
    t.socket().receive({ type: 'scan-error', id: 'scan-1', message: 'The tab closed.' });
    expect(t.events.at(-1)).toEqual({ type: 'scan-error', message: 'The tab closed.', tabId: 42 });
    expect(t.relay.allowed).toEqual([42, undefined]);
  });

  it('a close during a scan reports a scan error and clears the allowed tab', async () => {
    const t = await ready();
    t.client.scan(TAB);
    t.socket().onclose?.();
    expect(t.events).toContainEqual({
      type: 'scan-error',
      message: 'The local engine disconnected during the scan.',
      tabId: 42,
    });
    // Allowed for the scan, then revoked (and never re-allowed) by the close.
    expect(t.relay.allowed[0]).toBe(42);
    expect(t.relay.allowed.length).toBeGreaterThan(1);
    expect(t.relay.allowed.slice(1).every((id) => id === undefined)).toBe(true);
    expect(t.relay.detachAllCalls).toBe(1);
  });

  it('refuses a scan before ready and a second scan while one runs', async () => {
    const t = await opened({ token: 'tok' });
    t.client.scan(TAB);
    expect(t.events.at(-1)).toEqual({
      type: 'scan-error',
      message: 'Connect to the local engine first.',
      tabId: 42,
    });
    expect(t.relay.allowed).toEqual([]);

    t.socket().receive(READY);
    t.client.scan(TAB);
    t.client.scan({ ...TAB, id: 43 });
    // Tagged with the tab that asked, so the panel whose scan is running is not disturbed.
    expect(t.events.at(-1)).toEqual({
      type: 'scan-error',
      message: 'A scan is already running. Wait for it to finish.',
      tabId: 43,
    });
    expect(t.relay.allowed).toEqual([42]);
  });

  it('refuses ready when the hello carried no token and nothing was paired on this socket', async () => {
    const t = await opened();
    const first = t.socket();
    first.receive(READY);
    expect(t.client.state).toBe('error');
    expect(t.events.at(-1)).toMatchObject({
      type: 'connection',
      connection: 'error',
      mode: 'solo',
      message: unpairedReadyMessage(7341),
    });
    expect(first.closed).toBe(true);
    // Nothing can be scanned through it, and its late close changes nothing.
    t.client.scan(TAB);
    expect(t.relay.allowed.filter((id) => id !== undefined)).toEqual([]);
    expect(first.sent.filter((m) => m.type === 'scan')).toEqual([]);
    const before = connections(t.events).length;
    first.onclose?.();
    expect(t.client.state).toBe('error');
    expect(connections(t.events)).toHaveLength(before);
  });

  it('accepts ready after pairing on the same socket', async () => {
    const t = await opened();
    t.socket().receive({ type: 'pair-required' });
    t.client.pair('ABCD2345');
    t.socket().receive({ type: 'paired', token: 'new-token' });
    await flush();
    t.socket().receive(READY);
    expect(t.client.state).toBe('ready');
  });

  it('ignores a paired message nobody asked for, so it cannot unlock ready', async () => {
    const t = await opened();
    t.socket().receive({ type: 'pair-required' });
    t.socket().receive({ type: 'paired', token: 'planted' });
    await flush();
    expect((await loadSettings(t.storage)).token).toBeUndefined();
    expect(t.events).not.toContainEqual({ type: 'pair-result', ok: true });
    t.socket().receive(READY);
    expect(t.client.state).toBe('error');
  });

  it('ignores a second paired message after the first answered our pair request', async () => {
    const t = await opened();
    t.socket().receive({ type: 'pair-required' });
    t.client.pair('ABCD2345');
    t.socket().receive({ type: 'paired', token: 'new-token' });
    await flush();
    t.socket().receive({ type: 'paired', token: 'planted' });
    await flush();
    expect((await loadSettings(t.storage)).token).toBe('new-token');
  });

  it('refuses ready after pair-required unless pairing succeeded', async () => {
    const t = await opened({ token: 'stale' });
    t.socket().receive({ type: 'pair-required' });
    await flush();
    t.socket().receive(READY);
    expect(t.client.state).toBe('error');
  });

  it('ends the scan with a version message when its result does not match the protocol', async () => {
    const t = await ready();
    t.client.scan(TAB);
    // Malformed messages for other scans, or progress, are still ignored.
    t.socket().receive({ type: 'scan-result', id: 'other', result: { schemaVersion: 99 } });
    t.socket().receive({ type: 'scan-progress', id: 'scan-1', message: 7 });
    expect(t.events).toEqual([]);

    t.socket().receive({
      type: 'scan-result',
      id: 'scan-1',
      result: { schemaVersion: 99 },
      html: '',
    });
    expect(t.events).toEqual([
      { type: 'scan-error', message: VERSION_MISMATCH_MESSAGE, tabId: 42 },
    ]);
    expect(t.relay.allowed).toEqual([42, undefined]);
  });

  it('treats a malformed scan-error for the running scan the same way', async () => {
    const t = await ready();
    t.client.scan(TAB);
    t.socket().receive({ type: 'scan-error', id: 'scan-1', reason: 'new-field-only' });
    expect(t.events.at(-1)).toEqual({
      type: 'scan-error',
      message: VERSION_MISMATCH_MESSAGE,
      tabId: 42,
    });
  });

  describe('scan timeout', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('waits 11 minutes, one longer than the bridge', () => {
      expect(SCAN_TIMEOUT_MS).toBe(11 * 60 * 1000);
    });

    it('ends a scan that never reports back and revokes the debugger', async () => {
      const t = await ready();
      vi.useFakeTimers();
      t.client.scan(TAB);
      vi.advanceTimersByTime(SCAN_TIMEOUT_MS - 1);
      expect(t.events).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(t.events).toEqual([{ type: 'scan-error', message: SCAN_TIMEOUT_MESSAGE, tabId: 42 }]);
      expect(t.relay.allowed).toEqual([42, undefined]);
      // A late result for the abandoned scan is ignored, and a new scan can start.
      t.socket().receive({ type: 'scan-error', id: 'scan-1', message: 'Too long' });
      expect(t.events).toHaveLength(1);
      t.client.scan(TAB);
      expect(t.socket().sent.filter((m) => m.type === 'scan')).toHaveLength(2);
    });

    it('is cleared when the result arrives', async () => {
      const t = await ready();
      vi.useFakeTimers();
      t.client.scan(TAB);
      t.socket().receive({ type: 'scan-result', id: 'scan-1', result: scanResult(), html: '' });
      vi.advanceTimersByTime(SCAN_TIMEOUT_MS * 2);
      expect(t.events.map((e) => e.type)).toEqual(['scan-result']);
    });
  });

  it('passes cdp-* messages to the relay', async () => {
    const t = await ready();
    t.socket().receive({ type: 'cdp-attach', reqId: 1, tabId: 42 });
    t.socket().receive({ type: 'cdp-command', reqId: 2, tabId: 42, method: 'Page.enable' });
    expect(t.relay.handled).toEqual([
      { type: 'cdp-attach', reqId: 1, tabId: 42 },
      { type: 'cdp-command', reqId: 2, tabId: 42, method: 'Page.enable' },
    ]);
  });

  it('disconnect closes the socket, goes off and revokes debugger access', async () => {
    const t = await ready();
    t.client.disconnect();
    expect(t.socket().closed).toBe(true);
    expect(t.client.state).toBe('off');
    expect(t.relay.allowed).toEqual([undefined]);
    expect(t.relay.detachAllCalls).toBe(1);
    // The old socket's late close event changes nothing.
    t.socket().onclose?.();
    expect(connections(t.events)).toHaveLength(1);
  });
});
