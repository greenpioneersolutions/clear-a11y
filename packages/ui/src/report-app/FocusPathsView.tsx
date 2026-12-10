import { useState } from 'preact/hooks';
import { Pager } from '../components/Pager.js';
import { paginate } from '../findings/paging.js';
import { TIER_LABEL, type AppFinding } from '../types.js';
import { formatRoute } from './route.js';

export function FocusPathsView({ findings }: { findings: readonly AppFinding[] }) {
  const [page, setPage] = useState(1);
  const slice = paginate(findings, page, 20);
  return (
    <div class="ca-focus-paths">
      <h2 id="ca-fp-h">Focus paths ({findings.length})</h2>
      <p>
        These findings come with a diagram of the order keyboard focus moves in. Open one to see the
        diagram and the list of stops.
      </p>
      <ol class="ca-rows">
        {slice.items.map((f) => (
          <li key={f.n} class="ca-row">
            <a href={formatRoute({ view: 'findings', group: 'problem', key: f.ruleId, n: f.n })}>
              <span class="ca-row-title">{f.title}</span>
              <span class="ca-meta">
                {TIER_LABEL[f.tier]} · {f.pageLabel} · {f.state} · {f.viewport}
              </span>
            </a>
          </li>
        ))}
      </ol>
      <Pager
        slice={slice}
        noun="focus paths"
        empty="No findings in this report have a focus path."
        onPage={setPage}
      />
    </div>
  );
}
