import type { PanelEvent, PanelRequest, TabInfo } from '../shared/messages.js';
import {
  isInteractiveAllowed,
  loadSettings,
  savePort,
  setInteractiveOrigin,
  type StorageLike,
} from '../shared/settings.js';
import { BridgeClient, type SocketLike } from './bridge-client.js';
import { DebuggerRelay, type DebuggerApi } from './debugger-relay.js';
import { clearOverlay, showFocusPath, showHighlight } from './overlay.js';
import type { ScriptingLike } from './scripting.js';
import { isScannableUrl, runSoloScan, UNSCANNABLE_MESSAGE } from './solo.js';
import { errorMessage, isRecord } from './util.js';

// The MV3 service worker. This is the only module that touches the `chrome` global; everything it
// wires together takes small injected interfaces so it can be unit tested. Listeners are registered
// synchronously at the top level, as MV3 requires.

const extensionVersion = chrome.runtime.getManifest().version;
const storage = chrome.storage.local as unknown as StorageLike;

const debuggerApi: DebuggerApi = {
  attach: (target, version) => chrome.debugger.attach(target, version),
  detach: (target) => chrome.debugger.detach(target),
  sendCommand: (target, method, params) => chrome.debugger.sendCommand(target, method, params),
  onEvent: { addListener: (cb) => chrome.debugger.onEvent.addListener(cb) },
  onDetach: { addListener: (cb) => chrome.debugger.onDetach.addListener(cb) },
};

const scripting: ScriptingLike = {
  // chrome.scripting.executeScript is overloaded and generic over the injected function's arguments.
  // ScriptInjectionLike is the structural subset our modules build; Chrome validates it at runtime.
  executeScript: (injection) =>
    chrome.scripting.executeScript(
      injection as unknown as Parameters<typeof chrome.scripting.executeScript>[0],
    ),
};

function openSocket(url: string): SocketLike {
  const ws = new WebSocket(url);
  const socket: SocketLike = {
    send: (data) => ws.send(data),
    close: () => ws.close(),
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  ws.onopen = () => socket.onopen?.();
  ws.onmessage = (e: MessageEvent) => {
    if (typeof e.data === 'string') socket.onmessage?.({ data: e.data });
  };
  ws.onclose = (e: CloseEvent) => socket.onclose?.({ code: e.code, reason: e.reason });
  ws.onerror = () => socket.onerror?.();
  return socket;
}

interface PanelConnection {
  port: chrome.runtime.Port;
  /** Set by `init` with a tabId (tests, ?tabId=): the panel follows that tab, not the active one. */
  pinnedTabId?: number;
}

const panels = new Set<PanelConnection>();

function post(panel: PanelConnection, event: PanelEvent): void {
  try {
    panel.port.postMessage(event);
  } catch {
    // The panel closed; onDisconnect removes it.
  }
}

function broadcast(event: PanelEvent): void {
  for (const panel of panels) post(panel, event);
}

const relay = new DebuggerRelay(debuggerApi, (message) => bridge.send(message));
const bridge = new BridgeClient({
  openSocket,
  storage,
  relay,
  extensionVersion,
  onEvent: broadcast,
});

void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);

function toTabInfo(tab: chrome.tabs.Tab | undefined): TabInfo | undefined {
  if (!tab || tab.id === undefined || !tab.url) return undefined;
  return { id: tab.id, url: tab.url, title: tab.title ?? '' };
}

async function getTab(tabId: number): Promise<TabInfo | undefined> {
  try {
    return toTabInfo(await chrome.tabs.get(tabId));
  } catch {
    return undefined;
  }
}

async function panelTab(panel: PanelConnection): Promise<TabInfo | undefined> {
  if (panel.pinnedTabId !== undefined) return getTab(panel.pinnedTabId);
  try {
    const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return toTabInfo(active);
  } catch {
    return undefined;
  }
}

async function sendTab(panel: PanelConnection): Promise<void> {
  const tab = await panelTab(panel);
  const interactiveAllowed = tab ? await isInteractiveAllowed(tab.url, storage) : false;
  post(panel, { type: 'tab', tab, interactiveAllowed });
}

function sendTabToAll(): void {
  for (const panel of panels) void sendTab(panel);
}

chrome.tabs.onActivated.addListener(() => sendTabToAll());
chrome.tabs.onUpdated.addListener((_tabId, change) => {
  if (change.url !== undefined || change.title !== undefined || change.status === 'complete') sendTabToAll();
});
chrome.windows.onFocusChanged.addListener(() => sendTabToAll());

/**
 * Host access for the tab's origin. localhost is granted by host_permissions, so `contains` answers true
 * for it without a prompt; other sites are granted when the panel asks (permissions.request needs the
 * user's click, so the service worker cannot ask itself).
 */
async function hasHostAccess(url: string): Promise<boolean> {
  try {
    return await chrome.permissions.contains({ origins: [`${new URL(url).origin}/*`] });
  } catch {
    return false;
  }
}

async function scan(tabId: number, interactive: boolean): Promise<void> {
  const tab = await getTab(tabId);
  if (!tab) {
    broadcast({ type: 'scan-error', message: 'That tab is no longer open.' });
    return;
  }
  if (!isScannableUrl(tab.url)) {
    broadcast({ type: 'scan-error', message: UNSCANNABLE_MESSAGE });
    return;
  }
  if (!(await hasHostAccess(tab.url))) {
    broadcast({
      type: 'scan-error',
      message: `Clear A11Y needs access to ${new URL(tab.url).origin} to check it. Allow access for this site, then scan again.`,
    });
    return;
  }

  if (bridge.state === 'ready') {
    // Security model item 6: interactive engines only after the per-origin opt-in stored here, whatever
    // the panel asked for.
    const allowInteractive = interactive && (await isInteractiveAllowed(tab.url, storage));
    if (interactive && !allowInteractive) {
      broadcast({
        type: 'scan-progress',
        message: 'Interactive checks are off for this site. Running the other checks.',
      });
    }
    bridge.scan(tab, allowInteractive);
    return;
  }

  broadcast({ type: 'scan-progress', message: 'Checking this page in the extension.' });
  try {
    const result = await runSoloScan(tab, scripting, { version: extensionVersion });
    broadcast({ type: 'scan-result', result });
  } catch (error) {
    broadcast({ type: 'scan-error', message: errorMessage(error) });
  }
}

async function overlay(panel: PanelConnection, draw: () => Promise<void>): Promise<void> {
  try {
    await draw();
  } catch (error) {
    post(panel, { type: 'overlay-error', message: errorMessage(error) });
  }
}

async function handleRequest(panel: PanelConnection, request: PanelRequest): Promise<void> {
  switch (request.type) {
    case 'init': {
      if (request.tabId !== undefined) panel.pinnedTabId = request.tabId;
      const event = bridge.connectionEvent();
      if (bridge.state === 'off') event.port = (await loadSettings(storage)).port;
      post(panel, event);
      await sendTab(panel);
      break;
    }
    case 'connect':
      try {
        await savePort(request.port, storage);
      } catch {
        post(panel, {
          ...bridge.connectionEvent(),
          connection: 'error',
          message: 'The port must be a whole number from 1 to 65535.',
        });
        break;
      }
      bridge.connect(request.port);
      break;
    case 'disconnect':
      bridge.disconnect();
      break;
    case 'pair':
      bridge.pair(request.code);
      break;
    case 'scan':
      await scan(request.tabId, request.interactive);
      break;
    case 'set-interactive':
      await setInteractiveOrigin(request.origin, request.allowed, storage);
      sendTabToAll();
      break;
    case 'highlight':
      await overlay(panel, () => showHighlight(request.tabId, request.selector, request.label, scripting));
      break;
    case 'focus-path':
      await overlay(panel, () => showFocusPath(request.tabId, request.stops, scripting));
      break;
    case 'clear-overlay':
      await overlay(panel, () => clearOverlay(request.tabId, scripting));
      break;
  }
}

/** Only the extension's own side panel may drive the service worker; content scripts carry a page URL. */
function isPanelSender(sender: chrome.runtime.MessageSender | undefined): boolean {
  return sender?.id === chrome.runtime.id && (sender.url ?? '').startsWith(chrome.runtime.getURL('panel.html'));
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'panel' || !isPanelSender(port.sender)) {
    port.disconnect();
    return;
  }
  const panel: PanelConnection = { port };
  panels.add(panel);
  port.onDisconnect.addListener(() => panels.delete(panel));
  port.onMessage.addListener((message: unknown) => {
    if (!isRecord(message) || typeof message['type'] !== 'string') return;
    // The panel is our own page (checked above); its requests follow PanelRequest.
    void handleRequest(panel, message as unknown as PanelRequest).catch((error: unknown) => {
      post(panel, { type: 'scan-error', message: errorMessage(error) });
    });
  });
});
