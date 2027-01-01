import { readdir, readFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { RECALL_KINDS } from '@clear-a11y/core';

/**
 * Reporting-only breakdowns (#562): 4.1.2 recall by name, role, state and value for Clear A11Y and
 * for the axe-core layer in the same run (#189), and 1.3.2 recall per Understanding technique
 * (#199). They read a scored result and the expected entries; they never change what matched.
 */

/** The fields of an expected entry the breakdowns read. */
export interface BreakdownIssue {
  id: string;
  wcag: string[];
  description: string;
  ruleId?: string;
  kind?: string;
  /**
   * Optional 1.3.2 technique tags in a seeded expected entry (#562), for entries whose description
   * and rule don't say which technique they fail. Only the codes in `TECHNIQUES_132` count.
   */
  techniques?: string[];
}

/** The parts of a scored result the breakdowns read (seeded `latest.json`, or external `overall`). */
export interface BreakdownResult {
  matched?: ReadonlyArray<{
    id: string;
    wcag: readonly string[];
    rules: readonly string[];
    uncited?: readonly string[];
  }>;
  missed: ReadonlyArray<{ id: string; wcag: readonly string[] }>;
}

/** Whether Clear A11Y and the axe-core layer found an issue under one criterion. */
export interface CriterionOutcome {
  clearA11y: boolean;
  axeCore: boolean;
}

/** A rule of the axe-core layer (engine-static). */
export const isAxeRule = (ruleId: string): boolean => ruleId.startsWith('static/');

/**
 * Each issue of the result that lists `sc`, and whether it was found under `sc`: matched by a
 * finding that cites `sc` (as in recall by criterion), and for the axe-core layer, matched by a
 * `static/` rule too. The result records which rules matched an issue, not which of them cited
 * which criterion, so an issue counts for axe-core when an axe rule matched it and some matching
 * finding cited `sc`.
 */
export function outcomesFor(result: BreakdownResult, sc: string): Map<string, CriterionOutcome> {
  const out = new Map<string, CriterionOutcome>();
  for (const m of result.matched ?? []) {
    if (!m.wcag.includes(sc)) continue;
    const clearA11y = !(m.uncited ?? []).includes(sc);
    out.set(m.id, { clearA11y, axeCore: clearA11y && m.rules.some(isAxeRule) });
  }
  for (const m of result.missed)
    if (m.wcag.includes(sc)) out.set(m.id, { clearA11y: false, axeCore: false });
  return out;
}

/** Lower case, with every run of characters other than letters, digits and `-` as one space. */
const words = (text: string): string =>
  ` ${text
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, ' ')
    .trim()} `;

const hasPhrase = (text: string, phrases: readonly string[]): boolean =>
  phrases.some((p) => text.includes(` ${p} `));

// ---------------------------------------------------------------------------------------------
// 4.1.2 by kind (#189)
// ---------------------------------------------------------------------------------------------

export const KINDS_412 = ['name', 'role', 'state', 'value'] as const;
export type Kind412 = (typeof KINDS_412)[number] | 'other';
/** Where an entry's kind came from: its `kind` tag, its description, its rule id, or nowhere. */
export type KindSource = 'kind' | 'description' | 'rule' | 'none';

/**
 * Words in an entry's description that name the part of 4.1.2 it is about, checked in this order
 * (a value or state entry usually also mentions the control's name).
 */
const KIND_PHRASES_412: ReadonlyArray<readonly [Exclude<Kind412, 'other'>, readonly string[]]> = [
  ['value', ['aria-valuenow', 'aria-valuetext', 'aria-valuemin', 'aria-valuemax']],
  [
    'state',
    ['aria-expanded', 'aria-selected', 'aria-checked', 'aria-pressed', 'aria-current', 'state'],
  ],
  [
    'role',
    [
      'role',
      'roles',
      'aria-hidden',
      'click listener',
      'click handler',
      'fake button',
      'not exposed',
    ],
  ],
  [
    'name',
    [
      'name',
      'names',
      'named',
      'alt',
      'alt text',
      'alternative text',
      'text alternative',
      'link text',
      'label',
      'labels',
      'title',
    ],
  ],
];

/** Rules whose 4.1.2 part is always one kind, for entries whose description names none. */
const RULE_KINDS_412: Readonly<Record<string, Exclude<Kind412, 'other'>>> = {
  'static/link-name': 'name',
  'static/button-name': 'name',
  'static/input-image-alt': 'name',
  'static/area-alt': 'name',
  'static/label': 'name',
  'static/select-name': 'name',
  'static/frame-title': 'name',
  'at/field-no-label': 'name',
  'at/placeholder-only-label': 'name',
  'at/template-text-left': 'name',
  'at/alt-text-suspicious': 'name',
  'at/role-missing': 'role',
  'keyboard/click-not-focusable': 'role',
  'static/aria-hidden-body': 'role',
  'static/aria-hidden-focus': 'role',
};

/**
 * Which part of 4.1.2 an expected entry is about. An entry whose primary criterion is 4.1.2 has a
 * `kind` tag (`RECALL_KINDS`), which wins. An entry that lists 4.1.2 after another criterion has
 * no 4.1.2 kind, so it is read from its description, then its rule id; otherwise it is "other".
 */
export function classify412(issue: BreakdownIssue): { kind: Kind412; via: KindSource } {
  if (issue.wcag[0] === '4.1.2' && (KINDS_412 as readonly string[]).includes(issue.kind ?? ''))
    return { kind: issue.kind as Kind412, via: 'kind' };
  const text = words(issue.description);
  for (const [kind, phrases] of KIND_PHRASES_412)
    if (hasPhrase(text, phrases)) return { kind, via: 'description' };
  const byRule = issue.ruleId ? RULE_KINDS_412[issue.ruleId] : undefined;
  if (byRule) return { kind: byRule, via: 'rule' };
  return { kind: 'other', via: 'none' };
}

/** Found / expected with recall, for one tool. */
export interface ToolRecall {
  matched: number;
  recall: number | null;
}

/** One row of a head-to-head: how many issues, and how many each tool found. */
export interface HeadToHeadRow {
  expected: number;
  clearA11y: ToolRecall;
  axeCore: ToolRecall;
}

export interface Kind412Breakdown {
  /** Every issue of the result that lists 4.1.2, at any position. */
  total: HeadToHeadRow;
  byKind: Partial<Record<Kind412, HeadToHeadRow>>;
  /** How many entries took their kind from each source. */
  classifiedBy: Record<KindSource, number>;
  /** Entries that could not be classified, listed for a person to tag. */
  other: Array<{ id: string; description: string }>;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

function headToHead(outcomes: readonly CriterionOutcome[]): HeadToHeadRow {
  const n = outcomes.length;
  const c = outcomes.filter((o) => o.clearA11y).length;
  const a = outcomes.filter((o) => o.axeCore).length;
  const r = (m: number) => (n === 0 ? null : round(m / n));
  return {
    expected: n,
    clearA11y: { matched: c, recall: r(c) },
    axeCore: { matched: a, recall: r(a) },
  };
}

/** Issues of the result that list `sc`, with their outcomes, in expected-file order. */
function scored(
  issues: readonly BreakdownIssue[],
  result: BreakdownResult,
  sc: string,
): Array<{ issue: BreakdownIssue; outcome: CriterionOutcome }> {
  const outcomes = outcomesFor(result, sc);
  const seen = new Set<string>();
  const out: Array<{ issue: BreakdownIssue; outcome: CriterionOutcome }> = [];
  for (const issue of issues) {
    const outcome = outcomes.get(issue.id);
    if (!outcome || seen.has(issue.id)) continue;
    seen.add(issue.id);
    out.push({ issue, outcome });
  }
  return out;
}

/** 4.1.2 recall by kind for Clear A11Y and the axe-core layer (#189). Undefined with no 4.1.2 issue. */
export function kind412Breakdown(
  issues: readonly BreakdownIssue[],
  result: BreakdownResult,
): Kind412Breakdown | undefined {
  const rows = scored(issues, result, '4.1.2');
  if (!rows.length) return undefined;
  const classifiedBy: Record<KindSource, number> = { kind: 0, description: 0, rule: 0, none: 0 };
  const byKind = new Map<Kind412, CriterionOutcome[]>();
  const other: Kind412Breakdown['other'] = [];
  for (const { issue, outcome } of rows) {
    const { kind, via } = classify412(issue);
    classifiedBy[via]++;
    byKind.set(kind, [...(byKind.get(kind) ?? []), outcome]);
    if (kind === 'other') other.push({ id: issue.id, description: issue.description });
  }
  const order: Kind412[] = [...KINDS_412, 'other'];
  return {
    total: headToHead(rows.map((r) => r.outcome)),
    byKind: Object.fromEntries(
      order.filter((k) => byKind.has(k)).map((k) => [k, headToHead(byKind.get(k) ?? [])]),
    ),
    classifiedBy,
    other,
  };
}

// ---------------------------------------------------------------------------------------------
// 1.3.2 by technique (#199)
// ---------------------------------------------------------------------------------------------

/** The failures and sufficient techniques Understanding 1.3.2 lists that the benchmark splits by. */
export const TECHNIQUES_132 = {
  F1: 'Changing the meaning of content by positioning information with CSS',
  F32: 'White space characters to control spacing within a word',
  F33: 'White space characters to create multiple columns in plain text',
  F34: 'White space characters to format tables in plain text',
  F49: 'An HTML layout table that does not make sense when linearized',
  H34: 'Unicode right-to-left or left-to-right marks to mix text direction inline (missing)',
  H56: 'The dir attribute to resolve nested directional runs (missing)',
} as const;
export type Technique132 = keyof typeof TECHNIQUES_132;
const TECHNIQUE_CODES = Object.keys(TECHNIQUES_132) as Technique132[];
/** Where an entry's techniques came from: its `techniques` tag, its description, its rule id, or nowhere. */
export type TechniqueSource = 'tag' | 'description' | 'rule' | 'none';

/** Rules that test one technique (or two, for mixed-direction text). */
const RULE_TECHNIQUES_132: Readonly<Record<string, readonly Technique132[]>> = {
  'at/reading-order': ['F1'],
  'at/announcement-order': ['F1'],
  'at/content-out-of-container': ['F1'],
  'at/layout-table-reading-order': ['F49'],
  'at/spaced-letters': ['F32'],
  'at/whitespace-layout': ['F33', 'F34'],
  'at/mixed-direction-text': ['H34', 'H56'],
};

const known = (codes: readonly string[]): Technique132[] =>
  TECHNIQUE_CODES.filter((t) => codes.includes(t));

/**
 * The 1.3.2 techniques an expected entry fails: its `techniques` tag, else the codes its
 * description names (W3C BAD's report and many seeded entries cite them, such as "(F49)"), else
 * its rule's technique. An entry can count under more than one.
 */
export function techniquesOf(issue: BreakdownIssue): {
  techniques: Technique132[];
  via: TechniqueSource;
} {
  const tagged = known(issue.techniques ?? []);
  if (tagged.length) return { techniques: tagged, via: 'tag' };
  const named = known(words(issue.description).toUpperCase().trim().split(' '));
  if (named.length) return { techniques: named, via: 'description' };
  const byRule = issue.ruleId ? RULE_TECHNIQUES_132[issue.ruleId] : undefined;
  if (byRule?.length) return { techniques: [...byRule], via: 'rule' };
  return { techniques: [], via: 'none' };
}

export interface Technique132Breakdown {
  /** Every issue of the result that lists 1.3.2, counted once. */
  total: HeadToHeadRow;
  /** An issue that fails two techniques counts in both rows. */
  byTechnique: Partial<Record<Technique132 | 'other', HeadToHeadRow>>;
  classifiedBy: Record<TechniqueSource, number>;
  other: Array<{ id: string; description: string }>;
}

/** 1.3.2 recall per technique for Clear A11Y and the axe-core layer (#199). Undefined with no 1.3.2 issue. */
export function technique132Breakdown(
  issues: readonly BreakdownIssue[],
  result: BreakdownResult,
): Technique132Breakdown | undefined {
  const rows = scored(issues, result, '1.3.2');
  if (!rows.length) return undefined;
  const classifiedBy: Record<TechniqueSource, number> = {
    tag: 0,
    description: 0,
    rule: 0,
    none: 0,
  };
  const by = new Map<Technique132 | 'other', CriterionOutcome[]>();
  const other: Technique132Breakdown['other'] = [];
  for (const { issue, outcome } of rows) {
    const { techniques, via } = techniquesOf(issue);
    classifiedBy[via]++;
    const keys: (Technique132 | 'other')[] = techniques.length ? techniques : ['other'];
    for (const k of keys) by.set(k, [...(by.get(k) ?? []), outcome]);
    if (!techniques.length) other.push({ id: issue.id, description: issue.description });
  }
  const order: (Technique132 | 'other')[] = [...TECHNIQUE_CODES, 'other'];
  return {
    total: headToHead(rows.map((r) => r.outcome)),
    byTechnique: Object.fromEntries(
      order.filter((k) => by.has(k)).map((k) => [k, headToHead(by.get(k) ?? [])]),
    ),
    classifiedBy,
    other,
  };
}

// ---------------------------------------------------------------------------------------------
// Both, for latest.json and latest.md
// ---------------------------------------------------------------------------------------------

/** The `breakdowns` field of `latest.json` (reporting only, #562). */
export interface Breakdowns {
  kind412?: Kind412Breakdown;
  technique132?: Technique132Breakdown;
}

export function computeBreakdowns(
  issues: readonly BreakdownIssue[],
  result: BreakdownResult,
): Breakdowns | undefined {
  const kind412 = kind412Breakdown(issues, result);
  const technique132 = technique132Breakdown(issues, result);
  if (!kind412 && !technique132) return undefined;
  return { ...(kind412 ? { kind412 } : {}), ...(technique132 ? { technique132 } : {}) };
}

const pct = (n: number | null) => (n === null ? 'n/a' : (n * 100).toFixed(1) + '%');
const cell = (t: ToolRecall, expected: number) => `${pct(t.recall)} (${t.matched}/${expected})`;
const row = (label: string, r: HeadToHeadRow, extra: string[] = []) =>
  `| ${[label, ...extra, String(r.expected), cell(r.clearA11y, r.expected), cell(r.axeCore, r.expected)].join(' | ')} |`;
/** Markdown-safe inline text: backslashes escaped, no pipes, backticks or line breaks. */
const inline = (s: string) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/[\s|`]+/g, ' ')
    .trim();
const clip = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export const KIND_412_NOTE =
  'Every expected issue that lists 4.1.2 Name, Role, Value, at any position, split by the part assistive technology gets wrong. An issue whose first criterion is 4.1.2 takes its `kind` tag (the "Recall by kind" table counts only these); an issue that lists 4.1.2 after another criterion takes its kind from its description, then its rule id, or counts as "other". Found means matched by a finding that cites 4.1.2. The axe-core column counts the issues an axe-core rule (`static/`) matched in the same run. It can differ slightly from a separate axe-only run (`--engines=static`), where no other engine opens menus or dialogs first. Reporting only.';

export const TECHNIQUE_132_NOTE =
  "Every expected issue that lists 1.3.2 Meaningful Sequence, split by the failure or sufficient technique of Understanding 1.3.2 it is about. The technique comes from the entry's optional `techniques` tag, else the codes its description names, else its rule id; an issue about two techniques counts in both rows, so the rows can add up to more than the total. H34 and H56 rows are text whose direction needs marks or `dir` and has neither. Found means matched by a finding that cites 1.3.2; the axe-core column counts issues an axe-core rule matched in the same run. Reporting only.";

const sourceLine = (counts: Record<string, number>, labels: Record<string, string>) =>
  Object.entries(labels)
    .filter(([k]) => counts[k])
    .map(([k, label]) => `${label} ${counts[k]}`)
    .join(' · ');

const otherLines = (other: ReadonlyArray<{ id: string; description: string }>, what: string) =>
  other.length
    ? [
        '',
        `Not classified (${other.length}), counted as "other"; tag them to move them to a ${what}:`,
        '',
        ...other.map((o) => `- \`${inline(o.id)}\`: ${clip(inline(o.description))}`),
      ]
    : [];

export function kind412ToMarkdown(b: Kind412Breakdown): string[] {
  const labels = RECALL_KINDS['4.1.2'] as Record<string, string>;
  return [
    '',
    '## 4.1.2 by kind: Clear A11Y and the axe-core layer',
    '',
    KIND_412_NOTE,
    '',
    '| Kind | Expected | Clear A11Y | axe-core layer |',
    '|---|---|---|---|',
    ...Object.entries(b.byKind).map(([k, r]) =>
      row(k === 'other' ? 'Other (`other`)' : `${labels[k] ?? k} (\`${k}\`)`, r as HeadToHeadRow),
    ),
    row('**All 4.1.2**', b.total),
    '',
    `Kind from: ${sourceLine(b.classifiedBy, { kind: 'the `kind` tag', description: 'the description', rule: 'the rule id', none: 'nothing (other)' })}.`,
    ...otherLines(b.other, 'kind'),
  ];
}

export function technique132ToMarkdown(b: Technique132Breakdown): string[] {
  return [
    '',
    '## 1.3.2 by technique: Clear A11Y and the axe-core layer',
    '',
    TECHNIQUE_132_NOTE,
    '',
    '| Technique | What it is about | Expected | Clear A11Y | axe-core layer |',
    '|---|---|---|---|---|',
    ...Object.entries(b.byTechnique).map(([k, r]) =>
      k === 'other'
        ? row('Other', r as HeadToHeadRow, ['no technique named'])
        : row(k, r as HeadToHeadRow, [TECHNIQUES_132[k as Technique132]]),
    ),
    row('**All 1.3.2**', b.total, ['each issue once']),
    '',
    `Technique from: ${sourceLine(b.classifiedBy, { tag: 'the `techniques` tag', description: 'the description', rule: 'the rule id', none: 'nothing (other)' })}.`,
    ...otherLines(b.other, 'technique'),
  ];
}

export function breakdownsToMarkdown(b: Breakdowns | undefined): string {
  if (!b) return '';
  const lines = [
    ...(b.kind412 ? kind412ToMarkdown(b.kind412) : []),
    ...(b.technique132 ? technique132ToMarkdown(b.technique132) : []),
  ];
  return lines.length ? lines.join('\n') + '\n' : '';
}

/**
 * Puts `extra` right after the `## <heading>` section of a generated report (before the next
 * `## ` heading), so the new tables sit next to "Recall by kind". Appends when the heading is
 * missing.
 */
export function insertAfterSection(md: string, heading: string, extra: string): string {
  if (!extra) return md;
  const start = md.indexOf(`\n## ${heading}\n`);
  if (start < 0) return md.endsWith('\n') ? md + extra : `${md}\n${extra}`;
  const next = md.indexOf('\n## ', start + 1);
  if (next < 0) return md.endsWith('\n') ? md + extra : `${md}\n${extra}`;
  const body = extra.startsWith('\n') ? extra.slice(1) : extra;
  return `${md.slice(0, next + 1)}${body}${md.slice(next)}`;
}

// ---------------------------------------------------------------------------------------------
// Loading expected entries (the fields the runner's schema drops, such as `techniques`, included)
// ---------------------------------------------------------------------------------------------

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : undefined;

/** The breakdown fields of each issue in a parsed expected page (`{ issues: [...] }`). */
export function issuesOfPage(page: unknown): BreakdownIssue[] {
  if (!isRecord(page) || !Array.isArray(page['issues'])) return [];
  const out: BreakdownIssue[] = [];
  for (const raw of page['issues']) {
    if (!isRecord(raw)) continue;
    const id = raw['id'];
    const wcag = strings(raw['wcag']);
    if (typeof id !== 'string' || !wcag) continue;
    const techniques = strings(raw['techniques']);
    out.push({
      id,
      wcag,
      description: typeof raw['description'] === 'string' ? raw['description'] : '',
      ...(typeof raw['ruleId'] === 'string' ? { ruleId: raw['ruleId'] } : {}),
      ...(typeof raw['kind'] === 'string' ? { kind: raw['kind'] } : {}),
      ...(techniques ? { techniques } : {}),
    });
  }
  return out;
}

/** The breakdown fields of every issue in an external suite file (`{ pages: [...] }`). */
export const issuesOfSuite = (suite: unknown): BreakdownIssue[] =>
  isRecord(suite) && Array.isArray(suite['pages']) ? suite['pages'].flatMap(issuesOfPage) : [];

async function jsonFiles(dir: string, skipTop?: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.json'))
    .map((e) => join(e.parentPath, e.name))
    .filter((f) => !skipTop || !f.startsWith(join(dir, skipTop) + sep))
    .sort();
}

/**
 * Every issue in the seeded expected files (`fixtures/expected`, without `external/`), read as raw
 * JSON so optional reporting tags the runner's schema drops (`techniques`) are kept.
 */
export async function loadSeededBreakdownIssues(dir: string): Promise<BreakdownIssue[]> {
  const files = await jsonFiles(dir, 'external');
  const pages = await Promise.all(
    files.map(async (f) => JSON.parse(await readFile(f, 'utf-8')) as unknown),
  );
  return pages.flatMap(issuesOfPage);
}

/** Every issue in the external suite files (`fixtures/expected/external/*.json`). */
export async function loadExternalBreakdownIssues(dir: string): Promise<BreakdownIssue[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
  const suites = await Promise.all(
    files.map(async (f) => JSON.parse(await readFile(join(dir, f), 'utf-8')) as unknown),
  );
  return suites.flatMap(issuesOfSuite);
}
