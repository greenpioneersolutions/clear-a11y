import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { silentLogger, type Logger } from '@clear-a11y/browser';
import type { RunEvent } from '@clear-a11y/core';
import { readIndex } from '@clear-a11y/reporter';
import type { LivePageScanResult } from '@clear-a11y/runner';
import { engineKeys } from '@clear-a11y/runner';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { Browser } from 'playwright';
import { WebSocket } from 'ws';
import { keyId, proof, randomNonce, verifyProof } from './auth.js';
import { PINNED_EXTENSION_ID, PROTOCOL_VERSION } from './constants.js';
import { CODE_TTL_MS, Pairing } from './pairing.js';
import type { BrowserInfo, ServerMessage } from './protocol.js';
import { TAB_SESSION } from './relay-core.js';
import { liveToScanResult, runTabScan, type TabScanDeps, type TabScanRequest } from './scan-tab.js';
import {
  CLOSE_CODES,
  HELLO_TIMEOUT_MS,
  isLoopbackAddress,
  parseCdpRequest,
  PING_INTERVAL_MS,
  startBridge,
  UNPAIRED_TIMEOUT_MS,
  type Bridge,
  type BridgeOptions,
} from './server.js';

const EXTENSION_ORIGIN = `chrome-extension://${PINNED_EXTENSION_ID}`;
const CODE = 'ABCDEFGH';

const live: LivePageScanResult = {
  url: 'https://example.com/',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 800 },
  findings: [],
  pages: [{ url: 'https://example.com/', viewport: 'desktop', states: ['default'], title: 'Ex' }],
  errors: [],
  passes: [],
  resolved: [],
};
const scanResult = liveToScanResult(live, '2026-01-01T00:00:00.000Z');

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Buffers every JSON message a socket receives so a test can await them in order. */
class Inbox<T> {
  private readonly items: T[] = [];
  private readonly waiters: Array<(item: T) => void> = [];

  constructor(ws: WebSocket) {
    ws.on('message', (data) => {
      const item = JSON.parse(String(data)) as T;
      const waiter = this.waiters.shift();
      if (waiter) waiter(item);
      else this.items.push(item);
    });
  }

  next(): Promise<T> {
    const item = this.items.shift();
    if (item !== undefined) return Promise.resolve(item);
    return new Promise<T>((resolve) => this.waiters.push(resolve));
  }
}

interface Client {
  ws: WebSocket;
  inbox: Inbox<ServerMessage>;
  send(message: object): void;
  closed: Promise<{ code: number; reason: string }>;
}

const bridges: Bridge[] = [];
/** The bridges' project folder, so a saved scan's index entry never lands in the repo. */
const projectDir = mkdtempSync(join(tmpdir(), 'clear-a11y-bridge-project-'));
afterAll(() => rmSync(projectDir, { recursive: true, force: true }));
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  for (const bridge of bridges.splice(0)) await bridge.close();
  vi.useRealTimers();
});

async function start(options: BridgeOptions = {}): Promise<Bridge> {
  const bridge = await startBridge({
    port: 0,
    pairing: new Pairing({ code: CODE }),
    env: {},
    // Unit tests leave the real temp dir alone.
    sweepStaleState: () => Promise.resolve(0),
    cwd: projectDir,
    ...options,
  });
  bridges.push(bridge);
  return bridge;
}

function track(ws: WebSocket): WebSocket {
  sockets.push(ws);
  // Refused upgrades emit 'error'; tests that care listen with once().
  ws.on('error', () => undefined);
  return ws;
}

async function connect(bridge: Bridge, origin: string = EXTENSION_ORIGIN): Promise<Client> {
  const ws = track(new WebSocket(`ws://127.0.0.1:${bridge.port}/extension`, { origin }));
  const inbox = new Inbox<ServerMessage>(ws);
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    ws.once('close', (code: number, reason: Buffer) =>
      resolve({ code, reason: reason.toString() }),
    );
  });
  await once(ws, 'open');
  return { ws, inbox, send: (message) => ws.send(JSON.stringify(message)), closed };
}

function hello(auth?: { keyId: string; nonce: string }, browser?: BrowserInfo): object {
  return {
    type: 'hello',
    protocol: PROTOCOL_VERSION,
    extensionVersion: '0.1.0',
    ...(auth ? { auth } : {}),
    ...(browser ? { browser } : {}),
  };
}

const BROWSER: BrowserInfo = {
  product: 'Chrome/131.0.6778.86',
  userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
};

type ChallengeMessage = Extract<ServerMessage, { type: 'challenge' }>;

/** Says hello offering `token`'s key id; returns the bridge's challenge (or whatever came instead). */
async function helloWithToken(
  client: Client,
  token: string,
  nonce: string = randomNonce(),
  browser?: BrowserInfo,
): Promise<{ nonce: string; reply: ServerMessage }> {
  client.send(hello({ keyId: await keyId(token), nonce }, browser));
  return { nonce, reply: await client.inbox.next() };
}

function asChallenge(message: ServerMessage): ChallengeMessage {
  if (message.type !== 'challenge') throw new Error(`expected challenge, got ${message.type}`);
  return message;
}

/** The extension's side of a reconnect: check the bridge's proof, send ours, return the answer. */
async function authenticate(
  client: Client,
  token: string,
  browser?: BrowserInfo,
): Promise<ServerMessage> {
  const { nonce, reply } = await helloWithToken(client, token, undefined, browser);
  const challenge = asChallenge(reply);
  expect(await verifyProof(token, 'bridge', nonce, challenge.nonce, challenge.proof)).toBe(true);
  client.send({ type: 'auth', proof: await proof(token, 'extension', nonce, challenge.nonce) });
  return client.inbox.next();
}

/** Pairs with the fixed code and proves the token; returns a ready client. */
async function readyClient(
  bridge: Bridge,
  browser?: BrowserInfo,
): Promise<Client & { ready: ServerMessage; token: string }> {
  const client = await connect(bridge);
  client.send(hello());
  expect(await client.inbox.next()).toEqual({ type: 'pair-required' });
  client.send({ type: 'pair', code: CODE });
  const paired = await client.inbox.next();
  if (paired.type !== 'paired') throw new Error(`expected paired, got ${paired.type}`);
  const ready = await authenticate(client, paired.token, browser);
  expect(ready).toMatchObject({ type: 'ready' });
  return { ...client, ready, token: paired.token };
}

/** Resolves with the HTTP status of a refused WebSocket upgrade. */
async function refusedStatus(url: string, origin?: string): Promise<number> {
  const ws = track(new WebSocket(url, origin ? { origin } : {}));
  const [error] = (await once(ws, 'error').catch((e: unknown) => [e])) as [Error];
  const match = /Unexpected server response: (\d+)/.exec(error.message);
  if (!match) throw new Error(`upgrade was not refused: ${error.message}`);
  return Number(match[1]);
}

function scanMessage(id = 's1'): object {
  return { type: 'scan', id, tabId: 7, url: 'https://example.com/', interactive: false };
}

describe('startBridge: HTTP and origins', () => {
  it('refuses a non-loopback host unless CLEAR_A11Y_CONTAINER=1', async () => {
    await expect(startBridge({ host: '0.0.0.0', port: 0, env: {} })).rejects.toThrow(
      /non-loopback/,
    );
  });

  it('answers a plain HTTP request with an empty 404', async () => {
    const bridge = await start();
    for (const path of ['/', '/extension', '/cdp/anything']) {
      const response = await fetch(`http://127.0.0.1:${bridge.port}${path}`);
      expect(response.status).toBe(404);
      expect(await response.text()).toBe('');
      expect(response.headers.get('access-control-allow-origin')).toBeNull();
    }
  });

  it('sweeps leftover session copies before it listens, and logs how many', async () => {
    const sweep = vi.fn(() => Promise.resolve(2));
    const info = vi.fn();
    const log: Logger = { debug: vi.fn(), info, warn: vi.fn(), error: vi.fn() };
    await start({ sweepStaleState: sweep, log });
    expect(sweep).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith(expect.stringMatching(/session copies/), { count: 2 });
  });

  it('issues a new pairing code when the current one expires, without waiting for a pairing try', async () => {
    let shift = 0;
    const pairing = new Pairing({ code: CODE, now: () => Date.now() + shift });
    // The code has 30ms left.
    shift = CODE_TTL_MS - 30;
    const info = vi.fn();
    const log: Logger = { debug: vi.fn(), info, warn: vi.fn(), error: vi.fn() };
    const shown = new Promise<string>((resolve) => pairing.onNewCode(resolve));
    await start({ pairing, log });
    const code = await shown;
    expect(code).not.toBe('ABCD-EFGH');
    expect(code).toBe(pairing.displayCode);
    expect(info).toHaveBeenCalledWith('The pairing code expired; a new code was issued');
  });

  it('starts even if the sweep fails', async () => {
    const bridge = await start({ sweepStaleState: () => Promise.reject(new Error('EACCES')) });
    expect(bridge.port).toBeGreaterThan(0);
  });

  it('reports its url and port', async () => {
    const bridge = await start();
    expect(bridge.port).toBeGreaterThan(0);
    expect(bridge.url).toBe(`ws://127.0.0.1:${bridge.port}`);
  });

  it('refuses /extension from a web page origin or another extension', async () => {
    const bridge = await start();
    const url = `ws://127.0.0.1:${bridge.port}/extension`;
    expect(await refusedStatus(url, 'https://evil.example')).toBe(403);
    expect(await refusedStatus(url, 'chrome-extension://someotherextensionid')).toBe(403);
    expect(await refusedStatus(url)).toBe(403);
  });

  it('accepts an extra extension ID passed in options', async () => {
    const bridge = await start({ extensionIds: ['storebuildidabcdefghijklmnopqrst'] });
    const client = await connect(bridge, 'chrome-extension://storebuildidabcdefghijklmnopqrst');
    client.send(hello());
    expect(await client.inbox.next()).toEqual({ type: 'pair-required' });
  });

  it('gives an unknown path or an unknown /cdp/<x> path a 404', async () => {
    const bridge = await start();
    expect(await refusedStatus(`ws://127.0.0.1:${bridge.port}/nope`)).toBe(404);
    expect(await refusedStatus(`ws://127.0.0.1:${bridge.port}/cdp/not-a-real-secret`)).toBe(404);
  });
});

describe('startBridge: hello and pairing', () => {
  it('answers hello without a token with pair-required', async () => {
    const bridge = await start();
    const client = await connect(bridge);
    client.send(hello());
    expect(await client.inbox.next()).toEqual({ type: 'pair-required' });
  });

  it('answers hello with an unknown key id with pair-required', async () => {
    const bridge = await start();
    const client = await connect(bridge);
    const { reply } = await helloWithToken(client, 'not-a-token');
    expect(reply).toEqual({ type: 'pair-required' });
  });

  it('answers a wrong code with pair-failed in plain language', async () => {
    const bridge = await start();
    const client = await connect(bridge);
    client.send(hello());
    await client.inbox.next();
    client.send({ type: 'pair', code: 'ZZZZ-ZZZZ' });
    expect(await client.inbox.next()).toEqual({
      type: 'pair-failed',
      reason: 'wrong-code',
      message: 'That code is not right. Check the code in your terminal.',
    });
  });

  it('pairs with the right code, then hello with the token gets ready', async () => {
    const bridge = await start({ config: { ai: { provider: 'ollama' } } });
    const client = await connect(bridge);
    client.send(hello());
    await client.inbox.next();
    client.send({ type: 'pair', code: 'abcd-efgh' });
    const paired = await client.inbox.next();
    if (paired.type !== 'paired') throw new Error(`expected paired, got ${paired.type}`);
    expect(paired.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await authenticate(client, paired.token)).toEqual({
      type: 'ready',
      protocol: PROTOCOL_VERSION,
      bridgeVersion: expect.any(String),
      engines: engineKeys(),
      aiProvider: 'ollama',
    });
  });

  it('reports aiProvider none by default, and a later hello without a token is not ready', async () => {
    const bridge = await start();
    const client = await readyClient(bridge);
    expect(client.ready).toMatchObject({ type: 'ready', aiProvider: 'none' });
    client.send(hello());
    // A later hello without a token drops the connection back to pair-required.
    expect(await client.inbox.next()).toEqual({ type: 'pair-required' });
  });

  it('reconnects with challenge-response: the bridge proves the token first, the extension never sends it', async () => {
    const bridge = await start();
    const first = await readyClient(bridge);
    first.ws.close();
    await first.closed;
    const again = await connect(bridge);
    const { nonce, reply } = await helloWithToken(again, first.token);
    const challenge = asChallenge(reply);
    expect(challenge.nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge.nonce).not.toBe(nonce);
    expect(await verifyProof(first.token, 'bridge', nonce, challenge.nonce, challenge.proof)).toBe(
      true,
    );
    again.send({
      type: 'auth',
      proof: await proof(first.token, 'extension', nonce, challenge.nonce),
    });
    expect(await again.inbox.next()).toMatchObject({ type: 'ready' });
  });

  it('answers a wrong extension proof with pair-required and never says ready', async () => {
    const warn = vi.fn();
    const log: Logger = { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() };
    const bridge = await start({ log });
    const { token, ws, closed } = await readyClient(bridge);
    ws.close();
    await closed;
    const client = await connect(bridge);
    const { nonce, reply } = await helloWithToken(client, token);
    const challenge = asChallenge(reply);
    client.send({
      type: 'auth',
      proof: await proof('a-guess', 'extension', nonce, challenge.nonce),
    });
    expect(await client.inbox.next()).toEqual({ type: 'pair-required' });
    expect(warn).toHaveBeenCalledWith(
      'The extension could not prove it was paired; asking it to pair again',
    );
    client.send(scanMessage());
    expect((await client.closed).code).toBe(CLOSE_CODES.notReady);
  });

  it('refuses a proof replayed from an earlier connection: each challenge has a fresh nonce', async () => {
    const bridge = await start();
    const { token, ws, closed } = await readyClient(bridge);
    ws.close();
    await closed;
    const nonce = randomNonce();
    const one = await connect(bridge);
    const first = asChallenge((await helloWithToken(one, token, nonce)).reply);
    const captured = await proof(token, 'extension', nonce, first.nonce);
    one.ws.close();
    await one.closed;
    const two = await connect(bridge);
    const second = asChallenge((await helloWithToken(two, token, nonce)).reply);
    expect(second.nonce).not.toBe(first.nonce);
    two.send({ type: 'auth', proof: captured });
    expect(await two.inbox.next()).toEqual({ type: 'pair-required' });
  });

  it('refuses the bridge proof echoed back as the extension proof', async () => {
    const bridge = await start();
    const { token, ws, closed } = await readyClient(bridge);
    ws.close();
    await closed;
    const client = await connect(bridge);
    const challenge = asChallenge((await helloWithToken(client, token)).reply);
    client.send({ type: 'auth', proof: challenge.proof });
    expect(await client.inbox.next()).toEqual({ type: 'pair-required' });
  });

  it('counts an auth message with no challenge outstanding as a bad message', async () => {
    const bridge = await start();
    const client = await connect(bridge);
    client.send(hello());
    await client.inbox.next();
    for (let i = 0; i < 20; i += 1) client.send({ type: 'auth', proof: randomNonce() });
    expect((await client.closed).code).toBe(CLOSE_CODES.badMessages);
  });

  it('logs the lockout after too many wrong codes', async () => {
    const warn = vi.fn();
    const log: Logger = { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() };
    const bridge = await start({ log });
    const client = await connect(bridge);
    client.send(hello());
    await client.inbox.next();
    const reasons: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      client.send({ type: 'pair', code: 'ZZZZZZZZ' });
      const reply = await client.inbox.next();
      if (reply.type === 'pair-failed') reasons.push(reply.reason);
    }
    expect(reasons).toEqual(['wrong-code', 'wrong-code', 'wrong-code', 'wrong-code', 'locked']);
    expect(warn).toHaveBeenCalledWith('Too many wrong pairing codes; a new code was issued');
    // The lockout also ends the connection (defense in depth against guessing).
    expect((await client.closed).code).toBe(CLOSE_CODES.badMessages);
    // The fixed code was replaced, so it no longer works; the reconnect is accepted at once.
    const again = await connect(bridge);
    again.send(hello());
    await again.inbox.next();
    again.send({ type: 'pair', code: CODE });
    expect(await again.inbox.next()).toMatchObject({ type: 'pair-failed', reason: 'wrong-code' });
  });

  it('counts each wrong code toward the bad-message limit', async () => {
    const stubbed = {
      tryPair: () => ({ ok: false, reason: 'wrong-code' }),
      isValidToken: () => false,
      msUntilExpiry: () => CODE_TTL_MS,
      refreshIfExpired: () => false,
    } as unknown as Pairing;
    const bridge = await start({ pairing: stubbed });
    const client = await connect(bridge);
    client.send(hello());
    await client.inbox.next();
    for (let i = 0; i < 19; i += 1) client.send({ type: 'pair', code: 'ZZZZZZZZ' });
    for (let i = 0; i < 19; i += 1) await client.inbox.next();
    client.send({ type: 'pair', code: 'ZZZZZZZZ' });
    expect(await client.closed).toEqual({
      code: CLOSE_CODES.badMessages,
      reason: 'Too many messages the local engine did not understand. Connect again.',
    });
  });

  it('answers the wrong protocol with protocol-mismatch and closes', async () => {
    const bridge = await start();
    const client = await connect(bridge);
    client.send({ type: 'hello', protocol: PROTOCOL_VERSION + 1, extensionVersion: '9.9.9' });
    expect(await client.inbox.next()).toMatchObject({
      type: 'protocol-mismatch',
      expected: PROTOCOL_VERSION,
    });
    const closed = await client.closed;
    expect(closed.code).toBe(CLOSE_CODES.protocolMismatch);
    expect(closed.reason).toBe(
      'The extension and the CLI use different versions. Update the extension or the CLI so both match.',
    );
  });

  it('closes a second extension connection with 4001', async () => {
    const bridge = await start();
    await connect(bridge);
    const second = await connect(bridge);
    expect(await second.closed).toEqual({ code: 4001, reason: 'Another browser is connected' });
  });

  it('accepts a new connection on the first try once the first one sent its close frame', async () => {
    const bridge = await start();
    const first = await connect(bridge);
    first.ws.close();
    // The client's close event fires after the server received the close frame, so the server's
    // socket is no longer OPEN even if its own close event is still pending.
    await first.closed;
    const next = await connect(bridge);
    next.send(hello());
    expect(await next.inbox.next()).toEqual({ type: 'pair-required' });
  });

  it('tells the extension why when the bridge stops', async () => {
    const bridge = await start();
    const client = await connect(bridge);
    await bridge.close();
    expect(await client.closed).toEqual({
      code: CLOSE_CODES.shuttingDown,
      reason: 'The local engine stopped.',
    });
  });

  it('does not log the origin of a refused /extension connection above debug level', async () => {
    const warn = vi.fn();
    const debug = vi.fn();
    const log: Logger = { debug, info: vi.fn(), warn, error: vi.fn() };
    const bridge = await start({ log });
    await refusedStatus(`ws://127.0.0.1:${bridge.port}/extension`, 'https://evil.example');
    expect(warn).not.toHaveBeenCalled();
    expect(JSON.stringify(debug.mock.calls)).not.toContain('evil.example');
  });

  it('closes with 4003 when scan comes before ready', async () => {
    const bridge = await start();
    const client = await connect(bridge);
    client.send(hello());
    await client.inbox.next();
    client.send(scanMessage());
    expect(await client.closed).toEqual({
      code: 4003,
      reason: 'Pair the extension with the code in your terminal first.',
    });
  });

  it('drops invalid messages and closes after 20 of them', async () => {
    const bridge = await start();
    const client = await connect(bridge);
    for (let i = 0; i < 19; i += 1) client.send({ type: 'nope' });
    client.send(hello());
    // Still open after 19 bad messages.
    expect(await client.inbox.next()).toEqual({ type: 'pair-required' });
    client.ws.send('not json');
    expect(await client.closed).toEqual({
      code: CLOSE_CODES.badMessages,
      reason: 'Too many messages the local engine did not understand. Connect again.',
    });
  });

  it('treats pair before hello as an invalid message', async () => {
    const bridge = await start();
    const client = await connect(bridge);
    client.send({ type: 'pair', code: CODE });
    client.send(hello());
    // The pair was dropped: the first answer is to the hello.
    expect(await client.inbox.next()).toEqual({ type: 'pair-required' });
  });
});

describe('startBridge: timers', () => {
  it('closes a connection that sends no hello within 10 seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const bridge = await start();
    // The server registers the connection (and its hello timer) before the client sees 'open'.
    const client = await connect(bridge);
    vi.advanceTimersByTime(HELLO_TIMEOUT_MS);
    expect(await client.closed).toEqual({
      code: CLOSE_CODES.helloTimeout,
      reason: 'The extension did not say hello in time. Connect again.',
    });
  });

  const UNPAIRED = {
    code: CLOSE_CODES.unpairedTimeout,
    reason: 'Pairing took too long. Connect again and enter the code from your terminal.',
  };

  it('closes a connection that never pairs, and frees the slot for the next one', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const bridge = await start();
    const client = await connect(bridge);
    client.send(hello());
    expect(await client.inbox.next()).toEqual({ type: 'pair-required' });
    vi.advanceTimersByTime(UNPAIRED_TIMEOUT_MS);
    expect(await client.closed).toEqual(UNPAIRED);

    const next = await connect(bridge);
    next.send(hello());
    expect(await next.inbox.next()).toEqual({ type: 'pair-required' });
  });

  it('keeps a paired connection open past the pairing deadline', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const bridge = await start();
    const client = await readyClient(bridge);
    let closed = false;
    void client.closed.then(() => {
      closed = true;
    });
    vi.advanceTimersByTime(UNPAIRED_TIMEOUT_MS + 1);
    await new Promise((resolve) => setImmediate(resolve));
    expect(closed).toBe(false);
  });

  it('gives a ready connection that says hello again a new pairing deadline', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const bridge = await start();
    const client = await readyClient(bridge);
    client.send(hello());
    expect(await client.inbox.next()).toEqual({ type: 'pair-required' });
    vi.advanceTimersByTime(UNPAIRED_TIMEOUT_MS);
    expect(await client.closed).toEqual(UNPAIRED);
  });

  it('sends ping every 20 seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const bridge = await start();
    const client = await connect(bridge);
    client.send(hello());
    expect(await client.inbox.next()).toEqual({ type: 'pair-required' });
    vi.advanceTimersByTime(PING_INTERVAL_MS);
    expect(await client.inbox.next()).toEqual({ type: 'ping' });
    vi.advanceTimersByTime(PING_INTERVAL_MS);
    expect(await client.inbox.next()).toEqual({ type: 'ping' });
  });
});

type FakeScan = (request: TabScanRequest, deps: TabScanDeps) => ReturnType<typeof runTabScan>;

describe('startBridge: scans', () => {
  it('runs the scan with a loopback relay endpoint and relays scan-result', async () => {
    const seen: TabScanDeps[] = [];
    const runScan = vi.fn<FakeScan>(async (_request, deps) => {
      seen.push(deps);
      deps.progress('Running checks');
      return { result: scanResult, html: '<!doctype html><title>r</title>', savedTo: '/tmp/r' };
    });
    const bridge = await start({
      runScan,
      outDir: '/tmp/out',
      config: { ai: { provider: 'mock' } },
    });
    const client = await readyClient(bridge);
    client.send({
      ...scanMessage('s1'),
      title: 'Example',
      interactiveOrigin: 'https://example.com',
    });

    expect(await client.inbox.next()).toEqual({
      type: 'scan-progress',
      id: 's1',
      message: 'Running checks',
    });
    expect(await client.inbox.next()).toEqual({
      type: 'scan-result',
      id: 's1',
      result: JSON.parse(JSON.stringify(scanResult)),
      html: '<!doctype html><title>r</title>',
      savedTo: '/tmp/r',
    });
    expect(await client.inbox.next()).toMatchObject({ type: 'cdp-detach', tabId: 7 });

    expect(runScan).toHaveBeenCalledTimes(1);
    expect(runScan.mock.calls[0]?.[0]).toEqual({
      id: 's1',
      url: 'https://example.com/',
      title: 'Example',
      interactive: false,
      interactiveOrigin: 'https://example.com',
    });
    const deps = seen[0];
    if (!deps) throw new Error('runScan was not called');
    expect(deps.endpoint.startsWith(`ws://127.0.0.1:${bridge.port}/cdp/`)).toBe(true);
    expect(deps.endpoint).toMatch(/\/cdp\/[A-Za-z0-9_-]{43}$/);
    expect(deps.outDir).toBe('/tmp/out');
    expect(deps.config).toEqual({ ai: { provider: 'mock' } });

    // The relay path is gone once the scan is done.
    expect(await refusedStatus(deps.endpoint)).toBe(404);
  });

  it('gives scan-error when runScan throws', async () => {
    const runScan = vi.fn<FakeScan>(async () => {
      throw new Error('The tab is not available. Reload it and scan again.');
    });
    const bridge = await start({ runScan });
    const client = await readyClient(bridge);
    client.send(scanMessage('s2'));
    expect(await client.inbox.next()).toEqual({
      type: 'scan-error',
      id: 's2',
      message: 'The tab is not available. Reload it and scan again.',
    });
  });

  it('runs scans one at a time', async () => {
    const order: string[] = [];
    const release = deferred<void>();
    const runScan = vi.fn<FakeScan>(async (request) => {
      order.push(`start ${request.id}`);
      if (request.id === 'a') await release.promise;
      order.push(`end ${request.id}`);
      return { result: scanResult, html: '' };
    });
    const bridge = await start({ runScan });
    const client = await readyClient(bridge);
    client.send(scanMessage('a'));
    client.send(scanMessage('b'));
    await vi.waitFor(() => expect(order).toEqual(['start a']), { interval: 5 });
    release.resolve();
    const ids: string[] = [];
    while (ids.length < 2) {
      const message = await client.inbox.next();
      if (message.type === 'scan-result') ids.push(message.id);
    }
    expect(ids).toEqual(['a', 'b']);
    expect(order).toEqual(['start a', 'end a', 'start b', 'end b']);
  });

  it('keeps the queue going when a scan fails, and stops a scan that never finishes', async () => {
    const endpoint = deferred<string>();
    const playwrightClosed = deferred<void>();
    const runScan = vi.fn<FakeScan>(async (request, deps) => {
      if (request.id === 'slow') {
        const playwright = track(new WebSocket(deps.endpoint));
        playwright.once('close', () => playwrightClosed.resolve());
        await once(playwright, 'open');
        endpoint.resolve(deps.endpoint);
        return new Promise<never>(() => undefined);
      }
      return { result: scanResult, html: '' };
    });
    const bridge = await start({ runScan, scanTimeoutMs: 500 });
    const client = await readyClient(bridge);
    client.send(scanMessage('slow'));
    client.send(scanMessage('after'));
    expect(await client.inbox.next()).toEqual({
      type: 'scan-error',
      id: 'slow',
      message: 'The scan took too long and was stopped.',
    });
    expect(await client.inbox.next()).toMatchObject({ type: 'cdp-detach', tabId: 7 });
    await playwrightClosed.promise;
    expect(await refusedStatus(await endpoint.promise)).toBe(404);
    // The next queued scan still runs.
    expect(await client.inbox.next()).toMatchObject({ type: 'scan-result', id: 'after' });
  });

  it('fails a CDP command the browser does not answer within the command timeout', async () => {
    const outcome = deferred<string>();
    const runScan = vi.fn<FakeScan>(async (_request, deps) => {
      outcome.resolve(
        await deps.tabCommand('Runtime.evaluate').then(
          () => 'resolved',
          (error: unknown) => (error instanceof Error ? error.message : String(error)),
        ),
      );
      return { result: scanResult, html: '' };
    });
    const bridge = await start({ runScan, commandTimeoutMs: 30 });
    const client = await readyClient(bridge);
    client.send(scanMessage());
    expect(await client.inbox.next()).toMatchObject({ type: 'cdp-command' });
    expect(await outcome.promise).toBe('Your browser did not answer');
  });

  it('refuses a relay connection that has an Origin header', async () => {
    const statuses = deferred<number[]>();
    const runScan = vi.fn<FakeScan>(async (_request, deps) => {
      const results = [
        await refusedStatus(deps.endpoint, 'https://evil.example'),
        await refusedStatus(deps.endpoint, EXTENSION_ORIGIN),
      ];
      // Without an Origin header the same path is accepted.
      const playwright = track(new WebSocket(deps.endpoint));
      await once(playwright, 'open');
      // Only one Playwright connection per scan.
      results.push(await refusedStatus(deps.endpoint));
      statuses.resolve(results);
      return { result: scanResult, html: '' };
    });
    const bridge = await start({ runScan });
    const client = await readyClient(bridge);
    client.send(scanMessage());
    expect(await statuses.promise).toEqual([403, 403, 409]);
    expect(await client.inbox.next()).toMatchObject({ type: 'scan-result' });
  });

  it('relays CDP between Playwright and the extension', async () => {
    const playwrightSaw = deferred<unknown[]>();
    const tabCommandResult = deferred<unknown>();
    const runScan = vi.fn<FakeScan>(async (_request, deps) => {
      const playwright = track(new WebSocket(deps.endpoint));
      const inbox = new Inbox<Record<string, unknown>>(playwright);
      await once(playwright, 'open');
      playwright.send(JSON.stringify({ id: 1, method: 'Browser.getVersion' }));
      const version = await inbox.next();
      playwright.send(
        JSON.stringify({
          id: 2,
          method: 'Target.setAutoAttach',
          params: { autoAttach: true, waitForDebuggerOnStart: true, flatten: true },
        }),
      );
      const attached = await inbox.next();
      const autoAttachReply = await inbox.next();
      playwright.send(
        JSON.stringify({
          id: 3,
          method: 'Runtime.evaluate',
          params: { expression: '1 + 1' },
          sessionId: TAB_SESSION,
        }),
      );
      const event = await inbox.next();
      const evaluateReply = await inbox.next();
      playwrightSaw.resolve([version, attached, autoAttachReply, event, evaluateReply]);
      tabCommandResult.resolve(await deps.tabCommand('Network.getCookies', { urls: ['x'] }));
      return { result: scanResult, html: '' };
    });
    const bridge = await start({ runScan });
    const client = await readyClient(bridge, BROWSER);
    client.send(scanMessage());

    const attach = await client.inbox.next();
    if (attach.type !== 'cdp-attach') throw new Error(`expected cdp-attach, got ${attach.type}`);
    expect(attach.tabId).toBe(7);
    client.send({
      type: 'cdp-response',
      reqId: attach.reqId,
      result: {
        targetInfo: {
          targetId: 'T1',
          type: 'page',
          title: 'Example',
          url: 'https://example.com/',
          attached: true,
          browserContextId: 'C1',
        },
      },
    });

    const evaluate = await client.inbox.next();
    if (evaluate.type !== 'cdp-command')
      throw new Error(`expected cdp-command, got ${evaluate.type}`);
    expect(evaluate).toMatchObject({
      tabId: 7,
      method: 'Runtime.evaluate',
      params: { expression: '1 + 1' },
    });
    expect(evaluate.sessionId).toBeUndefined();
    // An event for another tab is ignored; one for the scanned tab reaches Playwright.
    client.send({ type: 'cdp-event', tabId: 99, method: 'Other.event', params: {} });
    client.send({ type: 'cdp-event', tabId: 7, method: 'Page.loadEventFired', params: { t: 1 } });
    client.send({ type: 'cdp-response', reqId: evaluate.reqId, result: { result: { value: 2 } } });

    const cookies = await client.inbox.next();
    if (cookies.type !== 'cdp-command')
      throw new Error(`expected cdp-command, got ${cookies.type}`);
    expect(cookies).toMatchObject({ tabId: 7, method: 'Network.getCookies' });
    client.send({ type: 'cdp-response', reqId: cookies.reqId, result: { cookies: [] } });

    expect(await playwrightSaw.promise).toEqual([
      { id: 1, result: expect.objectContaining(BROWSER) },
      {
        method: 'Target.attachedToTarget',
        params: expect.objectContaining({
          sessionId: TAB_SESSION,
          targetInfo: expect.objectContaining({ targetId: 'T1', browserContextId: 'C1' }),
        }),
      },
      { id: 2, result: {} },
      { method: 'Page.loadEventFired', sessionId: TAB_SESSION, params: { t: 1 } },
      { id: 3, sessionId: TAB_SESSION, result: { result: { value: 2 } } },
    ]);
    expect(await tabCommandResult.promise).toEqual({ cookies: [] });
    expect(await client.inbox.next()).toMatchObject({ type: 'scan-result' });
    expect(await client.inbox.next()).toMatchObject({ type: 'cdp-detach', tabId: 7 });
  });

  it('passes a CDP error from the extension back to Playwright', async () => {
    const reply = deferred<unknown>();
    const runScan = vi.fn<FakeScan>(async (_request, deps) => {
      await expect(deps.tabCommand('Network.getCookies')).rejects.toThrow('No tab with given id');
      reply.resolve('rejected');
      return { result: scanResult, html: '' };
    });
    const bridge = await start({ runScan });
    const client = await readyClient(bridge);
    client.send(scanMessage());
    const command = await client.inbox.next();
    if (command.type !== 'cdp-command')
      throw new Error(`expected cdp-command, got ${command.type}`);
    client.send({ type: 'cdp-response', reqId: command.reqId, error: 'No tab with given id' });
    expect(await reply.promise).toBe('rejected');
  });

  it('detaches the relay and fails pending commands when the extension disconnects mid-scan', async () => {
    const disconnect = deferred<void>();
    const outcome = deferred<{ messages: unknown[]; tabCommand: string }>();
    const runScan = vi.fn<FakeScan>(async (_request, deps) => {
      const playwright = track(new WebSocket(deps.endpoint));
      const inbox = new Inbox<Record<string, unknown>>(playwright);
      const closed = once(playwright, 'close');
      await once(playwright, 'open');
      playwright.send(JSON.stringify({ id: 1, method: 'Target.setAutoAttach', params: {} }));
      const messages = [await inbox.next(), await inbox.next()];
      const pending = deps.tabCommand('Network.getCookies').then(
        () => 'resolved',
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      );
      disconnect.resolve();
      messages.push(await inbox.next());
      await closed;
      outcome.resolve({ messages, tabCommand: await pending });
      throw new Error('Target closed');
    });
    const bridge = await start({ runScan });
    const client = await readyClient(bridge);
    client.send(scanMessage());
    const attach = await client.inbox.next();
    if (attach.type !== 'cdp-attach') throw new Error(`expected cdp-attach, got ${attach.type}`);
    client.send({
      type: 'cdp-response',
      reqId: attach.reqId,
      result: { targetInfo: { targetId: 'T1', type: 'page', url: 'https://example.com/' } },
    });
    await disconnect.promise;
    client.ws.close();

    const { messages, tabCommand } = await outcome.promise;
    expect(messages[0]).toMatchObject({ method: 'Target.attachedToTarget' });
    expect(messages[1]).toEqual({ id: 1, result: {} });
    expect(messages[2]).toEqual({
      method: 'Target.detachedFromTarget',
      params: { sessionId: TAB_SESSION, targetId: 'T1' },
    });
    expect(tabCommand).toBe('Your browser disconnected from the local engine');
  });
});

describe('startBridge: run analytics (ADR 0031)', () => {
  const ENDPOINT = 'https://a11y.internal.test/runs';
  const analyticsConfig = { analytics: { endpoint: ENDPOINT } };
  type FakeFetch = NonNullable<BridgeOptions['fetch']>;

  /** Records each event; answers 201 unless `answer` holds the reply back. */
  function spyFetch(answer?: Promise<void>) {
    const events: RunEvent[] = [];
    const fetch = vi.fn<FakeFetch>(async (_url, init) => {
      events.push(JSON.parse(String(init.body)) as RunEvent);
      await answer;
      return { ok: true, status: 201 };
    });
    return { events, fetch };
  }

  async function nextResult(client: Client): Promise<ServerMessage> {
    for (;;) {
      const message = await client.inbox.next();
      if (message.type === 'scan-result' || message.type === 'scan-error') return message;
    }
  }

  it('sends one extension event after a Local scan, even when its report could not be saved', async () => {
    const spy = spyFetch();
    const page = { url: () => 'https://example.com/' };
    const browser = {
      contexts: () => [{ pages: () => [page] }],
      close: async () => undefined,
    } as unknown as Browser;
    const warnings: string[] = [];
    // The real tab scan, with the browser, the engines and the disk faked: saving fails.
    const runScan: typeof runTabScan = (request, deps) =>
      runTabScan(request, {
        ...deps,
        connect: async () => browser,
        scanLive: async () => live,
        writeReports: async () => {
          throw new Error('EACCES: permission denied');
        },
      });
    const bridge = await start({
      runScan,
      outDir: '/nonexistent/out',
      config: analyticsConfig,
      fetch: spy.fetch,
      log: { ...silentLogger, warn: (message: string) => warnings.push(message) },
    });
    const client = await readyClient(bridge);
    client.send(scanMessage('s1'));

    const reply = await nextResult(client);
    expect(reply).toMatchObject({ type: 'scan-result', id: 's1' });
    expect(reply).not.toHaveProperty('savedTo');
    expect(warnings).toContain(
      'Could not save the scan report; the result is still sent to the extension',
    );
    await vi.waitFor(() => expect(spy.events).toHaveLength(1), { interval: 5 });
    expect(spy.fetch.mock.calls[0]?.[0]).toBe(ENDPOINT);
    expect(spy.events[0]).toMatchObject({
      source: 'extension',
      target: { type: 'url', pages: 1 },
      coverage: { scope: 'partial' },
    });
  });

  it('does not hold the reply or the next scan while the event is being sent', async () => {
    const answer = deferred<void>();
    const spy = spyFetch(answer.promise);
    const runScan = vi.fn<FakeScan>(async () => ({
      result: scanResult,
      html: '',
      interactive: true,
    }));
    const bridge = await start({ runScan, config: analyticsConfig, fetch: spy.fetch });
    const client = await readyClient(bridge);

    client.send(scanMessage('a'));
    expect(await nextResult(client)).toMatchObject({ type: 'scan-result', id: 'a' });
    await vi.waitFor(() => expect(spy.fetch).toHaveBeenCalledTimes(1), { interval: 5 });

    // The first event is still in flight: the next scan runs and answers anyway.
    client.send(scanMessage('b'));
    expect(await nextResult(client)).toMatchObject({ type: 'scan-result', id: 'b' });
    await vi.waitFor(() => expect(spy.fetch).toHaveBeenCalledTimes(2), { interval: 5 });

    answer.resolve();
    // close() lets in-flight events finish.
    await bridge.close();
    expect(spy.events.map((e) => e.source)).toEqual(['extension', 'extension']);
  });

  it('sends nothing without analytics.endpoint, and nothing for a failed scan', async () => {
    const spy = spyFetch();
    const runScan = vi.fn<FakeScan>(async (request) => {
      if (request.id === 'broken') throw new Error('The tab is not available.');
      return { result: scanResult, html: '', interactive: true };
    });
    const quiet = await start({ runScan, fetch: spy.fetch });
    const quietClient = await readyClient(quiet);
    quietClient.send(scanMessage('s1'));
    expect(await nextResult(quietClient)).toMatchObject({ type: 'scan-result' });
    await quiet.close();

    const configured = await start({ runScan, config: analyticsConfig, fetch: spy.fetch });
    const client = await readyClient(configured);
    client.send(scanMessage('broken'));
    expect(await nextResult(client)).toMatchObject({ type: 'scan-error', id: 'broken' });
    await configured.close();

    expect(spy.fetch).not.toHaveBeenCalled();
  });
});

describe('startBridge: scan index (RFC 0002)', () => {
  async function nextResult(client: Client): Promise<ServerMessage> {
    for (;;) {
      const message = await client.inbox.next();
      if (message.type === 'scan-result' || message.type === 'scan-error') return message;
    }
  }

  it("adds a saved scan to the project's index after the reply, and close() waits for it", async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'clear-a11y-bridge-index-'));
    try {
      const savedTo = join(cwd, '.clear-a11y', 'extension', '20260101-000000-s1');
      const runScan = vi.fn<FakeScan>(async () => ({
        result: scanResult,
        html: '',
        savedTo,
        interactive: true,
      }));
      const bridge = await start({ runScan, outDir: join(cwd, '.clear-a11y', 'extension'), cwd });
      const client = await readyClient(bridge);
      client.send(scanMessage('s1'));
      expect(await nextResult(client)).toMatchObject({ type: 'scan-result', savedTo });
      await bridge.close();

      const { entries } = await readIndex(join(cwd, '.clear-a11y', 'index.jsonl'));
      expect(entries).toEqual([
        expect.objectContaining({
          scanId: '20260101-000000-s1',
          source: 'extension',
          target: 'url',
          report: 'extension/20260101-000000-s1/report.json',
        }),
      ]);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('writes no index with index.enabled false', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'clear-a11y-bridge-index-'));
    try {
      const runScan = vi.fn<FakeScan>(async () => ({
        result: scanResult,
        html: '',
        savedTo: join(cwd, 'out', 'r'),
        interactive: true,
      }));
      const bridge = await start({
        runScan,
        outDir: join(cwd, 'out'),
        cwd,
        config: { index: { enabled: false } },
      });
      const client = await readyClient(bridge);
      client.send(scanMessage('s1'));
      expect(await nextResult(client)).toMatchObject({ type: 'scan-result' });
      await bridge.close();
      expect((await readIndex(join(cwd, '.clear-a11y', 'index.jsonl'))).entries).toEqual([]);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});

describe('server helpers', () => {
  it('isLoopbackAddress accepts IPv4, IPv6 and IPv4-mapped loopback only', () => {
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::ffff:10.0.0.5')).toBe(false);
    expect(isLoopbackAddress('192.168.1.2')).toBe(false);
    expect(isLoopbackAddress(undefined)).toBe(false);
  });

  it('parseCdpRequest reads { id, method, params, sessionId } and rejects anything else', () => {
    expect(parseCdpRequest('{"id":1,"method":"Page.enable"}')).toEqual({
      id: 1,
      method: 'Page.enable',
    });
    expect(
      parseCdpRequest('{"id":2,"method":"Runtime.evaluate","params":{"a":1},"sessionId":"S"}'),
    ).toEqual({ id: 2, method: 'Runtime.evaluate', params: { a: 1 }, sessionId: 'S' });
    expect(parseCdpRequest('nope')).toBeUndefined();
    expect(parseCdpRequest('{"id":"1","method":"x"}')).toBeUndefined();
    expect(parseCdpRequest('{"id":1.5,"method":"x"}')).toBeUndefined();
    expect(parseCdpRequest('{"id":1}')).toBeUndefined();
    expect(parseCdpRequest('{"id":1,"method":"x","params":[1]}')).toBeUndefined();
    expect(parseCdpRequest('{"id":1,"method":"x","sessionId":3}')).toBeUndefined();
  });
});
