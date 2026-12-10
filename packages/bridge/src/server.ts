import { randomBytes } from 'node:crypto';
import { createServer, STATUS_CODES, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { silentLogger, type Logger } from '@clear-a11y/browser';
import { resolveConfig, type ClearA11yConfigInput } from '@clear-a11y/core';
import { engineKeys, VERSION, type ReportRunOptions } from '@clear-a11y/runner';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  EXTENSION_PATH,
  PINNED_EXTENSION_ID,
  PROTOCOL_VERSION,
} from './constants.js';
import { proof, randomNonce, verifyProof } from './auth.js';
import { assertBindable, isAllowedExtensionOrigin, isLoopbackHost } from './origin.js';
import { Pairing } from './pairing.js';
import {
  parseClientMessage,
  type BrowserInfo,
  type ClientMessage,
  type ServerMessage,
} from './protocol.js';
import { RelayCore, type CdpRequest, type ExtensionPort } from './relay-core.js';
import { reportTabScan } from './run-event.js';
import { indexTabScan } from './scan-index.js';
import { runTabScan, type TabScanRequest } from './scan-tab.js';
import { sweepStaleStorageState } from './storage-state.js';

/** Largest WebSocket message accepted on either endpoint (`ws` closes the socket with 1009 above it). */
export const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;
export const HELLO_TIMEOUT_MS = 10_000;
/**
 * How long a connection may stay without pairing or proving a token. The bridge has one extension
 * slot, so a socket that says hello and never pairs (a second browser left on the pairing form, or
 * a stray local program) would otherwise keep the user's browser out for as long as it stays open.
 */
export const UNPAIRED_TIMEOUT_MS = 5 * 60_000;
export const PING_INTERVAL_MS = 20_000;
/** One CDP command; axe's Runtime.evaluate on a very large page can legitimately take over 30 s. */
export const COMMAND_TIMEOUT_MS = 120_000;
/** One whole scan, from scan message to result. */
export const SCAN_TIMEOUT_MS = 10 * 60_000;
export const MAX_BAD_MESSAGES = 20;

/** Close codes the bridge uses on the /extension socket. */
export const CLOSE_CODES = {
  anotherBrowser: 4001,
  helloTimeout: 4002,
  notReady: 4003,
  protocolMismatch: 4004,
  badMessages: 4005,
  unpairedTimeout: 4006,
  shuttingDown: 1001,
} as const;

/** How long close() waits for the extension's close handshake before terminating. */
const SHUTDOWN_CLOSE_WAIT_MS = 1000;
const RELAY_PREFIX = '/cdp/';
const NO_ANSWER = 'Your browser did not answer';
const SCAN_TOO_LONG = 'The scan took too long and was stopped.';
const DISCONNECTED = 'Your browser disconnected from the local engine';

const PAIR_FAILED_MESSAGES = {
  'wrong-code': 'That code is not right. Check the code in your terminal.',
  expired: 'The code expired. Use the new code in your terminal.',
  locked: 'Too many wrong codes. Use the new code in your terminal.',
} as const;

export interface BridgeOptions {
  /** Defaults to DEFAULT_HOST. A non-loopback host is refused unless CLEAR_A11Y_CONTAINER=1. */
  host?: string;
  /** Defaults to DEFAULT_PORT. 0 picks a free port (tests). */
  port?: number;
  /** Extension IDs allowed in addition to PINNED_EXTENSION_ID. */
  extensionIds?: readonly string[];
  config?: ClearA11yConfigInput;
  /** Reports are saved under this directory for each scan when set. */
  outDir?: string;
  /**
   * The project folder: `index.path` (scan index, RFC 0002) resolves against it. Saved scans are
   * added to that index unless `index.enabled` is false. Defaults to process.cwd().
   */
  cwd?: string;
  log?: Logger;
  /** Tests inject a Pairing with a fixed code. */
  pairing?: Pairing;
  /** Tests inject a fake scan. */
  runScan?: typeof runTabScan;
  /** Cap on one scan. Defaults to SCAN_TIMEOUT_MS; tests shorten it. */
  scanTimeoutMs?: number;
  /** Cap on one CDP command. Defaults to COMMAND_TIMEOUT_MS; tests shorten it. */
  commandTimeoutMs?: number;
  /** How long a connection may stay unpaired. Defaults to UNPAIRED_TIMEOUT_MS; tests shorten it. */
  unpairedTimeoutMs?: number;
  /** Also read for run analytics (`DO_NOT_TRACK`, the token and salt variables). Defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  /** Sends the opt-in run event after each scan (ADR 0031). Defaults to the global fetch; tests inject a fake. */
  fetch?: ReportRunOptions['fetch'];
  /** Removes session copies a crashed bridge left in the temp dir. Defaults to sweepStaleStorageState. */
  sweepStaleState?: () => Promise<number>;
}

export interface Bridge {
  /** ws://host:port the bridge listens on. */
  url: string;
  port: number;
  pairing: Pairing;
  close(): Promise<void>;
}

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
  /** Called synchronously when the answer arrives, before the promise settles (RelayCore ordering). */
  arrived?: () => void;
}

interface Relay {
  path: string;
  tabId: number;
  core: RelayCore;
  /** The one Playwright connection allowed on this relay path. */
  socket: WebSocket | undefined;
}

/** A challenge sent in answer to a hello with auth, waiting for the extension's proof. */
interface Challenge {
  token: string;
  clientNonce: string;
  serverNonce: string;
  extensionVersion: string;
}

interface ExtensionConnection {
  ws: WebSocket;
  /** A hello with the right protocol was received. */
  greeted: boolean;
  /** The extension proved it holds a session token (challenge-response). */
  ready: boolean;
  /** Set between our challenge and the extension's auth; used once. */
  challenge: Challenge | undefined;
  /** Counts hellos, so async work for an earlier hello is dropped. */
  helloSeq: number;
  closed: boolean;
  bad: number;
  /** The user's browser, from the latest hello (older extensions don't send it). */
  browser: BrowserInfo | undefined;
  helloTimer: NodeJS.Timeout;
  /** Cleared once the connection is ready; closes it if that never happens. */
  unpairedTimer: NodeJS.Timeout;
  pingTimer: NodeJS.Timeout;
  pending: Map<number, Pending>;
  relay: Relay | undefined;
}

type ScanMessage = Extract<ClientMessage, { type: 'scan' }>;
/** A server message that needs a reqId (cdp-attach, cdp-command, cdp-detach), built once the id is known. */
type RequestBuilder = (reqId: number) => ServerMessage;

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

/** A socket's peer address is loopback; IPv4-mapped IPv6 (`::ffff:127.0.0.1`) counts. */
export function isLoopbackAddress(address: string | undefined): boolean {
  if (address === undefined || address === '') return false;
  const plain = address.toLowerCase().startsWith('::ffff:') ? address.slice(7) : address;
  return isLoopbackHost(plain);
}

/** Playwright's side of the relay speaks plain CDP JSON: `{ id, method, params?, sessionId? }`. */
export function parseCdpRequest(raw: string): CdpRequest | undefined {
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  const { id, method, params, sessionId } = value;
  if (typeof id !== 'number' || !Number.isInteger(id)) return undefined;
  if (typeof method !== 'string' || method === '') return undefined;
  if (params !== undefined && !isRecord(params)) return undefined;
  if (sessionId !== undefined && typeof sessionId !== 'string') return undefined;
  return {
    id,
    method,
    ...(params !== undefined ? { params } : {}),
    ...(sessionId !== undefined ? { sessionId } : {}),
  };
}

function formatHost(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

/** Ends a pending upgrade with a bare status line: no body, no CORS headers, nothing to learn from. */
function refuseUpgrade(socket: Duplex, status: 403 | 404 | 409): void {
  if (socket.destroyed) return;
  socket.once('finish', () => socket.destroy());
  socket.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ''}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  );
}

/**
 * Starts the loopback bridge the Chrome extension connects to. One http.Server carries two kinds of
 * WebSocket: `/extension` (the paired extension, one at a time) and `/cdp/<secret>` (Playwright's
 * connection for one scan, through the extension's chrome.debugger). Anything else gets a bare 404.
 */
export async function startBridge(options: BridgeOptions = {}): Promise<Bridge> {
  const host = options.host ?? DEFAULT_HOST;
  const env = options.env ?? process.env;
  assertBindable(host, env);

  const log = options.log ?? silentLogger;
  // A crashed bridge cannot delete its copy of a signed-in session (cookies, localStorage); this one does.
  const removed = await (options.sweepStaleState ?? sweepStaleStorageState)().catch(() => 0);
  if (removed > 0) {
    log.info('Deleted session copies left behind by an earlier run that stopped unexpectedly', {
      count: removed,
    });
  }
  const pairing = options.pairing ?? new Pairing();
  const runScan = options.runScan ?? runTabScan;
  const scanTimeoutMs = options.scanTimeoutMs ?? SCAN_TIMEOUT_MS;
  const commandTimeoutMs = options.commandTimeoutMs ?? COMMAND_TIMEOUT_MS;
  const unpairedTimeoutMs = options.unpairedTimeoutMs ?? UNPAIRED_TIMEOUT_MS;
  const allowedIds = [PINNED_EXTENSION_ID, ...(options.extensionIds ?? [])];
  const resolvedConfig = resolveConfig(options.config ?? {});
  const projectDir = options.cwd ?? process.cwd();
  const aiProvider = resolvedConfig.ai.provider;
  /**
   * Work that runs after a scan's reply: run events still being sent (each gives up after
   * ANALYTICS_TIMEOUT_MS) and scan index entries still being written (each gives up when the index
   * lock times out). close() waits for them.
   */
  const afterScan = new Set<Promise<unknown>>();
  const track = (work: Promise<unknown>): void => {
    const tracked = work.finally(() => afterScan.delete(tracked));
    afterScan.add(tracked);
  };

  const extensionWss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const relayWss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const relays = new Map<string, Relay>();
  let active: ExtensionConnection | undefined;
  let nextReqId = 1;
  let scanQueue: Promise<void> = Promise.resolve();
  let relayHost = '127.0.0.1';
  let boundPort = 0;

  // --- sending -------------------------------------------------------------------------------

  function send(conn: ExtensionConnection, message: ServerMessage): void {
    if (conn.ws.readyState === WebSocket.OPEN) conn.ws.send(JSON.stringify(message));
  }

  function closeConnection(conn: ExtensionConnection, code: number, reason: string): void {
    if (conn.ws.readyState === WebSocket.OPEN || conn.ws.readyState === WebSocket.CONNECTING) {
      conn.ws.close(code, reason);
    }
  }

  /** Sends a cdp-* request to the extension; resolves with its cdp-response. */
  function request(
    conn: ExtensionConnection,
    build: RequestBuilder,
    arrived?: () => void,
  ): Promise<unknown> {
    if (conn.closed) return Promise.reject(new Error(DISCONNECTED));
    const reqId = nextReqId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        conn.pending.delete(reqId);
        reject(new Error(NO_ANSWER));
      }, commandTimeoutMs);
      conn.pending.set(reqId, { resolve, reject, timer, ...(arrived ? { arrived } : {}) });
      send(conn, build(reqId));
    });
  }

  // --- the /extension socket -------------------------------------------------------------------

  function onBadMessage(conn: ExtensionConnection): void {
    conn.bad += 1;
    if (conn.bad >= MAX_BAD_MESSAGES) {
      log.warn('The extension sent too many invalid messages; disconnecting it');
      closeConnection(
        conn,
        CLOSE_CODES.badMessages,
        'Too many messages the local engine did not understand. Connect again.',
      );
    }
  }

  function onHello(
    conn: ExtensionConnection,
    message: Extract<ClientMessage, { type: 'hello' }>,
  ): void {
    if (message.protocol !== PROTOCOL_VERSION) {
      send(conn, {
        type: 'protocol-mismatch',
        expected: PROTOCOL_VERSION,
        message: `This extension uses bridge protocol ${message.protocol}, but the local engine uses protocol ${PROTOCOL_VERSION}. Update the extension and clear-a11y to the same release.`,
      });
      closeConnection(
        conn,
        CLOSE_CODES.protocolMismatch,
        'The extension and the CLI use different versions. Update the extension or the CLI so both match.',
      );
      return;
    }
    clearTimeout(conn.helloTimer);
    // A ready connection that says hello again starts over, so it gets a new pairing deadline.
    if (conn.ready) {
      clearTimeout(conn.unpairedTimer);
      conn.unpairedTimer = unpairedTimer(() => conn);
    }
    conn.greeted = true;
    conn.browser = message.browser;
    conn.ready = false;
    conn.challenge = undefined;
    const seq = ++conn.helloSeq;
    if (!message.auth) {
      send(conn, { type: 'pair-required' });
      return;
    }
    void sendChallenge(conn, seq, message.auth, message.extensionVersion).catch(
      (error: unknown) => {
        log.warn('Could not answer the extension', { error: errorMessage(error) });
        if (current(conn, seq)) send(conn, { type: 'pair-required' });
      },
    );
  }

  /** The connection is open and no newer hello arrived while we awaited. */
  function current(conn: ExtensionConnection, seq: number): boolean {
    return !conn.closed && conn.helloSeq === seq;
  }

  /** Proves we hold the token named by keyId; an unknown key id (say, from before a restart) means pair again. */
  async function sendChallenge(
    conn: ExtensionConnection,
    seq: number,
    auth: { keyId: string; nonce: string },
    extensionVersion: string,
  ): Promise<void> {
    const token = await pairing.findToken(auth.keyId);
    if (!current(conn, seq)) return;
    if (token === undefined) {
      send(conn, { type: 'pair-required' });
      return;
    }
    const serverNonce = randomNonce();
    const bridgeProof = await proof(token, 'bridge', auth.nonce, serverNonce);
    if (!current(conn, seq)) return;
    conn.challenge = { token, clientNonce: auth.nonce, serverNonce, extensionVersion };
    send(conn, { type: 'challenge', nonce: serverNonce, proof: bridgeProof });
  }

  async function onAuth(conn: ExtensionConnection, given: string): Promise<void> {
    const challenge = conn.challenge;
    if (!challenge) {
      onBadMessage(conn);
      return;
    }
    // One proof per challenge: a wrong guess cannot be retried against the same nonces.
    conn.challenge = undefined;
    const seq = conn.helloSeq;
    const ok = await verifyProof(
      challenge.token,
      'extension',
      challenge.clientNonce,
      challenge.serverNonce,
      given,
    );
    if (!current(conn, seq)) return;
    if (!ok) {
      log.warn('The extension could not prove it was paired; asking it to pair again');
      send(conn, { type: 'pair-required' });
      onBadMessage(conn);
      return;
    }
    conn.ready = true;
    clearTimeout(conn.unpairedTimer);
    log.info('Browser extension connected', { extensionVersion: challenge.extensionVersion });
    send(conn, {
      type: 'ready',
      protocol: PROTOCOL_VERSION,
      bridgeVersion: VERSION,
      engines: engineKeys(),
      aiProvider,
    });
  }

  function onPair(conn: ExtensionConnection, code: string): void {
    const result = pairing.tryPair(code);
    if (result.ok) {
      log.info('Browser extension paired');
      send(conn, { type: 'paired', token: result.token });
      return;
    }
    send(conn, {
      type: 'pair-failed',
      reason: result.reason,
      message: PAIR_FAILED_MESSAGES[result.reason],
    });
    if (result.reason === 'locked') {
      log.warn('Too many wrong pairing codes; a new code was issued');
      closeConnection(
        conn,
        CLOSE_CODES.badMessages,
        'Too many wrong pairing codes. Connect again and use the new code in your terminal.',
      );
    } else if (result.reason === 'wrong-code') {
      onBadMessage(conn);
    }
  }

  function onCdpResponse(
    conn: ExtensionConnection,
    message: Extract<ClientMessage, { type: 'cdp-response' }>,
  ): void {
    const pending = conn.pending.get(message.reqId);
    if (!pending) return;
    conn.pending.delete(message.reqId);
    clearTimeout(pending.timer);
    pending.arrived?.();
    if (message.error !== undefined) pending.reject(new Error(message.error));
    else pending.resolve(message.result);
  }

  function onExtensionMessage(conn: ExtensionConnection, data: RawData, isBinary: boolean): void {
    const bytes = toBuffer(data);
    // `ws` already enforces maxPayload; the size check stays in case that option ever changes.
    if (isBinary || bytes.length > MAX_MESSAGE_BYTES) {
      onBadMessage(conn);
      return;
    }
    const message = parseClientMessage(bytes.toString('utf8'));
    if (!message) {
      onBadMessage(conn);
      return;
    }
    switch (message.type) {
      case 'hello':
        onHello(conn, message);
        return;
      case 'auth':
        void onAuth(conn, message.proof).catch((error: unknown) => {
          log.warn('Could not check the extension', { error: errorMessage(error) });
        });
        return;
      case 'pair':
        // The protocol check in hello comes first.
        if (!conn.greeted) {
          onBadMessage(conn);
          return;
        }
        onPair(conn, message.code);
        return;
      case 'scan':
        if (!conn.ready) {
          closeConnection(
            conn,
            CLOSE_CODES.notReady,
            'Pair the extension with the code in your terminal first.',
          );
          return;
        }
        enqueueScan(conn, message);
        return;
      case 'cdp-response':
        onCdpResponse(conn, message);
        return;
      case 'cdp-event': {
        const relay = conn.relay;
        if (relay && relay.tabId === message.tabId) {
          relay.core.handleExtensionEvent({
            method: message.method,
            ...(message.sessionId !== undefined ? { sessionId: message.sessionId } : {}),
            ...(message.params !== undefined ? { params: message.params } : {}),
          });
        }
        return;
      }
      case 'cdp-detached': {
        const relay = conn.relay;
        if (relay && relay.tabId === message.tabId) relay.core.handleDetached();
        return;
      }
      case 'pong':
        return;
    }
  }

  /** Closes the connection unless it is ready by the time this fires. */
  function unpairedTimer(conn: () => ExtensionConnection): NodeJS.Timeout {
    return setTimeout(() => {
      const c = conn();
      if (c.ready) return;
      log.warn('Closed a connection that did not pair in time');
      closeConnection(
        c,
        CLOSE_CODES.unpairedTimeout,
        'Pairing took too long. Connect again and enter the code from your terminal.',
      );
    }, unpairedTimeoutMs);
  }

  /** Idempotent: runs on the socket's close event and from Bridge.close(). */
  function onExtensionClosed(conn: ExtensionConnection): void {
    if (conn.closed) return;
    conn.closed = true;
    clearTimeout(conn.helloTimer);
    clearTimeout(conn.unpairedTimer);
    clearInterval(conn.pingTimer);
    if (active === conn) active = undefined;
    for (const pending of conn.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(DISCONNECTED));
    }
    conn.pending.clear();
    const relay = conn.relay;
    if (relay) {
      // Playwright sees Target.detachedFromTarget, then its socket closes, so the scan rejects.
      relay.core.handleDetached();
      relay.socket?.close(1001, 'The browser disconnected');
    }
    log.info('Browser extension disconnected');
  }

  function onExtensionConnection(ws: WebSocket): void {
    // A socket that is closing may not have emitted 'close' yet; a quick reconnect must not be refused.
    if (active && active.ws.readyState !== WebSocket.OPEN) onExtensionClosed(active);
    if (active) {
      ws.on('error', () => undefined);
      ws.close(CLOSE_CODES.anotherBrowser, 'Another browser is connected');
      return;
    }
    const conn: ExtensionConnection = {
      ws,
      greeted: false,
      ready: false,
      challenge: undefined,
      helloSeq: 0,
      browser: undefined,
      closed: false,
      bad: 0,
      helloTimer: setTimeout(() => {
        closeConnection(
          conn,
          CLOSE_CODES.helloTimeout,
          'The extension did not say hello in time. Connect again.',
        );
      }, HELLO_TIMEOUT_MS),
      unpairedTimer: unpairedTimer(() => conn),
      // The traffic also keeps the extension's MV3 service worker alive.
      pingTimer: setInterval(() => send(conn, { type: 'ping' }), PING_INTERVAL_MS),
      pending: new Map(),
      relay: undefined,
    };
    active = conn;
    ws.on('message', (data, isBinary) => onExtensionMessage(conn, data, isBinary));
    ws.on('close', () => onExtensionClosed(conn));
    ws.on('error', (error) => log.debug('Extension socket error', { message: error.message }));
  }

  // --- scans and the per-scan CDP relay ----------------------------------------------------------

  function enqueueScan(conn: ExtensionConnection, message: ScanMessage): void {
    // One scan at a time. The catch keeps the chain alive whatever happens inside a scan.
    scanQueue = scanQueue
      .then(() => runOneScan(conn, message))
      .catch((error: unknown) => log.error('Scan queue error', { message: errorMessage(error) }));
  }

  async function runOneScan(conn: ExtensionConnection, message: ScanMessage): Promise<void> {
    if (conn.closed) return;
    const { id, tabId } = message;
    const path = `${RELAY_PREFIX}${randomBytes(32).toString('base64url')}`;
    const port: ExtensionPort = {
      attach: async () => {
        const result = await request(conn, (reqId) => ({ type: 'cdp-attach', reqId, tabId }));
        const targetInfo = isRecord(result) ? result['targetInfo'] : undefined;
        if (!isRecord(targetInfo)) throw new Error('Your browser did not describe the tab');
        return targetInfo;
      },
      command: (method, params, sessionId, arrived) =>
        request(
          conn,
          (reqId) => ({
            type: 'cdp-command',
            reqId,
            tabId,
            method,
            ...(sessionId !== undefined ? { sessionId } : {}),
            ...(params !== undefined ? { params } : {}),
          }),
          arrived,
        ),
    };
    const relay: Relay = {
      path,
      tabId,
      socket: undefined,
      core: new RelayCore(
        port,
        (reply) => {
          const socket = relay.socket;
          if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(reply));
        },
        conn.browser,
      ),
    };
    relays.set(path, relay);
    conn.relay = relay;

    const scanRequest: TabScanRequest = {
      id,
      url: message.url,
      interactive: message.interactive,
      ...(message.interactiveOrigin !== undefined
        ? { interactiveOrigin: message.interactiveOrigin }
        : {}),
      ...(message.title !== undefined ? { title: message.title } : {}),
    };
    let scanTimer: NodeJS.Timeout | undefined;
    const tooLong = new Promise<never>((_resolve, reject) => {
      scanTimer = setTimeout(() => reject(new Error(SCAN_TOO_LONG)), scanTimeoutMs);
    });
    try {
      const output = await Promise.race([
        runScan(scanRequest, {
          endpoint: `ws://${formatHost(relayHost)}:${boundPort}${path}`,
          tabCommand: (method, params) => port.command(method, params, undefined),
          ...(options.config !== undefined ? { config: options.config } : {}),
          ...(options.outDir !== undefined ? { outDir: options.outDir } : {}),
          log,
          progress: (text) => send(conn, { type: 'scan-progress', id, message: text }),
        }),
        tooLong,
      ]);
      send(conn, {
        type: 'scan-result',
        id,
        result: output.result,
        html: output.html,
        ...(output.savedTo !== undefined ? { savedTo: output.savedTo } : {}),
      });
      // The scan index entry (RFC 0002) and opt-in run analytics (ADR 0031), after the reply so the
      // panel and the next scan never wait on the index lock or the network. Neither throws.
      track(indexTabScan(output, { config: resolvedConfig, cwd: projectDir, log }));
      track(
        reportTabScan(output, {
          config: resolvedConfig,
          log,
          env,
          ...(options.fetch ? { fetch: options.fetch } : {}),
        }),
      );
    } catch (error) {
      log.warn('Scan failed', { id, message: errorMessage(error) });
      send(conn, { type: 'scan-error', id, message: errorMessage(error) });
    } finally {
      clearTimeout(scanTimer);
      if (!conn.closed) {
        // Fire and forget: the next scan must not wait on a browser that stopped answering.
        request(conn, (reqId) => ({ type: 'cdp-detach', reqId, tabId })).catch(() => undefined);
      }
      relays.delete(path);
      if (conn.relay === relay) conn.relay = undefined;
      relay.socket?.close(1000, 'Scan finished');
    }
  }

  function onRelayConnection(relay: Relay, ws: WebSocket): void {
    relay.socket = ws;
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const cdpRequest = parseCdpRequest(toBuffer(data).toString('utf8'));
      if (cdpRequest) void relay.core.handlePlaywright(cdpRequest);
    });
    ws.on('error', (error) => log.debug('Relay socket error', { message: error.message }));
  }

  // --- HTTP and upgrade routing ------------------------------------------------------------------

  /** The request path without its query, compared exactly (no URL normalization to second-guess). */
  function pathOf(req: IncomingMessage): string {
    const raw = req.url ?? '';
    const query = raw.indexOf('?');
    return query === -1 ? raw : raw.slice(0, query);
  }

  const server = createServer((_req, res) => {
    res.writeHead(404, { 'Content-Length': '0' });
    res.end();
  });

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    const path = pathOf(req);

    if (path === EXTENSION_PATH) {
      if (!isAllowedExtensionOrigin(req.headers.origin, allowedIds)) {
        // Debug level and no origin: a web page can trigger this at will, so it must not flood the log.
        log.debug('Refused a connection from an origin that is not the Clear A11Y extension');
        refuseUpgrade(socket, 403);
        return;
      }
      extensionWss.handleUpgrade(req, socket, head, (ws) => onExtensionConnection(ws));
      return;
    }

    const relay = relays.get(path);
    if (!relay) {
      refuseUpgrade(socket, 404);
      return;
    }
    // Only a local, non-browser client (Playwright) may use the relay: no Origin header, loopback peer.
    if (req.headers.origin !== undefined || !isLoopbackAddress(req.socket.remoteAddress)) {
      log.warn('Refused a relay connection that was not from local Playwright');
      refuseUpgrade(socket, 403);
      return;
    }
    if (relay.socket) {
      refuseUpgrade(socket, 409);
      return;
    }
    relayWss.handleUpgrade(req, socket, head, (ws) => {
      // The scan may have finished during the handshake.
      if (relays.get(relay.path) !== relay || relay.socket) {
        ws.close(1000, 'Scan finished');
        return;
      }
      onRelayConnection(relay, ws);
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => reject(error);
    server.once('error', onError);
    server.listen(options.port ?? DEFAULT_PORT, host, () => {
      server.off('error', onError);
      resolve();
    });
  });
  server.on('error', (error) => log.error('Bridge server error', { message: error.message }));

  const address = server.address() as AddressInfo;
  boundPort = address.port;
  // Playwright runs on this machine; a wildcard bind (container) is reached through 127.0.0.1.
  relayHost =
    address.address === '0.0.0.0' || address.address === '::' ? '127.0.0.1' : address.address;

  // Issue a new code as soon as the current one expires, so the code in the terminal always works.
  // (A wrong code, an expired code and a successful pairing issue one too; see Pairing.)
  let codeTimer: NodeJS.Timeout | undefined;
  const scheduleCodeRefresh = (): void => {
    codeTimer = setTimeout(() => {
      if (pairing.refreshIfExpired()) log.info('The pairing code expired; a new code was issued');
      scheduleCodeRefresh();
    }, pairing.msUntilExpiry() + 1);
    codeTimer.unref();
  };
  scheduleCodeRefresh();

  let closing: Promise<void> | undefined;
  return {
    url: `ws://${formatHost(host)}:${boundPort}`,
    port: boundPort,
    pairing,
    close() {
      clearTimeout(codeTimer);
      closing ??= (async () => {
        // Let the extension explain why it lost the engine: wait (briefly) for the close handshake.
        if (active) {
          const ws = active.ws;
          const done = new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, SHUTDOWN_CLOSE_WAIT_MS);
            ws.once('close', () => {
              clearTimeout(timer);
              resolve();
            });
          });
          closeConnection(active, CLOSE_CODES.shuttingDown, 'The local engine stopped.');
          if (ws.readyState !== WebSocket.CLOSED) await done;
        }
        for (const ws of relayWss.clients) ws.terminate();
        for (const ws of extensionWss.clients) ws.terminate();
        if (active) onExtensionClosed(active);
        relays.clear();
        extensionWss.close();
        relayWss.close();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        // A run event sent or an index entry written just before Ctrl+C still gets its (bounded)
        // chance to finish.
        await Promise.allSettled([...afterScan]);
      })();
      return closing;
    },
  };
}
