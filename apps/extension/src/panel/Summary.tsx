import { TIERS, type Tier } from '@clear-a11y/core';
import { tierCounts, tierLabel } from './format.js';
import type { PanelAction, PanelState } from './store.js';

export function Summary({
  state,
  dispatch,
}: {
  state: PanelState;
  dispatch: (a: PanelAction) => void;
}) {
  const findings = state.scan.result?.findings ?? [];
  const counts = tierCounts(findings);
  const options: { value: Tier | 'all'; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: findings.length },
    ...TIERS.map((t) => ({ value: t, label: tierLabel(t), count: counts[t] })),
  ];
  return (
    <fieldset class="filter">
      <legend>Show</legend>
      {options.map((o) => (
        <label key={o.value} class="radio">
          <input
            type="radio"
            name="tier-filter"
            value={o.value}
            checked={state.tierFilter === o.value}
            onChange={() => dispatch({ type: 'filter', tier: o.value })}
          />{' '}
          {o.label} ({o.count})
        </label>
      ))}
    </fieldset>
  );
}
