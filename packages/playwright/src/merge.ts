import {
  incompletePagesField,
  tierAtLeast,
  type IncompletePage,
  type OptInFamily,
  type Finding,
  type PassRecord,
  type ResolvedFinding,
  type ScanError,
  type ScannedPage,
  type Tier,
} from '@clear-a11y/core';
import {
  finalizeFindings,
  incomingLinkTitlePass,
  incompleteFamiliesField,
  linkDestinationPass,
  repeatedBlockPass,
  siteTitlePass,
  type PageControlNames,
  type PageLinksView,
  type PageTitleView,
} from '@clear-a11y/runner';

/** Attachment name that carries a test's scans from the worker to the reporter. */
export const ATTACHMENT_NAME = 'clear-a11y-scan';
export const ATTACHMENT_CONTENT_TYPE = 'application/json';
export const PAYLOAD_VERSION = 1 as const;

/** What one test scanned. Serialized as JSON into the `clear-a11y-scan` attachment. */
export interface ScanPayload {
  version: typeof PAYLOAD_VERSION;
  findings: Finding[];
  pages: ScannedPage[];
  errors: ScanError[];
  resolved: ResolvedFinding[];
  checked: PassRecord[];
  /** Ids of findings the baseline already had (reported, but they do not fail tests). */
  known: string[];
  /** Page views an engine did not finish (`ScanResult.incompletePages`). Absent in older attachments. */
  incompletePages?: IncompletePage[];
  /** Opt-in families that were on but did not finish (`ScanResult.incompleteFamilies`). Absent in older attachments. */
  incompleteFamilies?: OptInFamily[];
  /**
   * The title, main heading and a content hash of each page view the test went through, in order
   * (2.4.2). The reporter compares them across every test (`siteTitlePass`). Absent when engine-at
   * was not part of the scans, and in older attachments.
   */
  titleViews?: PageTitleView[];
  /**
   * The links each page in `titleViews` shows, with their text, read once per page (2.4.2, #203).
   * The reporter gives each page the text of links on the other pages of the run that point at
   * it, as evidence for its title (`incomingLinkTitlePass`). Absent with `titleViews`, and in older
   * attachments.
   */
  pageLinks?: PageLinksView[];
  /**
   * The names of the links and controls of each page the test scanned with engine-keyboard, read
   * once per page on the interactive scan's fresh load (2.4.1, #206). The reporter compares each
   * `keyboard/skip-link-missing` block with every test's pages (`repeatedBlockPass`). Absent
   * without interactive keyboard scans, and in older attachments.
   */
  controlNames?: PageControlNames[];
  /** Screenshot crops by report-relative path (`artifacts/<name>.png`), base64. */
  artifacts: Record<string, string>;
}

export const emptyPayload = (): ScanPayload => ({
  version: PAYLOAD_VERSION,
  findings: [],
  pages: [],
  errors: [],
  resolved: [],
  checked: [],
  known: [],
  artifacts: {},
});

const pageKey = (p: Pick<ScannedPage, 'url' | 'viewport'>) => `${p.viewport} ${p.url}`;

/** Merges pages by URL and viewport, keeping every state any scan saw. */
export function mergePages(pages: readonly ScannedPage[]): ScannedPage[] {
  const byKey = new Map<string, ScannedPage>();
  for (const p of pages) {
    const seen = byKey.get(pageKey(p));
    if (!seen) {
      byKey.set(pageKey(p), { ...p, states: [...p.states] });
      continue;
    }
    for (const s of p.states) if (!seen.states.includes(s)) seen.states.push(s);
    if (!seen.title && p.title) seen.title = p.title;
    // A page that loaded once was scanned; keep an error only if every scan failed.
    if (seen.error && !p.error) delete seen.error;
  }
  return [...byKey.values()];
}

const compare = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);

const uniqueBy = <T>(items: readonly T[], key: (item: T) => string): T[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/**
 * Items sorted by `key`, and items with the same key by their JSON, so tests that finished in any
 * order give one order. Pure.
 */
function sortedBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  return [...items].sort(
    (x, y) => compare(key(x), key(y)) || compare(JSON.stringify(x), JSON.stringify(y)),
  );
}

/**
 * Merges the scans of many tests into one: findings deduplicated by their stable id (the copy
 * with the highest confidence wins, as in a CLI scan), pages merged by URL and viewport, errors, resolved findings and checked records
 * deduplicated. Then the site passes a multi-page `clear-a11y scan` runs after its last page, in
 * the same order, over every test's pages:
 *
 * 1. With title views, the titles of every test's pages are compared (`siteTitlePass`), and the
 *    text of links on the pages of every test that point at a page is evidence for its title
 *    (`incomingLinkTitlePass`).
 * 2. With control names, each `keyboard/skip-link-missing` question's block is compared with
 *    every test's pages: raised to `likely` when it repeats, settled when it is on none of the
 *    other pages of the site (`repeatedBlockPass`, ADR 0003 Amendment 3).
 * 3. With title views, link findings get the destinations the tests visited, and same-name link
 *    questions whose links open one page are settled (`linkDestinationPass`, ADR 0003 Amendment 4).
 *
 * Tests finish in any order, so findings, views and resolved findings are taken in a fixed order
 * (`sortedBy`: id, address): the result is the same in every run. The merged payload keeps no
 * title views, links or control names.
 */
export function mergePayloads(payloads: readonly ScanPayload[]): ScanPayload {
  const all = emptyPayload();
  const incompletePages: IncompletePage[] = [];
  const incompleteFamilies: OptInFamily[] = [];
  const titleViews: PageTitleView[] = [];
  const pageLinks: PageLinksView[] = [];
  const controlNames: PageControlNames[] = [];
  for (const p of payloads) {
    all.findings.push(...p.findings);
    all.pages.push(...p.pages);
    all.errors.push(...p.errors);
    all.resolved.push(...p.resolved);
    all.checked.push(...p.checked);
    all.known.push(...p.known);
    incompletePages.push(...(p.incompletePages ?? []));
    incompleteFamilies.push(...(p.incompleteFamilies ?? []));
    titleViews.push(...(p.titleViews ?? []));
    pageLinks.push(...(p.pageLinks ?? []));
    controlNames.push(...(p.controlNames ?? []));
    Object.assign(all.artifacts, p.artifacts);
  }
  // Pages in address order: a finding about several pages lands on the same page (with the same
  // id) in every run, and a page two tests read counts once, by the same view (#203, #206).
  const byUrl = sortedBy(titleViews, (v) => v.url);
  const linksByUrl = sortedBy(pageLinks, (p) => p.url);
  const namesByUrl = sortedBy(controlNames, (v) => v.url);
  const found = sortedBy(all.findings, (f) => f.id);
  // Titles compared across every test's pages, then what links on them call each page (#203).
  const titled = byUrl.length
    ? incomingLinkTitlePass(siteTitlePass(found, byUrl), byUrl, linksByUrl)
    : found;
  // Blocks of links repeated across every test's pages: raise or settle the bypass questions (#206).
  const bypass = repeatedBlockPass(titled, namesByUrl);
  // Link destinations the tests visited: evidence for link findings, and same-name questions
  // settled when the links open one page (#195). Only pages the tests reached are used.
  const linked = linkDestinationPass(bypass.findings, byUrl);
  const resolved = sortedBy(
    [...all.resolved, ...bypass.resolved, ...linked.resolved],
    (r) => r.finding.id,
  );
  return {
    ...all,
    findings: finalizeFindings(linked.findings),
    pages: mergePages(all.pages),
    errors: uniqueBy(all.errors, (e) => JSON.stringify(e)),
    resolved: uniqueBy(resolved, (r) => r.finding.id),
    checked: uniqueBy(all.checked, (c) => JSON.stringify(c)),
    known: [...new Set(all.known)],
    ...incompletePagesField(incompletePages),
    ...incompleteFamiliesField(incompleteFamilies),
  };
}

/** Findings that fail a test: at or above `failOn`, and not already in the baseline. */
export function failingFindings(
  findings: readonly Finding[],
  failOn: Tier | 'off',
  baseline: ReadonlySet<string> = new Set(),
): Finding[] {
  if (failOn === 'off') return [];
  return findings.filter((f) => tierAtLeast(f.tier, failOn) && !baseline.has(f.id));
}

const TIER_WORD: Record<Tier, [string, string]> = {
  violation: ['violation', 'violations'],
  likely: ['likely issue', 'likely issues'],
  'needs-review': ['item to review', 'items to review'],
};

/** A readable failure message: one line per finding with its rule, WCAG SCs, page and element. */
export function describeFailures(findings: readonly Finding[], failOn: Tier, max = 20): string {
  const plural = findings.length === 1 ? 0 : 1;
  const what = failOn === 'violation' ? TIER_WORD.violation[plural] : `finding${plural ? 's' : ''}`;
  const head = `Clear A11Y found ${findings.length} accessibility ${what}${failOn === 'violation' ? '' : ` at "${failOn}" or above`}:`;
  const lines = findings.slice(0, max).map((f) => {
    const sc = f.wcag.length ? ` (WCAG ${f.wcag.join(', ')})` : '';
    const state = f.page.state === 'default' ? '' : ` [${f.page.state}]`;
    return `  - [${f.tier}] ${f.ruleId}${sc} ${f.target.selector}${state}\n    ${f.message}\n    on ${f.page.url}`;
  });
  const more = findings.length > max ? [`  ...and ${findings.length - max} more.`] : [];
  return [head, ...lines, ...more].join('\n');
}
