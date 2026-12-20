import { useState } from 'preact/hooks';
import { Pager } from '../components/Pager.js';
import { paginate } from '../findings/paging.js';
import { TIER_LABEL, type AppFinding } from '../types.js';
import { formatRoute } from './route.js';

interface EvidenceListProps {
  findings: readonly AppFinding[];
  /** Id of the view's h2, which the app focuses when the view opens. */
  headingId: string;
  title: string;
  intro: string;
  noun: string;
  empty: string;
}

/** A paged list of the findings that carry one kind of evidence, each opening its finding. */
function EvidenceList({ findings, headingId, title, intro, noun, empty }: EvidenceListProps) {
  const [page, setPage] = useState(1);
  const slice = paginate(findings, page, 20);
  return (
    <div class="ca-focus-paths">
      <h2 id={headingId}>
        {title} ({findings.length})
      </h2>
      <p>{intro}</p>
      {/* The link is named by the finding's title and number only, short and unique; where it
          is (tier, page, state, viewport) is plain text after it, not part of every link's name. */}
      <ol class="ca-rows">
        {slice.items.map((f) => (
          <li key={f.n} class="ca-ev-row">
            <a href={formatRoute({ view: 'findings', group: 'problem', key: f.ruleId, n: f.n })}>
              {f.title} (finding {f.n})
            </a>
            <span class="ca-meta">
              {TIER_LABEL[f.tier]} · {f.pageLabel} · {f.state} · {f.viewport}
            </span>
          </li>
        ))}
      </ol>
      <Pager slice={slice} noun={noun} empty={empty} onPage={setPage} />
    </div>
  );
}

export function FocusPathsView({ findings }: { findings: readonly AppFinding[] }) {
  return (
    <EvidenceList
      findings={findings}
      headingId="ca-fp-h"
      title="Focus paths"
      intro="These findings come with a diagram of the order keyboard focus moves in. Open one to see the diagram and the list of stops."
      noun="focus paths"
      empty="No findings in this report have a focus path."
    />
  );
}

/** 1.3.2 findings that show the reading order next to the on-screen order (#199 item 6). */
export function ReadingOrderView({ findings }: { findings: readonly AppFinding[] }) {
  return (
    <EvidenceList
      findings={findings}
      headingId="ca-ro-h"
      title="Reading order"
      intro="These findings show the order a screen reader reads content next to the order the page shows it. Open one to compare the two lists side by side; each item says where it sits in the other order."
      noun="reading order comparisons"
      empty="No findings in this report compare a reading order."
    />
  );
}
