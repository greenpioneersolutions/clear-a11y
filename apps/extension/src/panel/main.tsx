import { render } from 'preact';
import { useCallback, useEffect, useReducer, useRef } from 'preact/hooks';
import type { PanelEvent, PanelRequest } from '../shared/messages.js';
import { App } from './App.js';
import { initialState, portLostAction, reducer, sendFailedAction } from './store.js';

function tabIdFromUrl(): number | undefined {
  const raw = new URLSearchParams(location.search).get('tabId');
  if (raw === null) return undefined;
  const id = Number(raw);
  return Number.isInteger(id) ? id : undefined;
}

function Root() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const portRef = useRef<chrome.runtime.Port | undefined>(undefined);
  const connectRef = useRef<(() => chrome.runtime.Port | undefined) | undefined>(undefined);
  // The disconnect listener outlives renders: it reads the latest state through this ref.
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = (): chrome.runtime.Port | undefined => {
      if (retry) {
        clearTimeout(retry);
        retry = undefined;
      }
      let port: chrome.runtime.Port;
      try {
        port = chrome.runtime.connect({ name: 'panel' });
      } catch {
        // The extension context is gone (for example the extension was reloaded).
        return undefined;
      }
      portRef.current = port;
      port.onMessage.addListener((event: PanelEvent) => dispatch(event));
      port.onDisconnect.addListener(() => {
        // Already replaced by a newer port (send reconnected): nothing to do.
        if (closed || portRef.current !== port) return;
        portRef.current = undefined;
        // The service worker restarted: a scan it was running will never report back.
        const lost = portLostAction(stateRef.current);
        if (lost) dispatch(lost);
        // Reconnect, so tab and connection updates keep coming.
        retry = setTimeout(connect, 500);
      });
      const tabId = tabIdFromUrl();
      port.postMessage(tabId === undefined ? { type: 'init' } : { type: 'init', tabId });
      return port;
    };
    connectRef.current = connect;
    connect();
    return () => {
      closed = true;
      connectRef.current = undefined;
      if (retry) clearTimeout(retry);
      portRef.current?.disconnect();
    };
  }, []);

  const send = useCallback((request: PanelRequest) => {
    const trySend = (port: chrome.runtime.Port | undefined): boolean => {
      if (!port) return false;
      try {
        port.postMessage(request);
        return true;
      } catch {
        return false;
      }
    };
    if (trySend(portRef.current)) return;
    // No port, or a dead one (the service worker restarted and the retry has not run yet): reconnect
    // now and send on the new port.
    portRef.current = undefined;
    // The old port was dead: a scan it was running will never report back.
    const lost = portLostAction(stateRef.current);
    if (lost) dispatch(lost);
    if (trySend(connectRef.current?.())) return;
    dispatch(sendFailedAction(request));
  }, []);

  return <App state={state} dispatch={dispatch} send={send} />;
}

const root = document.getElementById('app');
if (root) render(<Root />, root);
