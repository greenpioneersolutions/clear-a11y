/**
 * Browser-side stand-in for the extension's service worker, for scanning the built panel as a plain
 * web page (test/panel-dogfood.integration.test.ts). The panel talks to the service worker only
 * through `chrome.runtime.connect` and asks for host access with `chrome.permissions.request`, so
 * this defines just those two.
 *
 * On the panel's `init` it replays the messages for the state named by `?state=` from
 * `window.__clearA11yPanelStates`. The engines reload the page between probes; every load replays
 * the same messages, so each reload comes back in the same state. Requests the engines cause by
 * clicking (Scan, Disconnect, Show on page) are ignored: they change this page only.
 */
import type { PanelAction } from '../../src/panel/store.js';
import type { PanelRequest } from '../../src/shared/messages.js';

export type PanelStates = Record<string, PanelAction[]>;

interface TestWindow {
  chrome: unknown;
  __clearA11yPanelStates: PanelStates;
  /** Set once the state's messages are delivered and the panel has had two frames to render. */
  __clearA11yPanelReady?: boolean;
}

type Listener<T extends unknown[]> = (...args: T) => void;

const w = window as unknown as TestWindow;
const stateName = new URLSearchParams(location.search).get('state') ?? '';
const messages = w.__clearA11yPanelStates[stateName];
if (!messages) throw new Error(`No panel state named "${stateName}"`);

function connect() {
  const onMessage: Listener<[PanelAction]>[] = [];
  return {
    name: 'panel',
    onMessage: { addListener: (l: Listener<[PanelAction]>) => onMessage.push(l) },
    onDisconnect: { addListener: () => undefined },
    disconnect: () => undefined,
    postMessage(request: PanelRequest) {
      if (request.type !== 'init') return;
      // Like the real port, deliver after postMessage returns. The list may hold panel-local
      // actions (`scan-started`, `select`) too: the panel passes every message to its reducer.
      setTimeout(() => {
        for (const m of messages ?? []) for (const l of onMessage) l(m);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            w.__clearA11yPanelReady = true;
          }),
        );
      }, 0);
    },
  };
}

w.chrome = {
  runtime: { connect },
  permissions: { request: () => Promise.resolve(true) },
};
