import type { Finding } from '@clear-a11y/core';
import { explainRule, ruleDocUrl, scLabel, scRefs } from '@clear-a11y/knowledge/browser';
import { useEffect, useState } from 'preact/hooks';
import type { PanelRequest } from '../shared/messages.js';
import { agentPrompt, findingTitle, tierLabel } from './format.js';
import {
  OVERLAY_STALE_MESSAGE,
  overlayTarget,
  type PanelAction,
  type PanelState,
} from './store.js';

interface Props {
  finding: Finding;
  state: PanelState;
  dispatch: (a: PanelAction) => void;
  send: (r: PanelRequest) => void;
}

export function FindingDetail({ finding: f, state, dispatch, send }: Props) {
  const explanation = explainRule(f.ruleId);
  const refs = scRefs(f.wcag);
  // Draw on the tab the scan ran on, and only while it still shows the scanned page.
  const { tabId, stale } = overlayTarget(state);
  const [copied, setCopied] = useState('');
  useEffect(() => {
    setCopied('');
  }, [f.id]);

  const focusPath = f.evidence.focusPath;

  const overlay = (request: PanelRequest) => {
    setCopied('');
    dispatch({ type: 'clear-overlay-message' });
    send(request);
  };

  const copy = async () => {
    dispatch({ type: 'clear-overlay-message' });
    try {
      await navigator.clipboard.writeText(agentPrompt(f, explanation));
      setCopied('Copied. Paste it into your coding agent.');
    } catch {
      setCopied('Could not copy. Allow clipboard access for this panel and try again.');
    }
  };

  return (
    <article aria-labelledby="finding-title">
      <h3 id="finding-title">{findingTitle(f)}</h3>
      <p>{f.message}</p>
      <dl>
        <dt>Tier</dt>
        <dd>{tierLabel(f.tier)}</dd>
        <dt>Confidence</dt>
        <dd>{Math.round(f.confidence * 100)}%</dd>
        <dt>WCAG</dt>
        <dd>
          {refs.length > 0 ? (
            <ul class="plain">
              {refs.map((r) => (
                <li key={r.sc}>
                  <a href={r.understanding} target="_blank" rel="noreferrer">
                    {scLabel(r)}
                    <span class="visually-hidden"> (opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            'None'
          )}
        </dd>
        <dt>Engine</dt>
        <dd>{f.engine}</dd>
        <dt>Selector</dt>
        <dd>
          <code>{f.target.selector}</code>
        </dd>
        {f.source ? (
          <>
            <dt>Source</dt>
            <dd>
              <code>
                {f.source.file}:{f.source.line}
              </code>
            </dd>
          </>
        ) : null}
      </dl>

      {focusPath && focusPath.length > 0 ? (
        <>
          <h4>Focus path</h4>
          <ol>
            {focusPath.map((s) => (
              <li key={s.index}>
                <code>{s.selector}</code>
                {s.name ? ` "${s.name}"` : ''}
                {s.backward ? ' (focus jumped backward)' : ''}
              </li>
            ))}
          </ol>
        </>
      ) : null}
      {f.evidence.announcement ? (
        <>
          <h4>Announcement</h4>
          <p>{f.evidence.announcement}</p>
        </>
      ) : null}
      {f.evidence.html ? (
        <>
          <h4>HTML</h4>
          <pre tabIndex={0}>{f.evidence.html}</pre>
        </>
      ) : null}
      {f.evidence.axTree ? (
        <>
          <h4>Accessibility tree</h4>
          <pre tabIndex={0}>{f.evidence.axTree}</pre>
        </>
      ) : null}

      {f.fix ? (
        <>
          <h4>Suggested fix</h4>
          <p class="pre-wrap">{f.fix}</p>
        </>
      ) : null}
      {f.question ? (
        <>
          <h4>Question for you</h4>
          <p>{f.question}</p>
        </>
      ) : null}

      {explanation ? (
        <>
          <h4>What it checks</h4>
          <p class="pre-wrap">{explanation.whatItChecks}</p>
          <h4>How to fix</h4>
          <p class="pre-wrap">{explanation.howToFix}</p>
          <p>
            <a href={ruleDocUrl(f.ruleId)} target="_blank" rel="noreferrer">
              Rule page<span class="visually-hidden"> (opens in a new tab)</span>
            </a>
          </p>
        </>
      ) : null}

      <div class="row">
        <button
          type="button"
          disabled={tabId === undefined || stale}
          aria-describedby={stale ? 'overlay-stale' : undefined}
          onClick={() =>
            tabId !== undefined &&
            !stale &&
            overlay({
              type: 'highlight',
              tabId,
              selector: f.target.selector,
              label: findingTitle(f),
            })
          }
        >
          Show on page
        </button>
        {focusPath && focusPath.length > 0 ? (
          <button
            type="button"
            disabled={tabId === undefined || stale}
            aria-describedby={stale ? 'overlay-stale' : undefined}
            onClick={() =>
              tabId !== undefined &&
              !stale &&
              overlay({ type: 'focus-path', tabId, stops: focusPath })
            }
          >
            Show focus path
          </button>
        ) : null}
        <button
          type="button"
          disabled={tabId === undefined}
          onClick={() => tabId !== undefined && overlay({ type: 'clear-overlay', tabId })}
        >
          Clear overlay
        </button>
        <button type="button" onClick={() => void copy()}>
          Copy for my coding agent
        </button>
      </div>
      {stale ? (
        <p id="overlay-stale" class="muted">
          {OVERLAY_STALE_MESSAGE}
        </p>
      ) : null}
      <p role="status" class={state.overlayMessage ? 'error' : 'muted'}>
        {state.overlayMessage ?? copied}
      </p>
    </article>
  );
}
