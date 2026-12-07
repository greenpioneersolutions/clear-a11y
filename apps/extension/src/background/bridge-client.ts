import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  EXTENSION_PATH,
  PROTOCOL_VERSION,
  parseServerMessage,
  type ClientMessage,
  type ServerMessage,
} from '@clear-a11y/bridge/protocol';
import type { Connection, PanelEvent, TabInfo } from '../shared/messages.js';
import { clearToken, loadSettings, saveToken, type StorageLike } from '../shared/settings.js';
import type { DebuggerRelay } from './debugger-relay.js';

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
}

export type ConnectionEvent = Extract<PanelEvent, { type: 'connection' }>;

const MAX_URL = 4096;
const MAX_TITLE = 1024;
const MAX_CODE = 16;

export function unreachableMessage(port: number): string {
  return `Could not reach the local engine on port ${String(port)}. Start it with \`npx clear-a11y connect\`.`;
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
  private helloHadToken = false;
  private scanId: string | undefined;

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
    this.send({ type: 'pair', code: trimmed });
  }

  /** Starts a Local scan. The debugger may attach to `tab` only until the result, an error or a close. */
  scan(tab: TabInfo, interactive: boolean): void {
    if (this.connection !== 'ready' || !this.socket) {
      this.deps.onEvent({ type: 'scan-error', message: 'Connect to the local engine first.' });
      return;
    }
    if (this.scanId !== undefined) {
      this.deps.onEvent({
        type: 'scan-error',
        message: 'A scan is already running. Wait for it to finish.',
      });
      return;
    }
    if (tab.url.length > MAX_URL) {
      this.deps.onEvent({ type: 'scan-error', message: 'This page address is too long to scan.' });
      return;
    }
    const id = (this.deps.newId ?? (() => crypto.randomUUID()))();
    this.scanId = id;
    this.deps.relay.allowTab(tab.id);
    this.send({
      type: 'scan',
      id,
      tabId: tab.id,
      url: tab.url,
      ...(tab.title ? { title: tab.title.slice(0, MAX_TITLE) } : {}),
      interactive,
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
    if (!message) return;
    this.handleMessage(message);
  }

  private handleMessage(message: ServerMessage): void {
    switch (message.type) {
      case 'ready':
        this.bridgeVersion = message.bridgeVersion;
        this.aiProvider = message.aiProvider;
        this.setConnection('ready');
        break;
      case 'pair-required':
        // pair-required after a hello that carried a token: the token is no longer valid.
        if (this.helloHadToken) {
          this.helloHadToken = false;
          void clearToken(this.deps.storage).catch(() => undefined);
        }
        this.setConnection('pair-required');
        break;
      case 'paired':
        void this.paired(message.token);
        break;
      case 'pair-failed':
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
          this.deps.onEvent({ type: 'scan-progress', message: message.message });
        break;
      case 'scan-result':
        if (message.id !== this.scanId) break;
        this.finishScan();
        this.deps.onEvent({
          type: 'scan-result',
          result: message.result,
          html: message.html,
          ...(message.savedTo !== undefined ? { savedTo: message.savedTo } : {}),
        });
        break;
      case 'scan-error':
        if (message.id !== this.scanId) break;
        this.finishScan();
        this.deps.onEvent({ type: 'scan-error', message: message.message });
        break;
      case 'cdp-attach':
      case 'cdp-command':
      case 'cdp-detach':
        void this.deps.relay.handle(message).catch(() => undefined);
        break;
    }
  }

  private async sendHello(): Promise<void> {
    const socket = this.socket;
    let token: string | undefined;
    try {
      token = (await loadSettings(this.deps.storage)).token;
    } catch {
      token = undefined;
    }
    if (this.socket !== socket) return;
    this.helloHadToken = token !== undefined;
    this.send({
      type: 'hello',
      protocol: PROTOCOL_VERSION,
      extensionVersion: this.deps.extensionVersion.slice(0, 64),
      ...(token !== undefined ? { token } : {}),
    });
  }

  private async paired(token: string): Promise<void> {
    try {
      await saveToken(token, this.deps.storage);
    } catch {
      // Still usable for this connection; the next hello carries no token and pairing is asked again.
    }
    this.deps.onEvent({ type: 'pair-result', ok: true });
    await this.sendHello();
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

  /** Closes any socket and revokes debugger access without emitting a connection event. */
  private teardown(scanMessage: string): void {
    const socket = this.socket;
    this.socket = undefined;
    this.open = false;
    this.helloHadToken = false;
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

  private finishScan(): void {
    this.scanId = undefined;
    this.deps.relay.allowTab(undefined);
  }

  private endScan(message: string): void {
    if (this.scanId === undefined) return;
    this.finishScan();
    this.deps.onEvent({ type: 'scan-error', message });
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
