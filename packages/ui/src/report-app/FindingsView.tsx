import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Mount } from '../components/Mount.js';
import { Pager } from '../components/Pager.js';
import {
  filterByTier,
  GROUP_CHOOSE,
  GROUP_LABEL,
  GROUP_NOUN,
  GROUP_PLURAL,
  groupFindings,
  type FindingGroup,
} from '../findings/group.js';
import { pageOf, paginate } from '../findings/paging.js';
import {
  TIER_LABEL,
  TIERS,
  type AppFinding,
  type GroupBy,
  type ReportAppData,
  type Tier,
} from '../types.js';
import { formatRoute, type Route } from './route.js';

const PAGE_SIZE = 20;
const GROUPS: readonly GroupBy[] = ['problem', 'page', 'wcag'];
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

export interface FindingsViewProps {
  data: ReportAppData;
  articles: ReadonlyMap<number, Element>;
  route: Route;
  group: GroupBy;
  tier: Tier | 'all';
  onGroup(group: GroupBy): void;
  onTier(tier: Tier | 'all'): void;
  go(href: string, focus?: boolean): void;
}

function meta(g: FindingGroup, by: GroupBy): string {
  return `${TIER_LABEL[g.tier]} · ${count(g.items.length, 'finding')}${by !== 'page' ? ` · ${count(g.pages, 'page')}` : ''}`;
}

export function FindingsView(props: FindingsViewProps) {
  const { data, articles, route, group, tier, onGroup, onTier, go } = props;
  const groups = useMemo(
    () => groupFindings(filterByTier(data.findings, tier), group, data.sc),
    [data, group, tier],
  );
  const selected =
    route.key !== undefined
      ? groups.find((g) => g.key === route.key)
      : route.n !== undefined
        ? groups.find((g) => g.items.includes(route.n as number))
        : undefined;
  // The group whose detail "Back to the list" closed: its page shows and its row takes focus.
  const [returnKey, setReturnKey] = useState<string | undefined>(undefined);
  const focusReturn = useRef(false);
  const returnRow = useRef<HTMLAnchorElement>(null);
  // Regrouping or choosing a tier changes the count in the list's heading ("Pages (3)"), away
  // from the control: a status message (WCAG 4.1.3). It is said through a polite region that is
  // on the page from the start, and only after the user changes something, not on load.
  const [said, setSaid] = useState('');
  const changed = useRef(false);
  useEffect(() => {
    if (!changed.current) {
      changed.current = true;
      return;
    }
    setSaid(`${GROUP_PLURAL[group]}: ${groups.length}`);
  }, [group, tier]);
  const anchorKey = selected?.key ?? returnKey;
  const anchorIndex = anchorKey === undefined ? -1 : groups.findIndex((g) => g.key === anchorKey);
  // The page is worked out while rendering, not in an effect, so the wrong page never shows
  // first. A page the user picks holds until the grouping, the tier or the anchor group changes.
  const context = JSON.stringify([group, tier, anchorKey ?? null]);
  const [picked, setPicked] = useState<{ context: string; page: number } | null>(null);
  const page =
    picked?.context === context
      ? picked.page
      : anchorIndex >= 0
        ? pageOf(anchorIndex, PAGE_SIZE)
        : 1;
  const slice = paginate(groups, page, PAGE_SIZE);
  const back = (key: string) => {
    setReturnKey(key);
    focusReturn.current = true;
    go(formatRoute({ view: 'findings', group }), false);
  };
  // Runs before the app's own focus effect, which `go(..., false)` tells to stay put.
  useLayoutEffect(() => {
    if (!focusReturn.current || selected) return;
    focusReturn.current = false;
    returnRow.current?.focus();
  });

  return (
    <div class="ca-findings">
      <h2 id="ca-findings-h">Findings</h2>
      <div class="ca-controls">
        <fieldset>
          <legend>Group by</legend>
          <div class="ca-seg">
            {GROUPS.map((g) => (
              <label key={g}>
                <input
                  type="radio"
                  name="ca-group"
                  value={g}
                  checked={group === g}
                  onChange={() => onGroup(g)}
                />{' '}
                {GROUP_LABEL[g]}
              </label>
            ))}
          </div>
        </fieldset>
        <div class="field">
          <label for="ca-tier">Tier</label>
          <select
            id="ca-tier"
            value={tier}
            onChange={(e) => onTier((e.currentTarget as HTMLSelectElement).value as Tier | 'all')}
          >
            <option value="all">All tiers</option>
            {TIERS.map((t) => (
              <option key={t} value={t}>
                {TIER_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p role="status" aria-atomic="true" class="visually-hidden">
        {said}
      </p>
      <div class="ca-panes" data-detail={selected ? 'true' : 'false'}>
        <section class="ca-list" aria-labelledby="ca-list-h">
          <h3 id="ca-list-h">
            {GROUP_PLURAL[group]} ({groups.length})
          </h3>
          {groups.length === 0 ? null : (
            <ol class="ca-rows">
              {slice.items.map((g) => (
                <li key={g.key} class="ca-row">
                  <a
                    href={formatRoute({ view: 'findings', group, key: g.key })}
                    aria-current={g.key === selected?.key ? 'true' : undefined}
                    ref={!selected && g.key === returnKey ? returnRow : undefined}
                  >
                    <span class="ca-row-title">{g.label}</span>
                    <span class="ca-meta">{meta(g, group)}</span>
                  </a>
                </li>
              ))}
            </ol>
          )}
          <Pager
            slice={slice}
            noun={GROUP_NOUN[group]}
            empty={tier === 'all' ? 'No findings in this report.' : 'No findings in this tier.'}
            onPage={(p) => setPicked({ context, page: p })}
          />
        </section>
        <section class="ca-detail" aria-labelledby={selected ? 'ca-detail-h' : 'ca-detail-empty-h'}>
          {selected ? (
            <GroupDetail
              group={selected}
              by={group}
              findings={data.findings}
              articles={articles}
              n={route.n}
              go={go}
              onBack={back}
            />
          ) : groups.length === 0 ? (
            <>
              <h3 id="ca-detail-empty-h">Nothing to show</h3>
              <p>
                {tier === 'all'
                  ? 'This report has no findings.'
                  : 'No findings in this tier. Choose “All tiers” to see the rest.'}
              </p>
            </>
          ) : (
            <>
              <h3 id="ca-detail-empty-h">{GROUP_CHOOSE[group]}</h3>
              <p>Pick one from the list to see how to fix it and step through each instance.</p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

interface GroupDetailProps {
  group: FindingGroup;
  by: GroupBy;
  findings: readonly AppFinding[];
  articles: ReadonlyMap<number, Element>;
  n: number | undefined;
  go(href: string, focus?: boolean): void;
  /** Closes the detail and returns to this group's row in the list. */
  onBack(key: string): void;
}

function GroupDetail({ group: g, by, findings, articles, n, go, onBack }: GroupDetailProps) {
  const current = n !== undefined && g.items.includes(n) ? n : (g.items[0] as number);
  const index = g.items.indexOf(current);
  const finding = findings[current - 1] as AppFinding;
  const sources = g.items.map((i) => findings[i - 1]?.source);
  const shared = sources.every((s) => s && s === sources[0]) ? sources[0] : undefined;
  const article = articles.get(current);
  const step = (to: number) =>
    go(formatRoute({ view: 'findings', group: by, key: g.key, n: g.items[to] }), false);
  const atStart = index <= 0;
  const atEnd = index >= g.items.length - 1;

  return (
    <>
      <button type="button" class="ca-back" onClick={() => onBack(g.key)}>
        Back to the list
      </button>
      <h3 id="ca-detail-h">{g.label}</h3>
      <p class="ca-meta">{meta(g, by)}</p>
      {by === 'problem' && finding.fix ? (
        <div class="ca-fix">
          <h4>How to fix</h4>
          <p>{finding.fix}</p>
          {shared ? (
            <p>
              Every instance comes from <code>{shared}</code>, so one change there may fix them all.
            </p>
          ) : null}
        </div>
      ) : null}
      {g.items.length > 1 ? (
        <div class="ca-stepper">
          <button
            type="button"
            aria-disabled={atStart ? 'true' : undefined}
            onClick={() => {
              if (!atStart) step(index - 1);
            }}
          >
            Previous instance
          </button>
          <p role="status">
            Instance {index + 1} of {g.items.length}
          </p>
          <button
            type="button"
            aria-disabled={atEnd ? 'true' : undefined}
            onClick={() => {
              if (!atEnd) step(index + 1);
            }}
          >
            Next instance
          </button>
        </div>
      ) : null}
      {article ? <Mount node={article} /> : <p>This finding is missing from the report.</p>}
    </>
  );
}
