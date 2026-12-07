import type { PanelRequest } from '../shared/messages.js';
import { isScannableUrl, originPattern } from '../shared/urls.js';
import { statusText } from './format.js';
import { RESTART_RETRY_MESSAGE, type PanelAction, type PanelState } from './store.js';

export const HOST_ACCESS_NOTICE =
  'Clear A11Y needs access to this site to check it. Choose Scan this page again and allow access.';
export const INTERACTIVE_OFF_NOTICE = 'Interactive checks stay off for this site.';

/**
 * Asks for host access to the page's origin. Must be the first await in a click handler: Chrome only
 * shows the prompt during the user's gesture. It resolves true without a prompt when access is already
 * granted (including the manifest's localhost grants).
 */
async function requestHostAccess(url: string): Promise<boolean> {
  try {
    return await chrome.permissions.request({ origins: [originPattern(url)] });
  } catch {
    return false;
  }
}

interface Props {
  state: PanelState;
  dispatch: (a: PanelAction) => void;
  send: (r: PanelRequest) => void;
}

export function ScanBar({ state, dispatch, send }: Props) {
  const { tab } = state;
  const running = state.scan.status === 'running';
  const canScan = isScannableUrl(tab?.url);
  // Notices that report a failure look like an error too.
  const failed =
    state.scan.status === 'error' ||
    state.notice === HOST_ACCESS_NOTICE ||
    state.notice === RESTART_RETRY_MESSAGE;
  const disabled = running || !canScan;
  const reason = running
    ? 'A scan is running.'
    : !tab
      ? 'There is no page to scan.'
      : !canScan
        ? 'Chrome does not let extensions scan this kind of page. Open a web page (http or https).'
        : '';

  const onScan = async () => {
    if (!tab || !isScannableUrl(tab.url)) return;
    // Solo scans and the overlay script the page, so they need host access. Ask now, inside the click.
    if (!(await requestHostAccess(tab.url))) {
      dispatch({ type: 'notice', message: HOST_ACCESS_NOTICE });
      return;
    }
    dispatch({ type: 'scan-started' });
    send({
      type: 'scan',
      tabId: tab.id,
      interactive: state.mode === 'local' && state.interactiveAllowed,
    });
  };

  const onInteractive = async (input: HTMLInputElement) => {
    const checked = input.checked;
    if (!tab || !isScannableUrl(tab.url)) {
      input.checked = state.interactiveAllowed;
      return;
    }
    if (checked && !(await requestHostAccess(tab.url))) {
      // Undo the click by hand. Preact re-syncs `checked` on the next render, but nothing re-renders here.
      input.checked = state.interactiveAllowed;
      dispatch({ type: 'notice', message: INTERACTIVE_OFF_NOTICE });
      return;
    }
    send({ type: 'set-interactive', origin: new URL(tab.url).origin, allowed: checked });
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
          onClick={() => void onScan()}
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
            onChange={(e) => void onInteractive(e.currentTarget)}
          />
          <label for="interactive">Interactive checks on this site</label>
          <p id="interactive-help" class="muted">
            Opens menus and dialogs, presses keys and submits forms in a separate browser signed in
            as you. Only on sites you trust.
          </p>
        </div>
      ) : null}
      <p role="status" class={failed ? 'error' : undefined}>
        {statusText(state)}
      </p>
    </div>
  );
}
