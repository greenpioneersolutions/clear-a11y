/**
 * Ranks axe-core rules by how often they fire on the pages we benchmark, to decide which rules get
 * one of our own pages first (#120). Pure: `rank-axe-rules.ts` does the scanning.
 */

/** One set of pages scanned for the ranking, e.g. the seeded suite or one external source. */
export interface RankingSource {
  id: string;
  /** Short column heading, e.g. "Seeded". */
  label: string;
  pages: number;
}

/** A finding as the ranking needs it. */
export interface RankingFinding {
  ruleId: string;
  tier: string;
  page: string;
}

export interface AxeRuleTally {
  /** axe rule id, without the `static/` prefix. */
  id: string;
  /** Pages the rule fired on, by source id. */
  pagesBySource: Record<string, number>;
  /** Sources in which the rule fired on at least one page. */
  sources: number;
  /** Pages it fired on, over all sources. */
  pages: number;
  /** Findings (elements), over all sources. */
  findings: number;
  /** Findings that were `violation` (the rest are `needs-review`, axe's "incomplete"). */
  violations: number;
}

/** Collects the static layer's findings of one source, per axe rule. */
export function tallySource(
  sourceId: string,
  findings: readonly RankingFinding[],
  into: Map<string, AxeRuleTally> = new Map(),
): Map<string, AxeRuleTally> {
  const pagesByRule = new Map<string, Set<string>>();
  for (const f of findings) {
    if (!f.ruleId.startsWith('static/')) continue;
    const id = f.ruleId.slice('static/'.length);
    const t = into.get(id) ?? {
      id,
      pagesBySource: {},
      sources: 0,
      pages: 0,
      findings: 0,
      violations: 0,
    };
    t.findings += 1;
    if (f.tier === 'violation') t.violations += 1;
    into.set(id, t);
    const pages = pagesByRule.get(id) ?? new Set<string>();
    pages.add(f.page);
    pagesByRule.set(id, pages);
  }
  for (const [id, pages] of pagesByRule) {
    const t = into.get(id) as AxeRuleTally;
    t.pagesBySource[sourceId] = (t.pagesBySource[sourceId] ?? 0) + pages.size;
    t.pages += pages.size;
    t.sources = Object.keys(t.pagesBySource).length;
  }
  return into;
}

/**
 * Orders rules: first by the number of sources they fire in (a rule that shows up in several
 * independent test sets is more common than one a single suite tests on purpose), then by pages,
 * then by findings, then by id. Rules that never fired are left out.
 */
export function rankAxeRules(tallies: Iterable<AxeRuleTally>): AxeRuleTally[] {
  return [...tallies]
    .filter((t) => t.findings > 0)
    .sort(
      (a, b) =>
        b.sources - a.sources ||
        b.pages - a.pages ||
        b.findings - a.findings ||
        a.id.localeCompare(b.id),
    );
}

export interface RankingTableInput {
  ranked: readonly AxeRuleTally[];
  sources: readonly RankingSource[];
  /** WCAG success criteria per axe rule id (from `axeRuleCatalog()`). */
  wcag: ReadonlyMap<string, readonly string[]>;
  /** How many rules, from the top, get a page in the first round (marked in the last column). */
  top: number;
}

/** The ranking as a Markdown table, with one column of pages per source. */
export function rankingMarkdown(input: RankingTableInput): string {
  const head = [
    '| # | axe rule | WCAG | Sources | Pages | Findings |',
    ...input.sources.map((s) => ` ${s.label} (${s.pages}) |`),
    ` First ${input.top} |`,
  ].join('');
  const sep = `|---|---|---|---|---|---|${input.sources.map(() => '---|').join('')}---|`;
  const rows = input.ranked.map((t, i) => {
    return [
      `| ${i + 1} | \`${t.id}\` | ${(input.wcag.get(t.id) ?? []).join(', ')} | ${t.sources} | ${t.pages} | ${t.findings} |`,
      ...input.sources.map((s) => ` ${t.pagesBySource[s.id] ?? 0} |`),
      ` ${i < input.top ? 'yes' : ''} |`,
    ].join('');
  });
  return [head, sep, ...rows].join('\n');
}

/**
 * Replaces the text between `<!-- ${marker}:start -->` and `<!-- ${marker}:end -->` (both kept).
 * Throws when the markers are missing, so a rerun never appends a second copy.
 */
export function replaceMarkedBlock(doc: string, marker: string, content: string): string {
  const start = `<!-- ${marker}:start -->`;
  const end = `<!-- ${marker}:end -->`;
  const a = doc.indexOf(start);
  const b = doc.indexOf(end);
  if (a < 0 || b < a) throw new Error(`Markers ${start} ... ${end} not found.`);
  return `${doc.slice(0, a + start.length)}\n${content.trim()}\n${doc.slice(b)}`;
}
