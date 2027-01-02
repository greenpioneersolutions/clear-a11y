import { useEffect, useRef } from 'preact/hooks';
import type { PanelRequest } from '../shared/messages.js';
import { ConnectionBar } from './ConnectionBar.js';
import { FindingDetail } from './FindingDetail.js';
import { FindingList } from './FindingList.js';
import { PairForm } from './PairForm.js';
import { ScanBar } from './ScanBar.js';
import { Summary } from './Summary.js';
import { downloadName } from './format.js';
import { selectedFinding, type PanelAction, type PanelState } from './store.js';

/** The project website (#230). */
const WEBSITE_URL = 'https://greenpioneersolutions.github.io/clear-a11y/';

export interface AppProps {
  state: PanelState;
  dispatch: (action: PanelAction) => void;
  send: (request: PanelRequest) => void;
}

function download(name: string, type: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  // Revoke later: revoking at once can cancel the download before the browser starts it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function App({ state, dispatch, send }: AppProps) {
  const { result, html, savedTo } = state.scan;
  const finding = selectedFinding(state);
  const detailHeading = useRef<HTMLHeadingElement>(null);

  // When a finding is chosen, move focus to the Details heading so keyboard and screen reader
  // users land on it.
  useEffect(() => {
    if (state.selectedId !== undefined) detailHeading.current?.focus();
  }, [state.selectedId]);

  return (
    <main>
      <h1>Clear A11Y</h1>
      <section aria-labelledby="engine-h" class="card">
        <h2 id="engine-h">Engine</h2>
        <ConnectionBar state={state} send={send} />
        {state.connection === 'pair-required' ? <PairForm state={state} send={send} /> : null}
      </section>
      <section aria-labelledby="page-h" class="card">
        <h2 id="page-h">This page</h2>
        <ScanBar state={state} dispatch={dispatch} send={send} />
      </section>
      <section aria-labelledby="results-h" class="card">
        <h2 id="results-h">Results</h2>
        {result ? (
          <>
            <Summary state={state} dispatch={dispatch} />
            <FindingList state={state} dispatch={dispatch} />
            <div class="row">
              <button
                type="button"
                onClick={() =>
                  download(
                    downloadName(result, 'json'),
                    'application/json',
                    JSON.stringify(result, null, 2),
                  )
                }
              >
                Download report (JSON)
              </button>
              {html ? (
                <button
                  type="button"
                  onClick={() => download(downloadName(result, 'html'), 'text/html', html)}
                >
                  Download report (HTML)
                </button>
              ) : null}
            </div>
            {savedTo ? (
              <p class="muted">
                Saved to <code>{savedTo}</code> for <code>clear-a11y review</code>,{' '}
                <code>retest</code>, <code>issues</code> and <code>fix</code>.
              </p>
            ) : null}
          </>
        ) : (
          <p class="muted">No results yet. Scan this page to see them here.</p>
        )}
      </section>
      <section aria-labelledby="details-h" class="card">
        <h2 id="details-h" ref={detailHeading} tabIndex={-1}>
          Details
        </h2>
        {finding ? (
          <FindingDetail finding={finding} state={state} dispatch={dispatch} send={send} />
        ) : (
          <p class="muted">Select a finding to see the details and how to fix it.</p>
        )}
      </section>
      <p class="muted">
        {/* A new tab: a plain link would replace this side panel. */}
        <a href={WEBSITE_URL} target="_blank" rel="noopener noreferrer">
          Learn more about Clear A11Y on its website (opens in a new tab)
        </a>
      </p>
    </main>
  );
}
