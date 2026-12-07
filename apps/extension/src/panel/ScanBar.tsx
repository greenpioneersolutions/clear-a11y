import type { PanelRequest } from '../shared/messages.js';
import { summaryText } from './format.js';
import type { PanelAction, PanelState } from './store.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function scannable(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** What the live region says. */
export function statusText(state: PanelState): string {
  const { status, progress, error, result } = state.scan;
  if (status === 'running') return progress ?? 'Scanning.';
  if (status === 'error') return error ?? 'The scan failed.';
  if (status === 'done' && result) {
    const text = summaryText(result.findings);
    return progress ? `${text}. ${progress}` : `${text}.`;
  }
  return '';
}

interface Props {
  state: PanelState;
  dispatch: (a: PanelAction) => void;
  send: (r: PanelRequest) => void;
}

export function ScanBar({ state, dispatch, send }: Props) {
  const { tab } = state;
  const running = state.scan.status === 'running';
  const canScan = Boolean(tab) && scannable(tab?.url);
  const disabled = running || !canScan;
  const reason = running
    ? 'A scan is running.'
    : !tab
      ? 'There is no page to scan.'
      : !canScan
        ? 'Chrome does not let extensions scan this kind of page. Open a web page (http or https).'
        : '';

  const onScan = () => {
    if (!tab) return;
    dispatch({ type: 'scan-started' });
    send({ type: 'scan', tabId: tab.id, interactive: state.mode === 'local' && state.interactiveAllowed });
  };

  const onInteractive = async (checked: boolean) => {
    if (!tab || !scannable(tab.url)) return;
    const url = new URL(tab.url);
    if (checked && !LOCAL_HOSTS.has(url.hostname)) {
      const granted = await chrome.permissions.request({ origins: [`${url.origin}/*`] });
      if (!granted) return;
    }
    send({ type: 'set-interactive', origin: url.origin, allowed: checked });
  };

  return (
    <div>
      {tab ? (
        <p>
          <strong>{tab.title || 'Untitled page'}</strong>
          <br />
          <span class="url">{tab.url}</span>
        </p>
      ) : (
        <p class="muted">No page is open in this window.</p>
      )}
      <p>
        <button
          type="button"
          class="primary"
          disabled={disabled}
          aria-describedby={reason ? 'scan-reason' : undefined}
          onClick={onScan}
        >
          Scan this page
        </button>
      </p>
      {reason ? (
        <p id="scan-reason" class="muted">
          {reason}
        </p>
      ) : null}
      {state.mode === 'local' && state.connection === 'ready' && canScan ? (
        <div class="check">
          <input
            id="interactive"
            type="checkbox"
            checked={state.interactiveAllowed}
            aria-describedby="interactive-help"
            onChange={(e) => void onInteractive(e.currentTarget.checked)}
          />
          <label for="interactive">Interactive checks on this site</label>
          <p id="interactive-help" class="muted">
            Opens menus and dialogs, presses keys and submits forms in a separate browser signed in as you. Only on
            sites you trust.
          </p>
        </div>
      ) : null}
      <p role="status" class={state.scan.status === 'error' ? 'error' : undefined}>
        {statusText(state)}
      </p>
    </div>
  );
}
