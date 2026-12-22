import { randomUUID } from 'node:crypto';
import type { Finding, ScanResult } from '@clear-a11y/core';
import {
  REVIEW_SESSION_FORMAT,
  ReviewSessionSchema,
  type ReviewSession,
  type Verdict,
  type VerdictValue,
} from './schema.js';
import { alignSample, type ReviewSample } from './sample.js';
import { titleRowsFromScan, type TitleViewLike } from './titles.js';

export interface CreateSessionInput {
  result: ScanResult;
  /** Path of the report as the user gave it. */
  reportPath: string;
  tester: string;
  /** Limit the review to these page URLs. Defaults to every page with findings. */
  pages?: readonly string[];
  now?: Date;
  id?: string;
  /**
   * Title views recorded for the scan, when the caller has them (the runner's `PageTitleView`s or
   * the crawler's `TitleStep`s): they add each page's main heading to the page-title table.
   */
  titleViews?: readonly TitleViewLike[];
  /**
   * A WCAG-EM page sample (`parseSampleFile`, #183 item 4). The review then walks the sampled
   * pages in the sample's order, pages without findings included, and the audit report states the
   * sample and how much of it was reviewed. Can't be combined with `pages`: the sample sets them.
   */
  sample?: ReviewSample;
}

/** Sortable, filesystem-safe session id: `20261204-101500-1a2b3c4d`. */
export function newSessionId(now = new Date()): string {
  const stamp = now
    .toISOString()
    .replace(/\.\d+Z$/, '')
    .replace(/[-:]/g, '')
    .replace('T', '-');
  return `${stamp}-${randomUUID().slice(0, 8)}`;
}

/** Pages with findings, in the order the report lists them. */
export function pagesWithFindings(findings: readonly Finding[]): string[] {
  return [...new Set(findings.map((f) => f.page.url))];
}

export function createSession(input: CreateSessionInput): ReviewSession {
  const now = (input.now ?? new Date()).toISOString();
  const tester = input.tester.trim();
  if (!tester) throw new Error('a review session needs a tester name');
  if (input.sample && input.pages?.length) {
    throw new Error(
      'review either a sample or a list of pages, not both: the sample sets the pages',
    );
  }
  const sample = input.sample ? alignSample(input.sample, input.result) : undefined;
  const known = pagesWithFindings(input.result.findings);
  const pages = sample
    ? sample.pages.map((p) => p.url)
    : input.pages?.length
      ? [...input.pages]
      : known;
  const unknown = pages.filter((p) => !known.includes(p));
  if (input.pages?.length && unknown.length === pages.length) {
    throw new Error(
      `none of the pages in scope have findings in this report: ${unknown.join(', ')}`,
    );
  }
  const titles = titleRowsFromScan(input.result, input.titleViews);
  return ReviewSessionSchema.parse({
    format: REVIEW_SESSION_FORMAT,
    version: 1,
    id: input.id ?? newSessionId(input.now),
    tester,
    source: {
      report: input.reportPath,
      tool: input.result.tool,
      scannedAt: input.result.finishedAt,
      targets: input.result.targets,
    },
    scope: { pages },
    createdAt: now,
    updatedAt: now,
    findings: input.result.findings,
    verdicts: {},
    manual: [],
    ...(titles.length ? { titles } : {}),
    ...(sample ? { sample } : {}),
    runs: [],
  });
}

/** Findings on pages in scope. */
export function inScope(session: ReviewSession): Finding[] {
  const pages = new Set(session.scope.pages);
  return session.findings.filter((f) => pages.has(f.page.url));
}

export interface VerdictInput {
  findingId: string;
  verdict: VerdictValue;
  note?: string;
  /** Time on screen for this visit; added to earlier visits. */
  timeSpentMs?: number;
  source?: Verdict['source'];
  /** The group decision this verdict belongs to (see groups.ts). */
  group?: Verdict['group'];
  now?: Date;
}

/**
 * Records a verdict and returns the updated session (the input is not changed). Deciding again
 * replaces the verdict and adds the time. Findings are never removed and tiers never change.
 */
export function applyVerdict(session: ReviewSession, input: VerdictInput): ReviewSession {
  if (!session.findings.some((f) => f.id === input.findingId)) {
    throw new Error(`no finding ${input.findingId} in this session`);
  }
  const now = (input.now ?? new Date()).toISOString();
  const previous = session.verdicts[input.findingId];
  const note = input.note?.trim();
  const verdict: Verdict = {
    findingId: input.findingId,
    verdict: input.verdict,
    ...(note ? { note } : {}),
    decidedAt: now,
    timeSpentMs: Math.max(0, Math.round((previous?.timeSpentMs ?? 0) + (input.timeSpentMs ?? 0))),
    source: input.source ?? 'live',
    ...(input.group ? { group: input.group } : {}),
  };
  return {
    ...session,
    updatedAt: now,
    verdicts: { ...session.verdicts, [input.findingId]: verdict },
  };
}

export function addManualFinding(
  session: ReviewSession,
  finding: Finding,
  now = new Date(),
): ReviewSession {
  return { ...session, updatedAt: now.toISOString(), manual: [...session.manual, finding] };
}

export function recordRun(session: ReviewSession, startedAt: Date, endedAt: Date): ReviewSession {
  if (endedAt <= startedAt) return session;
  return {
    ...session,
    updatedAt: endedAt.toISOString(),
    runs: [...session.runs, { startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString() }],
  };
}

export function setCursor(session: ReviewSession, findingId: string | undefined): ReviewSession {
  const { cursor: _old, ...rest } = session;
  return findingId ? { ...rest, cursor: findingId } : rest;
}

export interface SessionStats {
  inScope: number;
  confirmed: number;
  rejected: number;
  skipped: number;
  pending: number;
  manual: number;
  /** Sum of live review runs. */
  totalTimeMs: number;
  /** Sum of time on screen of items decided live. */
  itemTimeMs: number;
  /**
   * Items decided live in this session (confirmed, rejected or skipped), not counting verdicts
   * applied from a group or carried from an earlier session.
   */
  liveDecided: number;
  /** Verdicts applied from a group decision to instances the tester did not see. */
  groupApplied: number;
  /** Verdicts carried from an earlier session because nothing they depend on changed (#178). */
  carried: number;
  /** itemTimeMs / liveDecided, or 0. */
  averageItemMs: number;
}

export function sessionStats(session: ReviewSession): SessionStats {
  const findings = inScope(session);
  let confirmed = 0;
  let rejected = 0;
  let skipped = 0;
  let itemTimeMs = 0;
  let liveDecided = 0;
  let groupApplied = 0;
  let carried = 0;
  for (const f of findings) {
    const v = session.verdicts[f.id];
    if (!v) continue;
    if (v.verdict === 'confirmed') confirmed++;
    else if (v.verdict === 'rejected') rejected++;
    else skipped++;
    if (v.carried) carried++;
    else if (v.group?.applied) groupApplied++;
    else if (v.source === 'live') {
      liveDecided++;
      itemTimeMs += v.timeSpentMs;
    }
  }
  const totalTimeMs = session.runs.reduce(
    (sum, r) => sum + Math.max(0, Date.parse(r.endedAt) - Date.parse(r.startedAt)),
    0,
  );
  return {
    inScope: findings.length,
    confirmed,
    rejected,
    skipped,
    pending: findings.length - confirmed - rejected - skipped,
    manual: session.manual.length,
    totalTimeMs,
    itemTimeMs,
    liveDecided,
    groupApplied,
    carried,
    averageItemMs: liveDecided ? Math.round(itemTimeMs / liveDecided) : 0,
  };
}

/** "1 h 5 min", "3 min 20 s", "12 s", "4.2 s". */
export function formatDuration(ms: number): string {
  if (ms < 9_950) return `${(Math.max(0, ms) / 1000).toFixed(1)} s`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min${s % 60 ? ` ${s % 60} s` : ''}`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}
