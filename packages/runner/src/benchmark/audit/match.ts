import { compareSc, layerOf, type Finding, type Tier } from '@clear-a11y/core';
import { z } from 'zod';
import { tallyCriteria, type CriterionTally } from '../criteria.js';
import { selectorsMatch } from '../match.js';
import { round } from '../score.js';
import type { Ratio } from '../types.js';
import { pageKey, type AuditIssue } from './parse.js';

/** A finding a person can pick in the mapping file. */
export interface AuditCandidate {
  id: string;
  ruleId: string;
  wcag: string[];
  tier: Tier;
  selector: string;
  message: string;
}

export const AuditMappingSchema = z.object({
  audit: z.string(),
  instructions: z.string().optional(),
  issues: z.array(
    z.object({
      issue: z.string(),
      page: z.string(),
      wcag: z.array(z.string()),
      description: z.string(),
      /** A candidate's finding id, "none" (Clear A11Y did not report it), or null (not decided yet). */
      match: z.string().nullable(),
      candidates: z.array(
        z.object({
          id: z.string(),
          ruleId: z.string(),
          wcag: z.array(z.string()),
          tier: z.enum(['violation', 'likely', 'needs-review']),
          selector: z.string(),
          message: z.string(),
        }),
      ),
    }),
  ),
});
export type AuditMapping = z.infer<typeof AuditMappingSchema>;

export type AuditStatus = 'matched' | 'missed' | 'pending';

/** How an audit issue got its status. */
export type AuditReason =
  /** The selector given in the audit matched a finding with the same page and criterion. */
  | 'selector'
  /** The audit gave a selector; findings with the criterion exist on the page, none on that element. */
  | 'selector-mismatch'
  /** No finding on the page shares the criterion. */
  | 'no-candidates'
  /** A person picked the finding in the mapping file. */
  | 'confirmed'
  /** A person marked it "none" in the mapping file. */
  | 'confirmed-none'
  /** No selector in the audit and nobody has confirmed a candidate yet. */
  | 'unconfirmed'
  /** The confirmed finding is no longer reported on that page; confirm again. */
  | 'stale';

export interface AuditMatch {
  issue: AuditIssue;
  status: AuditStatus;
  reason: AuditReason;
  /** Findings that report this issue (matched only). */
  findings: Finding[];
  /** Findings on the same page that share a criterion. */
  candidates: Finding[];
}

const toCandidate = (f: Finding): AuditCandidate => ({
  id: f.id,
  ruleId: f.ruleId,
  wcag: f.wcag,
  tier: f.tier,
  selector: f.target.selector,
  message: f.message,
});

/**
 * Matches each audit issue to findings on page + success criterion + selector (when the audit
 * gives one). Without a selector a finding is only counted once a person confirms it in the mapping
 * file: a shared criterion on the same page is a candidate, not proof.
 * `findingsByPage` is keyed by `pageKey()` of the audit page.
 */
export function matchAudit(
  issues: readonly AuditIssue[],
  findingsByPage: ReadonlyMap<string, readonly Finding[]>,
  mapping?: AuditMapping,
): AuditMatch[] {
  const confirmed = new Map(mapping?.issues.map((m) => [m.issue, m.match]) ?? []);
  return issues.map((issue) => {
    const candidates = (findingsByPage.get(pageKey(issue.page)) ?? []).filter((f) =>
      f.wcag.some((sc) => issue.wcag.includes(sc)),
    );
    const base = { issue, candidates, findings: [] as Finding[] };
    if (!candidates.length) return { ...base, status: 'missed', reason: 'no-candidates' };
    if (issue.selector) {
      const hits = candidates.filter((f) =>
        selectorsMatch(f.target.selector, issue.selector as string),
      );
      return hits.length
        ? { ...base, findings: hits, status: 'matched', reason: 'selector' }
        : { ...base, status: 'missed', reason: 'selector-mismatch' };
    }
    const decision = confirmed.get(issue.id);
    if (decision === 'none') return { ...base, status: 'missed', reason: 'confirmed-none' };
    if (decision) {
      const hit = candidates.find((f) => f.id === decision);
      return hit
        ? { ...base, findings: [hit], status: 'matched', reason: 'confirmed' }
        : { ...base, status: 'pending', reason: 'stale' };
    }
    return { ...base, status: 'pending', reason: 'unconfirmed' };
  });
}

export const MAPPING_INSTRUCTIONS =
  'For each issue, set "match" to the id of the candidate finding that reports it, or to "none" if no candidate does. Leave null to decide later. Then run the import again with --mapping <this file>.';

/**
 * The mapping file a person confirms: every issue that needs a decision (no selector in the audit
 * and at least one candidate), keeping decisions from `previous`.
 */
export function buildAuditMapping(
  audit: string,
  matches: readonly AuditMatch[],
  previous?: AuditMapping,
): AuditMapping {
  const kept = new Map(previous?.issues.map((m) => [m.issue, m.match]) ?? []);
  return {
    audit,
    instructions: MAPPING_INSTRUCTIONS,
    issues: matches
      .filter((m) => !m.issue.selector && m.candidates.length)
      .map((m) => {
        const prior = kept.get(m.issue.id) ?? null;
        return {
          issue: m.issue.id,
          page: m.issue.page,
          wcag: m.issue.wcag,
          description: m.issue.description,
          // A stale pick (finding gone) goes back to undecided.
          match: m.reason === 'stale' ? null : prior,
          candidates: m.candidates.map(toCandidate),
        };
      }),
  };
}

export interface AuditScore {
  audit: string;
  generatedAt: string;
  pages: number;
  issues: number;
  matched: number;
  missed: number;
  /** Issues with candidates nobody has confirmed yet. */
  pending: number;
  /** matched / (matched + missed): recall over the decided issues; null when none are decided. */
  recall: number | null;
  /** matched / issues: the lowest recall can be once pending issues are decided. */
  recallLow: number;
  /** (matched + pending) / issues: the highest it can be. */
  recallHigh: number;
  /**
   * Over decided issues, per criterion: an issue counts under every criterion it lists, and as
   * matched under one only when its matching finding cites it (rule in `../criteria.ts`).
   */
  bySc: Record<string, Ratio>;
  /** Over decided issues, keyed by the audit's severity ("(none)" when not given). */
  bySeverity: Record<string, Ratio>;
  /** For matched issues: which layers reported them. */
  foundBy: Record<string, number>;
  /**
   * Findings on the audited pages that match no audit issue, by tier. An audit is a sample, not a
   * full list, so these are not counted as false positives: review them.
   */
  notInAudit: Record<Tier, number>;
  reasons: Record<AuditReason, number>;
  missedIssues: Array<{
    id: string;
    page: string;
    wcag: string[];
    reason: AuditReason;
    description: string;
  }>;
  pendingIssues: Array<{ id: string; page: string; wcag: string[]; candidates: number }>;
}

/** Scores matched audit issues. `findingsByPage` is the same map given to `matchAudit`. */
export function scoreAudit(
  audit: string,
  matches: readonly AuditMatch[],
  findingsByPage: ReadonlyMap<string, readonly Finding[]>,
  now: Date = new Date(),
): AuditScore {
  const count = (s: AuditStatus) => matches.filter((m) => m.status === s).length;
  const matched = count('matched');
  const missed = count('missed');
  const pending = count('pending');
  const tally = (key: (m: AuditMatch) => string) => {
    const acc: Record<string, { e: number; m: number }> = {};
    for (const m of matches) {
      if (m.status === 'pending') continue;
      const k = key(m);
      acc[k] ??= { e: 0, m: 0 };
      acc[k].e++;
      if (m.status === 'matched') acc[k].m++;
    }
    return acc;
  };
  const toRatios = (
    acc: Record<string, { e: number; m: number }>,
    cmp?: (a: string, b: string) => number,
  ) =>
    Object.fromEntries(
      Object.entries(acc)
        .sort(([a], [b]) => (cmp ? cmp(a, b) : a.localeCompare(b)))
        .map(([k, v]) => [k, { expected: v.e, matched: v.m, recall: v.e ? round(v.m / v.e) : 1 }]),
    );
  const bySc: CriterionTally = {};
  for (const m of matches)
    if (m.status !== 'pending')
      tallyCriteria(bySc, m.issue.wcag, m.status === 'matched' ? m.findings : []);
  const foundBy: Record<string, number> = {};
  for (const m of matches)
    for (const layer of new Set(m.findings.map((f) => layerOf(f.engine))))
      foundBy[layer] = (foundBy[layer] ?? 0) + 1;
  const used = new Set(matches.flatMap((m) => m.findings.map((f) => f.id)));
  const auditedPages = new Set(matches.map((m) => pageKey(m.issue.page)));
  const notInAudit: Record<Tier, number> = { violation: 0, likely: 0, 'needs-review': 0 };
  for (const page of auditedPages)
    for (const f of findingsByPage.get(page) ?? []) if (!used.has(f.id)) notInAudit[f.tier]++;
  const reasons = {
    selector: 0,
    'selector-mismatch': 0,
    'no-candidates': 0,
    confirmed: 0,
    'confirmed-none': 0,
    unconfirmed: 0,
    stale: 0,
  } satisfies Record<AuditReason, number>;
  for (const m of matches) reasons[m.reason]++;
  const total = matches.length;
  return {
    audit,
    generatedAt: now.toISOString(),
    pages: auditedPages.size,
    issues: total,
    matched,
    missed,
    pending,
    recall: matched + missed ? round(matched / (matched + missed)) : null,
    recallLow: total ? round(matched / total) : 0,
    recallHigh: total ? round((matched + pending) / total) : 0,
    bySc: toRatios(bySc, compareSc),
    bySeverity: toRatios(tally((m) => m.issue.severity ?? '(none)')),
    foundBy: Object.fromEntries(Object.entries(foundBy).sort(([a], [b]) => a.localeCompare(b))),
    notInAudit,
    reasons,
    missedIssues: matches
      .filter((m) => m.status === 'missed')
      .map((m) => ({
        id: m.issue.id,
        page: m.issue.page,
        wcag: m.issue.wcag,
        reason: m.reason,
        description: m.issue.description,
      })),
    pendingIssues: matches
      .filter((m) => m.status === 'pending')
      .map((m) => ({
        id: m.issue.id,
        page: m.issue.page,
        wcag: m.issue.wcag,
        candidates: m.candidates.length,
      })),
  };
}

const pct = (n: number | null) => (n === null ? 'n/a' : `${(n * 100).toFixed(1)}%`);

/** Markdown summary of an audit score. */
export function auditScoreToMarkdown(s: AuditScore): string {
  const lines = [
    `# Clear A11Y vs. human audit: ${s.audit}`,
    '',
    `Generated ${s.generatedAt}. ${s.issues} audit issues on ${s.pages} page(s). Scored locally; nothing was sent anywhere.`,
    '',
    '| Metric | Value |',
    '|---|---|',
    `| Recall over decided issues | ${pct(s.recall)} (${s.matched}/${s.matched + s.missed}) |`,
    `| Waiting for confirmation in the mapping file | ${s.pending} |`,
    `| Recall range once those are decided | ${pct(s.recallLow)} to ${pct(s.recallHigh)} |`,
    `| Findings not in the audit (review: audit gaps or false positives) | violation ${s.notInAudit.violation}, likely ${s.notInAudit.likely}, needs-review ${s.notInAudit['needs-review']} |`,
    '',
    '## How issues were decided',
    '',
    '| Reason | Issues |',
    '|---|---|',
    ...Object.entries(s.reasons)
      .filter(([, n]) => n)
      .map(([r, n]) => `| ${r} | ${n} |`),
    '',
    '## Recall by WCAG success criterion (decided issues)',
    '',
    '| SC | Recall | Matched / decided |',
    '|---|---|---|',
    ...Object.entries(s.bySc).map(
      ([sc, v]) => `| ${sc} | ${pct(v.recall)} | ${v.matched}/${v.expected} |`,
    ),
    '',
    '## Recall by severity (decided issues)',
    '',
    '| Severity | Recall | Matched / decided |',
    '|---|---|---|',
    ...Object.entries(s.bySeverity).map(
      ([k, v]) => `| ${k} | ${pct(v.recall)} | ${v.matched}/${v.expected} |`,
    ),
    '',
    '## Found by layer',
    '',
    '| Layer | Issues |',
    '|---|---|',
    ...(Object.keys(s.foundBy).length
      ? Object.entries(s.foundBy).map(([l, n]) => `| ${l} | ${n} |`)
      : ['| (none) | 0 |']),
  ];
  if (s.missedIssues.length) {
    lines.push('', '## Missed', '');
    for (const m of s.missedIssues)
      lines.push(`- \`${m.id}\` ${m.page} (${m.wcag.join(', ')}, ${m.reason}): ${m.description}`);
  }
  if (s.pendingIssues.length) {
    lines.push('', '## Waiting for confirmation', '');
    for (const m of s.pendingIssues)
      lines.push(
        `- \`${m.id}\` ${m.page} (${m.wcag.join(', ')}): ${m.candidates} candidate finding(s)`,
      );
  }
  return lines.join('\n') + '\n';
}
