/**
 * Compares two external benchmark results (`bench-results/external/latest.json`), for example a
 * branch's run against main's latest run, so a reviewer sees what a change won and lost without
 * reading two reports side by side. Pure: reading files and writing the job summary live in
 * `compare-main.ts`. It never rescores anything; every number comes from the two files.
 */

/** A finding as the comparison keys it: page, rule and selector. The tier is shown, not compared. */
export interface CompareFinding {
  page: string;
  ruleId: string;
  selector: string | null;
  tier?: string;
}

/** One gap row (ADR 0026): engine, reason and rule (null for an engine-wide gap). */
export interface CompareGapRow {
  engine: string;
  reason: string;
  ruleId: string | null;
  pageViews: number;
}

/** What the comparison reads from one external `latest.json`. */
export interface ExternalSnapshot {
  matchedIssues: number;
  expectedIssues: number;
  /** 0..1, or null when the file has none. */
  recall: number | null;
  violation: { total: number; falsePositive: number };
  /** Matched expected issue ids of every source. */
  matchedIds: string[];
  /** Findings on correct-pattern pages. */
  noise: CompareFinding[];
  /** `likely` and `needs-review` findings on barrier pages that match no expected issue. */
  unmatched: CompareFinding[];
  /** `violation` findings that match no expected issue. */
  falsePositives: CompareFinding[];
  /** Overall gaps, or null when the file has none (results recorded before ADR 0026). */
  gaps: { pageViewsPartial: number; entries: CompareGapRow[] } | null;
}

/** A finding key that is in one result more often than in the other, and by how many. */
export interface FindingChange {
  finding: CompareFinding;
  count: number;
}

/** The headline numbers of one side. */
export interface CompareSummary {
  matchedIssues: number;
  expectedIssues: number;
  recall: number | null;
  violationTotal: number;
  falsePositive: number;
  /** Null when the file has no gaps. */
  pageViewsPartial: number | null;
}

export interface ExternalComparison {
  base: CompareSummary;
  head: CompareSummary;
  /** Expected issue ids matched in base but not head (`lost`) and in head but not base (`gained`). */
  matched: { lost: string[]; gained: string[] };
  /** Keyed by page, rule and selector. `removed`: fewer in head; `added`: more in head. */
  noise: { removed: FindingChange[]; added: FindingChange[] };
  unmatched: { removed: FindingChange[]; added: FindingChange[] };
  falsePositives: { removed: FindingChange[]; added: FindingChange[] };
  /** Every gap row of either side with its page views on each (0 when a side doesn't have it). */
  gaps: Array<{
    engine: string;
    reason: string;
    ruleId: string | null;
    base: number;
    head: number;
  }>;
}

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function toFinding(v: unknown): CompareFinding | null {
  if (!isObject(v)) return null;
  const tier = str(v.tier);
  return {
    page: str(v.page) ?? '',
    ruleId: str(v.ruleId) ?? '',
    selector: str(v.selector),
    ...(tier ? { tier } : {}),
  };
}

const findings = (v: unknown): CompareFinding[] =>
  list(v)
    .map(toFinding)
    .filter((f): f is CompareFinding => f !== null);

/**
 * Reads an external `latest.json` (already parsed). Throws, naming `label`, when it isn't an
 * external result (no `sources` list or no `overall`). Lists a result doesn't have yet (older
 * files) are read as empty.
 */
export function readExternalSnapshot(json: unknown, label: string): ExternalSnapshot {
  if (!isObject(json) || !Array.isArray(json.sources) || !isObject(json.overall)) {
    throw new Error(`${label} is not an external benchmark result (no "sources" or "overall")`);
  }
  const matchedIds = new Set<string>();
  const noise: CompareFinding[] = [];
  const unmatched: CompareFinding[] = [];
  const falsePositives: CompareFinding[] = [];
  for (const source of json.sources) {
    const result = isObject(source) && isObject(source.result) ? source.result : {};
    for (const m of list(result.matched)) {
      const id = isObject(m) ? str(m.id) : null;
      if (id) matchedIds.add(id);
    }
    noise.push(...findings(result.correctPatternNoise));
    unmatched.push(...findings(result.unmatchedFindings));
    falsePositives.push(...findings(result.falsePositives));
  }
  const o = json.overall;
  const violation = isObject(o.violation) ? o.violation : {};
  const gaps = isObject(o.gaps)
    ? {
        pageViewsPartial: num(o.gaps.pageViewsPartial),
        entries: list(o.gaps.entries)
          .filter(isObject)
          .map((e) => ({
            engine: str(e.engine) ?? '',
            reason: str(e.reason) ?? '',
            ruleId: str(e.ruleId),
            pageViews: num(e.pageViews),
          })),
      }
    : null;
  return {
    matchedIssues: num(o.matchedIssues),
    expectedIssues: num(o.expectedIssues),
    recall: typeof o.recall === 'number' && Number.isFinite(o.recall) ? o.recall : null,
    violation: { total: num(violation.total), falsePositive: num(violation.falsePositive) },
    matchedIds: [...matchedIds].sort(),
    noise,
    unmatched,
    falsePositives,
    gaps,
  };
}

const findingKey = (f: CompareFinding): string => JSON.stringify([f.page, f.ruleId, f.selector]);

/** Counts findings by key, keeping the first finding of each key to show. */
function countByKey(fs: readonly CompareFinding[]): Map<string, FindingChange> {
  const out = new Map<string, FindingChange>();
  for (const f of fs) {
    const key = findingKey(f);
    const seen = out.get(key);
    if (seen) seen.count += 1;
    else out.set(key, { finding: f, count: 1 });
  }
  return out;
}

const byFinding = (a: FindingChange, b: FindingChange): number =>
  a.finding.page.localeCompare(b.finding.page) ||
  a.finding.ruleId.localeCompare(b.finding.ruleId) ||
  (a.finding.selector ?? '').localeCompare(b.finding.selector ?? '');

/**
 * Findings by key that are in `base` more often than in `head` (`removed`) and the other way round
 * (`added`), with the difference as `count`. Two findings with the same key count twice, so a rule
 * that starts firing twice on one element shows up.
 */
export function diffFindings(
  base: readonly CompareFinding[],
  head: readonly CompareFinding[],
): { removed: FindingChange[]; added: FindingChange[] } {
  const b = countByKey(base);
  const h = countByKey(head);
  const removed: FindingChange[] = [];
  const added: FindingChange[] = [];
  for (const [key, x] of b) {
    const d = x.count - (h.get(key)?.count ?? 0);
    if (d > 0) removed.push({ finding: x.finding, count: d });
  }
  for (const [key, x] of h) {
    const d = x.count - (b.get(key)?.count ?? 0);
    if (d > 0) added.push({ finding: x.finding, count: d });
  }
  return { removed: removed.sort(byFinding), added: added.sort(byFinding) };
}

const summary = (s: ExternalSnapshot): CompareSummary => ({
  matchedIssues: s.matchedIssues,
  expectedIssues: s.expectedIssues,
  recall: s.recall,
  violationTotal: s.violation.total,
  falsePositive: s.violation.falsePositive,
  pageViewsPartial: s.gaps ? s.gaps.pageViewsPartial : null,
});

/** Compares `head` (for example a branch) with `base` (for example main). */
export function compareExternal(
  base: ExternalSnapshot,
  head: ExternalSnapshot,
): ExternalComparison {
  const baseIds = new Set(base.matchedIds);
  const headIds = new Set(head.matchedIds);
  const gapKey = (g: CompareGapRow): string => JSON.stringify([g.engine, g.reason, g.ruleId]);
  const gaps = new Map<string, ExternalComparison['gaps'][number]>();
  for (const [side, rows] of [
    ['base', base.gaps?.entries ?? []],
    ['head', head.gaps?.entries ?? []],
  ] as const) {
    for (const g of rows) {
      const row = gaps.get(gapKey(g)) ?? {
        engine: g.engine,
        reason: g.reason,
        ruleId: g.ruleId,
        base: 0,
        head: 0,
      };
      row[side] += g.pageViews;
      gaps.set(gapKey(g), row);
    }
  }
  return {
    base: summary(base),
    head: summary(head),
    matched: {
      lost: base.matchedIds.filter((id) => !headIds.has(id)),
      gained: head.matchedIds.filter((id) => !baseIds.has(id)),
    },
    noise: diffFindings(base.noise, head.noise),
    unmatched: diffFindings(base.unmatched, head.unmatched),
    falsePositives: diffFindings(base.falsePositives, head.falsePositives),
    gaps: [...gaps.values()].sort(
      (a, b) =>
        Math.max(b.base, b.head) - Math.max(a.base, a.head) ||
        a.engine.localeCompare(b.engine) ||
        (a.ruleId ?? '').localeCompare(b.ruleId ?? ''),
    ),
  };
}

const MAX_TEXT = 200;

/**
 * Text from a result file as a markdown code span: one line, at most 200 characters, backticks
 * swapped for quotes so the span can't end early, and `|` swapped for a broken bar (`¦`) so it can't
 * split a table cell. Swapped rather than escaped: a code span shows a backslash as it is.
 */
export function code(text: string): string {
  const oneLine = text.replace(/[\r\n]+/g, ' ');
  const short = oneLine.length > MAX_TEXT ? `${oneLine.slice(0, MAX_TEXT)}...` : oneLine;
  return `\`${short.replace(/`/g, "'").replace(/\|/g, '¦')}\``;
}

const pct = (r: number | null): string => (r === null ? 'n/a' : `${(r * 100).toFixed(1)}%`);

function signed(n: number, unit = ''): string {
  if (n === 0) return '0';
  return `${n > 0 ? '+' : ''}${n}${unit}`;
}

function recallChange(a: number | null, b: number | null): string {
  if (a === null || b === null) return 'n/a';
  const pts = Math.round((b - a) * 1000) / 10;
  return pts === 0 ? '0' : `${pts > 0 ? '+' : ''}${pts.toFixed(1)} pts`;
}

const findingLine = (c: FindingChange): string =>
  `- ${code(c.finding.page)} ${code(c.finding.ruleId)} ${code(c.finding.selector ?? '(no selector)')}` +
  `${c.finding.tier ? ` (${c.finding.tier})` : ''}${c.count > 1 ? ` x${c.count}` : ''}`;

function capped(lines: string[], limit: number): string[] {
  if (lines.length <= limit) return lines;
  return [...lines.slice(0, limit), `- +${lines.length - limit} more`];
}

export interface CompareMarkdownOptions {
  /** Name of the base side, for example `main@9281718`. */
  baseLabel: string;
  /** Name of the head side, for example the branch. */
  headLabel: string;
  /** Most lines listed per section (default 50); the rest are counted. */
  limit?: number;
}

/** The comparison as markdown for a GitHub job summary. */
export function comparisonToMarkdown(c: ExternalComparison, opts: CompareMarkdownOptions): string {
  const limit = opts.limit ?? 50;
  const base = code(opts.baseLabel);
  const head = code(opts.headLabel);
  const lines: string[] = [`## External benchmark compared with ${base}`, ''];
  const lost = c.matched.lost.length;
  const newFp = c.falsePositives.added.length;
  const newNoise = c.noise.added.length;
  lines.push(
    lost || newFp || newNoise
      ? `Check before merging: ${head} lost ${lost} matched issue(s), and has ${newFp} new false positive(s) and ${newNoise} new correct-pattern noise finding(s) compared with ${base}.`
      : `${head} lost no matched issue and has no new false positive or correct-pattern noise compared with ${base}.`,
    '',
    `| Metric | ${base} | ${head} | Change |`,
    '|---|---|---|---|',
    `| Matched / expected | ${c.base.matchedIssues} / ${c.base.expectedIssues} | ${c.head.matchedIssues} / ${c.head.expectedIssues} | ${signed(c.head.matchedIssues - c.base.matchedIssues)} |`,
    `| Recall | ${pct(c.base.recall)} | ${pct(c.head.recall)} | ${recallChange(c.base.recall, c.head.recall)} |`,
    `| \`violation\` findings | ${c.base.violationTotal} | ${c.head.violationTotal} | ${signed(c.head.violationTotal - c.base.violationTotal)} |`,
    `| False positives | ${c.base.falsePositive} | ${c.head.falsePositive} | ${signed(c.head.falsePositive - c.base.falsePositive)} |`,
    `| Partial page views | ${c.base.pageViewsPartial ?? 'n/a'} | ${c.head.pageViewsPartial ?? 'n/a'} | ${
      c.base.pageViewsPartial === null || c.head.pageViewsPartial === null
        ? 'n/a'
        : signed(c.head.pageViewsPartial - c.base.pageViewsPartial)
    } |`,
    '',
  );

  const section = (title: string, items: string[]): void => {
    lines.push(`### ${title} (${items.length})`, '');
    lines.push(...(items.length ? capped(items, limit) : ['None.']), '');
  };
  const ids = (xs: string[]): string[] => xs.map((id) => `- ${code(id)}`);
  const fs = (xs: FindingChange[]): string[] => xs.map(findingLine);

  section('Matched issues lost', ids(c.matched.lost));
  section('Matched issues gained', ids(c.matched.gained));
  section('New false positives', fs(c.falsePositives.added));
  section('False positives removed', fs(c.falsePositives.removed));
  section('New correct-pattern noise', fs(c.noise.added));
  section('Correct-pattern noise removed', fs(c.noise.removed));
  section('New unmatched findings', fs(c.unmatched.added));
  section('Unmatched findings removed', fs(c.unmatched.removed));

  lines.push(`### Gaps: page views by engine, reason and rule (${c.gaps.length})`, '');
  if (!c.gaps.length) lines.push('None.', '');
  else {
    lines.push(`| Engine | Reason | Rule | ${base} | ${head} |`, '|---|---|---|---|---|');
    const rows = c.gaps.map(
      (g) =>
        `| ${code(g.engine)} | ${code(g.reason)} | ${g.ruleId ? code(g.ruleId) : '(whole engine)'} | ${g.base} | ${g.head} |`,
    );
    lines.push(...rows.slice(0, limit));
    if (rows.length > limit) lines.push('', `+${rows.length - limit} more rows.`);
    lines.push('');
  }
  lines.push(
    'Keys: matched issues by expected issue id; findings by page, rule and selector. Counts only: nothing is rescored.',
  );
  return `${lines.join('\n')}\n`;
}
