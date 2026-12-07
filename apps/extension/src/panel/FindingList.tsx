import { findingTitle, tierLabel } from './format.js';
import { visibleFindings, type PanelAction, type PanelState } from './store.js';

export function FindingList({
  state,
  dispatch,
}: {
  state: PanelState;
  dispatch: (a: PanelAction) => void;
}) {
  const findings = visibleFindings(state);
  if (findings.length === 0) {
    return <p class="muted">No findings in this view.</p>;
  }
  return (
    <ul class="findings">
      {findings.map((f) => (
        <li key={f.id}>
          <button
            type="button"
            class="finding"
            aria-current={f.id === state.selectedId ? 'true' : undefined}
            onClick={() => dispatch({ type: 'select', id: f.id })}
          >
            <span class={`tier tier-${f.tier}`}>{tierLabel(f.tier)}</span>
            <span class="title">{findingTitle(f)}</span>
            <span class="meta">
              {f.wcag.length > 0 ? `WCAG ${f.wcag.join(', ')}` : 'No WCAG criterion'}
              {' · '}
              <code>{f.target.selector}</code>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
