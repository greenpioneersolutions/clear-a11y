import type { PanelEvent, PanelRequest, TabInfo } from '../shared/messages.js';
import {
  isInteractiveAllowed,
  loadSettings,
  savePort,
  setInteractiveOrigin,
  type StorageLike,
} from '../shared/settings.js';
import { BridgeClient, type SocketLike } from './bridge-client.js';
import { browserInfo, type NavigatorLike } from './browser-info.js';
import { DebuggerRelay, type DebuggerApi } from './debugger-relay.js';
import { isScannableUrl, originPattern } from '../shared/urls.js';
import { failureEvent } from './failure.js';
import { clearOverlay, missingStopsMessage, showFocusPath, showHighlight } from './overlay.js';
import type { ScriptingLike } from './scripting.js';
import { runSoloScan, UNSCANNABLE_MESSAGE } from './solo.js';
import { errorMessage, isRecord } from './util.js';

// The MV3 service worker. This is the only module that touches the `chrome` global; everything it
// wires together takes small injected interfaces so it can be unit tested. Listeners are registered
// synchronously at the top level, as MV3 requires.

const extensionVersion = chrome.runtime.getManifest().version;
const storage = chrome.storage.local as unknown as StorageLike;

// The session token lives in chrome.storage.local. Keep it away from content scripts: only the
// extension's own pages and the service worker may read it. A Chrome without the call (or one that
// refuses it for this storage area) keeps its default; nothing else depends on it.
try {
  const local = chrome.storage.local as Partial<Pick<chrome.storage.StorageArea, 'setAccessLevel'>>;
  if (typeof local.setAccessLevel === 'function') {
    void Promise.resolve(local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })).catch(
      () => undefined,
    );
  }
} catch {
  // Not supported: keep Chrome's default.
}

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
  browserInfo: () => browserInfo(navigator as unknown as NavigatorLike),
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
  if (change.url !== undefined || change.title !== undefined || change.status === 'complete')
    sendTabToAll();
});
chrome.windows.onFocusChanged.addListener(() => sendTabToAll());

/**
 * Host access for the tab's origin, needed to script the page (Solo scans, the overlay). localhost is
 * granted by host_permissions; other sites are granted when the panel asks on the Scan click
 * (permissions.request needs the user's gesture, so the service worker cannot ask itself). Local scans
 * do not need it: the bridge drives the tab through the debugger.
 */
async function hasHostAccess(url: string): Promise<boolean> {
  try {
    return await chrome.permissions.contains({ origins: [originPattern(url)] });
  } catch {
    return false;
  }
}

function originOf(url: string): string {
  return new URL(url).origin;
}

// Scan events are tagged with the tab they are for, so a panel showing another tab ignores them.
async function scan(tabId: number, interactive: boolean): Promise<void> {
  const tab = await getTab(tabId);
  if (!tab) {
    broadcast({ type: 'scan-error', message: 'That tab is no longer open.', tabId });
    return;
  }
  if (!isScannableUrl(tab.url)) {
    broadcast({ type: 'scan-error', message: UNSCANNABLE_MESSAGE, tabId });
    return;
  }
  if (bridge.state === 'ready') {
    // Security model item 6: interactive engines only after the per-origin opt-in stored here, whatever
    // the panel asked for. The opted-in origin goes with the scan, and the bridge checks it against the
    // tab's origin again when the scan starts (the tab may navigate in between).
    const allowInteractive = interactive && (await isInteractiveAllowed(tab.url, storage));
    if (interactive && !allowInteractive) {
      broadcast({
        type: 'scan-progress',
        message: 'Interactive checks are off for this site. Running the other checks.',
        tabId,
      });
    }
    bridge.scan(tab, allowInteractive ? originOf(tab.url) : undefined);
    return;
  }

  if (!(await hasHostAccess(tab.url))) {
    broadcast({
      type: 'scan-error',
      message: `Clear A11Y needs access to ${originOf(tab.url)} to check it. Choose Scan this page again and allow access.`,
      tabId,
    });
    return;
  }
  broadcast({ type: 'scan-progress', message: 'Checking this page in the extension.', tabId });
  try {
    const result = await runSoloScan(tab, scripting, { version: extensionVersion });
    broadcast({ type: 'scan-result', result, tabId });
  } catch (error) {
    broadcast({ type: 'scan-error', message: errorMessage(error), tabId });
  }
}

/**
 * Draws (or clears) the overlay on a tab, which needs host access to script it. Without access, drawing
 * reports a friendly error and clearing does nothing (nothing can have been drawn).
 */
async function overlay(
  panel: PanelConnection,
  tabId: number,
  draw: () => Promise<string | undefined>,
  { clearing = false } = {},
): Promise<void> {
  const tab = await getTab(tabId);
  if (!tab || !isScannableUrl(tab.url)) {
    if (!clearing) {
      const message = tab
        ? "That page can't be checked by extensions. Go back to the scanned page or scan again."
        : 'That page is no longer open. Scan again.';
      post(panel, { type: 'overlay-error', message });
    }
    return;
  }
  if (!(await hasHostAccess(tab.url))) {
    if (!clearing) {
      post(panel, {
        type: 'overlay-error',
        message: `Clear A11Y needs access to ${originOf(tab.url)} to show this on the page. Choose Scan this page again and allow access.`,
      });
    }
    return;
  }
  try {
    // A drawing can succeed with something to say (for example focus stops that are gone).
    const note = await draw();
    if (note) post(panel, { type: 'overlay-error', message: note });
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
      await overlay(panel, request.tabId, async () => {
        await showHighlight(request.tabId, request.selector, request.label, scripting);
        return undefined;
      });
      break;
    case 'focus-path':
      await overlay(panel, request.tabId, async () => {
        const { missing } = await showFocusPath(request.tabId, request.stops, scripting);
        return missing > 0 ? missingStopsMessage(missing) : undefined;
      });
      break;
    case 'clear-overlay':
      await overlay(
        panel,
        request.tabId,
        async () => {
          await clearOverlay(request.tabId, scripting);
          return undefined;
        },
        { clearing: true },
      );
      break;
  }
}

/** Only the extension's own side panel may drive the service worker; content scripts carry a page URL. */
function isPanelSender(sender: chrome.runtime.MessageSender | undefined): boolean {
  return (
    sender?.id === chrome.runtime.id &&
    (sender.url ?? '').startsWith(chrome.runtime.getURL('panel.html'))
  );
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
    const request = message as unknown as PanelRequest;
    void handleRequest(panel, request).catch((error: unknown) => {
      post(panel, failureEvent(request, errorMessage(error), bridge.connectionEvent()));
      // Put the checkbox back to what is stored.
      if (request.type === 'set-interactive') void sendTab(panel).catch(() => undefined);
    });
  });
});
