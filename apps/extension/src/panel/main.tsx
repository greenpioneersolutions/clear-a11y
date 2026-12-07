import { render } from 'preact';
import { useCallback, useEffect, useReducer, useRef } from 'preact/hooks';
import type { PanelEvent, PanelRequest } from '../shared/messages.js';
import { App } from './App.js';
import { initialState, reducer } from './store.js';

function tabIdFromUrl(): number | undefined {
  const raw = new URLSearchParams(location.search).get('tabId');
  if (raw === null) return undefined;
  const id = Number(raw);
  return Number.isInteger(id) ? id : undefined;
}

function Root() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const portRef = useRef<chrome.runtime.Port | undefined>(undefined);

  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      const port = chrome.runtime.connect({ name: 'panel' });
      portRef.current = port;
      port.onMessage.addListener((event: PanelEvent) => dispatch(event));
      port.onDisconnect.addListener(() => {
        portRef.current = undefined;
        // The browser can stop and restart the service worker: reconnect.
        if (!closed) retry = setTimeout(connect, 500);
      });
      const tabId = tabIdFromUrl();
      port.postMessage(tabId === undefined ? { type: 'init' } : { type: 'init', tabId });
    };
    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      portRef.current?.disconnect();
    };
  }, []);

  const send = useCallback((request: PanelRequest) => {
    portRef.current?.postMessage(request);
  }, []);

  return <App state={state} dispatch={dispatch} send={send} />;
}

const root = document.getElementById('app');
if (root) render(<Root />, root);
