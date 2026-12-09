import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  EXTENSION_PATH,
  PROTOCOL_VERSION,
  keyId,
  parseServerMessage,
  proof,
  randomNonce,
  verifyProof,
  type BrowserInfo,
  type ClientMessage,
  type ServerMessage,
} from '@clear-a11y/bridge/protocol';
import type { Connection, PanelEvent, TabInfo } from '../shared/messages.js';
import { clearToken, loadSettings, saveToken, type StorageLike } from '../shared/settings.js';
import type { DebuggerRelay } from './debugger-relay.js';
import { isRecord } from './util.js';

/** The WebSocket surface we use. index.ts wraps the real WebSocket; tests pass a fake. */
export interface SocketLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: string }) => void) | null;
  /** `reason` is the bridge's close reason, for example "Another browser is connected". */
  onclose: ((e?: { code?: number; reason?: string }) => void) | null;
  onerror: (() => void) | null;
}

export type RelayLike = Pick<DebuggerRelay, 'allowTab' | 'handle' | 'detachAll'>;

export interface BridgeClientDeps {
  openSocket(url: string): SocketLike;
  /** Where the session token lives (chrome.storage.local in the extension). */
  storage: StorageLike;
  relay: RelayLike;
  extensionVersion: string;
  onEvent(e: PanelEvent): void;
  /** Scan id generator, for tests. Defaults to crypto.randomUUID. */
  newId?: () => string;
  /** How long a Local scan may run before the extension gives up on it. Defaults to SCAN_TIMEOUT_MS. */
  scanTimeoutMs?: number;
  /** The browser the extension runs in, sent in the hello (browser-info.ts). Left out when absent. */
  browserInfo?: () => Promise<BrowserInfo | undefined>;
}

export type ConnectionEvent = Extract<PanelEvent, { type: 'connection' }>;

const MAX_URL = 4096;
const MAX_TITLE = 1024;
const MAX_CODE = 16;

/** The bridge gives up on a scan after 10 minutes; the extension waits one minute longer. */
export const SCAN_TIMEOUT_MS = 11 * 60 * 1000;

export const SCAN_TIMEOUT_MESSAGE =
  'The scan took too long and was stopped. Try again, or turn off interactive checks for this site.';
export const VERSION_MISMATCH_MESSAGE =
  "The extension and the clear-a11y CLI don't match. Update both to the same version.";

/**
 * A program on the port said `ready` before proving it holds our session token. The real bridge never
 * does that, so this is not our engine.
 */
export function unpairedReadyMessage(port: number): string {
  return `The program on port ${String(port)} is not a paired Clear A11Y engine, so the extension disconnected from it. Stop it, then start \`clear-a11y connect\` (from a clone: \`node apps/cli/dist/main.js connect\`) and pair again.`;
}

/** A program on the port answered our hello with a challenge proof that does not match our token. */
export function unprovenBridgeMessage(port: number): string {
  return `The program on port ${String(port)} could not prove it is the Clear A11Y engine you paired with, so the extension disconnected from it. Stop it, then start \`clear-a11y connect\` (from a clone: \`node apps/cli/dist/main.js connect\`) and pair again.`;
}

/** The token and nonce of the hello on the current socket; the token itself never leaves the extension. */
interface HelloAuth {
  token: string;
  clientNonce: string;
}

export function unreachableMessage(port: number): string {
  return `Could not reach the local engine on port ${String(port)}. Start it with \`clear-a11y connect\` (from a clone: \`node apps/cli/dist/main.js connect\`).`;
}

/**
 * The service worker's connection to the local bridge (`ws://127.0.0.1:<port>/extension`): pairing,
 * hello with the stored token, Local scans, and the debugger relay's CDP traffic. There is no
 * automatic reconnect loop; the panel's Connect button calls `connect` again.
 */
export class BridgeClient {
  private socket: SocketLike | undefined;
  private open = false;
  private connection: Connection = 'off';
  private port = DEFAULT_PORT;
  private bridgeVersion: string | undefined;
  private aiProvider: string | undefined;
  private message: string | undefined;
  /** Set when the current hello offered a session token. Reset with each hello and with the socket. */
  private helloAuth: HelloAuth | undefined;
  /** A challenge for the current hello arrived; a second one is ignored. */
  private challenged = false;
  /** The bridge proved it holds our token on the current hello. Only then is `ready` accepted. */
  private bridgeProven = false;
  /** We sent a `pair` on the current socket and have no answer yet. Reset with the socket. */
  private pairPending = false;
  private scanId: string | undefined;
  /** The tab the running scan is for; every scan event carries it so only that tab's panel reacts. */
  private scanTabId: number | undefined;
  private scanTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly deps: BridgeClientDeps) {}

  get state(): Connection {
    return this.connection;
  }

  /** The current connection as a panel event (sent to a panel when it opens). */
  connectionEvent(): ConnectionEvent {
    return {
      type: 'connection',
      connection: this.connection,
      mode: this.connection === 'ready' ? 'local' : 'solo',
      port: this.port,
      ...(this.bridgeVersion !== undefined ? { bridgeVersion: this.bridgeVersion } : {}),
      ...(this.aiProvider !== undefined ? { aiProvider: this.aiProvider } : {}),
      ...(this.message !== undefined ? { message: this.message } : {}),
    };
  }

  connect(port: number): void {
    this.teardown('The scan stopped because the connection to the local engine was reset.');
    this.port = port;
    this.setConnection('connecting');
    let socket: SocketLike;
    try {
      socket = this.deps.openSocket(`ws://${DEFAULT_HOST}:${String(port)}${EXTENSION_PATH}`);
    } catch {
      this.setConnection('error', unreachableMessage(port));
      return;
    }
    this.socket = socket;
    this.open = false;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.open = true;
      void this.sendHello();
    };
    socket.onmessage = (e) => {
      if (this.socket !== socket || typeof e.data !== 'string') return;
      this.receive(e.data);
    };
    socket.onerror = () => {
      // A close event always follows; it decides the state.
    };
    socket.onclose = (e) => {
      if (this.socket !== socket) return;
      this.closed(e?.reason);
    };
  }

  disconnect(): void {
    this.teardown('The scan stopped because you disconnected from the local engine.');
    this.setConnection('off');
  }

  pair(code: string): void {
    const trimmed = code.trim();
    if (!this.socket || !this.open) {
      this.deps.onEvent({
        type: 'pair-result',
        ok: false,
        message: 'Connect to the local engine first.',
      });
      return;
    }
    if (!trimmed || trimmed.length > MAX_CODE) {
      this.deps.onEvent({
        type: 'pair-result',
        ok: false,
        message: 'That code is not right. Check the code in your terminal.',
      });
      return;
    }
    this.pairPending = true;
    this.send({ type: 'pair', code: trimmed });
  }

  /**
   * Starts a Local scan. The debugger may attach to `tab` only until the result, an error, a close or
   * the timeout. `interactiveOrigin` is the origin the user opted in to interactive checks for (the
   * caller checks it against the stored opt-in); without it the scan is read-only. The bridge runs
   * interactive engines only if the tab is still on that origin when the scan starts.
   */
  scan(tab: TabInfo, interactiveOrigin?: string): void {
    const fail = (message: string): void =>
      this.deps.onEvent({ type: 'scan-error', message, tabId: tab.id });
    if (this.connection !== 'ready' || !this.socket) {
      fail('Connect to the local engine first.');
      return;
    }
    if (this.scanId !== undefined) {
      fail('A scan is already running. Wait for it to finish.');
      return;
    }
    if (tab.url.length > MAX_URL) {
      fail('This page address is too long to scan.');
      return;
    }
    const id = (this.deps.newId ?? (() => crypto.randomUUID()))();
    this.scanId = id;
    this.scanTabId = tab.id;
    this.deps.relay.allowTab(tab.id);
    this.scanTimer = setTimeout(() => {
      if (this.scanId === id) this.endScan(SCAN_TIMEOUT_MESSAGE);
    }, this.deps.scanTimeoutMs ?? SCAN_TIMEOUT_MS);
    this.send({
      type: 'scan',
      id,
      tabId: tab.id,
      url: tab.url,
      ...(tab.title ? { title: tab.title.slice(0, MAX_TITLE) } : {}),
      interactive: interactiveOrigin !== undefined,
      ...(interactiveOrigin !== undefined ? { interactiveOrigin } : {}),
    });
  }

  /** Sends a message to the bridge if the socket is open. The debugger relay emits through this. */
  send(message: ClientMessage): void {
    if (!this.socket || !this.open) return;
    try {
      this.socket.send(JSON.stringify(message));
    } catch {
      // The socket is closing; its close event updates the state.
    }
  }

  private receive(raw: string): void {
    const message = parseServerMessage(raw);
    if (message) this.handleMessage(message);
    else this.unparsed(raw);
  }

  /**
   * A message that fails the schema is normally ignored. But a scan-result or scan-error for the running
   * scan that does not parse means the bridge speaks a different version of the protocol (for example a
   * newer ScanResult). Ignoring it would leave the panel waiting, so end the scan and say why.
   */
  private unparsed(raw: string): void {
    if (this.scanId === undefined) return;
    let data: unknown;
    try {
      data = JSON.parse(raw) as unknown;
    } catch {
      return;
    }
    if (!isRecord(data) || data['id'] !== this.scanId) return;
    if (data['type'] === 'scan-result' || data['type'] === 'scan-error') {
      this.endScan(VERSION_MISMATCH_MESSAGE);
    }
  }

  /** The tab id to tag the running scan's events with. */
  private scanTag(): { tabId?: number } {
    return this.scanTabId !== undefined ? { tabId: this.scanTabId } : {};
  }

  private handleMessage(message: ServerMessage): void {
    switch (message.type) {
      case 'challenge':
        void this.answerChallenge(message.nonce, message.proof);
        break;
      case 'ready':
        // Only a bridge that proved it holds our session token may say ready. Anything else is some
        // other program holding the port: drive no tab for it.
        if (!this.bridgeProven) {
          this.refuse(unpairedReadyMessage(this.port));
          break;
        }
        this.bridgeVersion = message.bridgeVersion;
        this.aiProvider = message.aiProvider;
        this.setConnection('ready');
        break;
      case 'pair-required':
        // pair-required after a hello that offered a token: the bridge does not know it (it restarted).
        if (this.helloAuth) {
          this.helloAuth = undefined;
          void clearToken(this.deps.storage).catch(() => undefined);
        }
        this.setConnection('pair-required');
        break;
      case 'paired':
        // Only an answer to our own pair request counts. An unasked `paired` would let a program on the
        // port plant a token of its choosing and then say ready, so it is ignored.
        if (!this.pairPending) break;
        this.pairPending = false;
        void this.paired(message.token);
        break;
      case 'pair-failed':
        this.pairPending = false;
        this.deps.onEvent({ type: 'pair-result', ok: false, message: message.message });
        break;
      case 'protocol-mismatch':
        this.setConnection('error', message.message);
        break;
      case 'ping':
        this.send({ type: 'pong' });
        break;
      case 'scan-progress':
        if (message.id === this.scanId)
          this.deps.onEvent({
            type: 'scan-progress',
            message: message.message,
            ...this.scanTag(),
          });
        break;
      case 'scan-result': {
        if (message.id !== this.scanId) break;
        const tag = this.scanTag();
        this.finishScan();
        this.deps.onEvent({
          type: 'scan-result',
          result: message.result,
          html: message.html,
          ...(message.savedTo !== undefined ? { savedTo: message.savedTo } : {}),
          ...tag,
        });
        break;
      }
      case 'scan-error': {
        if (message.id !== this.scanId) break;
        const tag = this.scanTag();
        this.finishScan();
        this.deps.onEvent({ type: 'scan-error', message: message.message, ...tag });
        break;
      }
      case 'cdp-attach':
      case 'cdp-command':
      case 'cdp-detach':
        void this.deps.relay.handle(message).catch(() => undefined);
        break;
    }
  }

  /** Says hello. With a token (`given`, or the stored one) it offers its key id and a nonce, never the token. */
  private async sendHello(given?: string): Promise<void> {
    const socket = this.socket;
    let token = given;
    let id: string | undefined;
    try {
      token ??= (await loadSettings(this.deps.storage)).token;
      if (token !== undefined) id = await keyId(token);
    } catch {
      token = undefined;
    }
    let browser: BrowserInfo | undefined;
    try {
      browser = await this.deps.browserInfo?.();
    } catch {
      browser = undefined;
    }
    if (this.socket !== socket) return;
    this.challenged = false;
    this.bridgeProven = false;
    this.helloAuth =
      token !== undefined && id !== undefined ? { token, clientNonce: randomNonce() } : undefined;
    this.send({
      type: 'hello',
      protocol: PROTOCOL_VERSION,
      extensionVersion: this.deps.extensionVersion.slice(0, 64),
      ...(this.helloAuth && id !== undefined
        ? { auth: { keyId: id, nonce: this.helloAuth.clientNonce } }
        : {}),
      ...(browser ? { browser } : {}),
    });
  }

  /**
   * Checks the bridge's proof that it holds our token, and only then sends ours. A wrong proof means
   * some other program holds the port: disconnect, and keep the token for the real bridge.
   */
  private async answerChallenge(serverNonce: string, given: string): Promise<void> {
    const auth = this.helloAuth;
    if (!auth || this.challenged) return;
    this.challenged = true;
    const socket = this.socket;
    let ok = false;
    try {
      ok = await verifyProof(auth.token, 'bridge', auth.clientNonce, serverNonce, given);
    } catch {
      ok = false;
    }
    if (this.socket !== socket || this.helloAuth !== auth) return;
    if (!ok) {
      this.refuse(unprovenBridgeMessage(this.port));
      return;
    }
    this.bridgeProven = true;
    const ours = await proof(auth.token, 'extension', auth.clientNonce, serverNonce);
    if (this.socket !== socket || this.helloAuth !== auth) return;
    this.send({ type: 'auth', proof: ours });
  }

  private async paired(token: string): Promise<void> {
    try {
      await saveToken(token, this.deps.storage);
    } catch {
      // Still usable for this connection: the hello below uses the token directly.
    }
    this.deps.onEvent({ type: 'pair-result', ok: true });
    await this.sendHello(token);
  }

  private closed(reason: string | undefined): void {
    const wasOpen = this.open;
    this.socket = undefined;
    this.open = false;
    this.endScan('The local engine disconnected during the scan.');
    this.deps.relay.allowTab(undefined);
    void this.deps.relay.detachAll().catch(() => undefined);
    if (this.connection === 'error') {
      // Keep the error (for example a protocol mismatch) visible.
      this.deps.onEvent(this.connectionEvent());
    } else if (!wasOpen) {
      this.setConnection('error', unreachableMessage(this.port));
    } else if (reason) {
      this.setConnection('error', reason);
    } else {
      this.setConnection('off');
    }
  }

  /** A protocol violation: drop the socket and say why. The stored token stays for the real bridge. */
  private refuse(message: string): void {
    this.teardown('The scan stopped because the program on the port is not a paired local engine.');
    this.setConnection('error', message);
  }

  /** Closes any socket and revokes debugger access without emitting a connection event. */
  private teardown(scanMessage: string): void {
    const socket = this.socket;
    this.socket = undefined;
    this.open = false;
    this.helloAuth = undefined;
    this.challenged = false;
    this.bridgeProven = false;
    this.pairPending = false;
    if (socket) {
      try {
        socket.close();
      } catch {
        // Already closed.
      }
    }
    this.endScan(scanMessage);
    this.deps.relay.allowTab(undefined);
    void this.deps.relay.detachAll().catch(() => undefined);
  }

  /** Ends the running scan: no timer, and the debugger may no longer attach (allowTab detaches). */
  private finishScan(): void {
    this.scanId = undefined;
    this.scanTabId = undefined;
    if (this.scanTimer !== undefined) {
      clearTimeout(this.scanTimer);
      this.scanTimer = undefined;
    }
    this.deps.relay.allowTab(undefined);
  }

  private endScan(message: string): void {
    if (this.scanId === undefined) return;
    const tag = this.scanTag();
    this.finishScan();
    this.deps.onEvent({ type: 'scan-error', message, ...tag });
  }

  private setConnection(connection: Connection, message?: string): void {
    this.connection = connection;
    this.message = message;
    if (connection !== 'ready') {
      this.bridgeVersion = undefined;
      this.aiProvider = undefined;
    }
    this.deps.onEvent(this.connectionEvent());
  }
}
