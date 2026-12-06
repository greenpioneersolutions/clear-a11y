import { randomUUID } from 'node:crypto';
import {
  isValidRepoName,
  RUN_EVENT_MAX_FINDINGS,
  RUN_EVENT_V1_SCHEMA_VERSION,
  RunEventV1Schema,
  stableHash,
  type RunEventV1,
  type RunEventTargetType,
  type ScanResult,
} from '@clear-a11y/core';

export interface RunEventContext {
  target: RunEventTargetType;
  /** Repo name (`acme/checkout-web`). Dropped when it isn't a plain name. */
  repo?: string;
  /** Git commit hash. Dropped when it isn't a hex hash. */
  commit?: string;
  /** For tests. Default: a random UUID. */
  runId?: string;
  /** For tests. Default: the scan's `finishedAt`. */
  timestamp?: string;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SC = /^\d\.\d{1,2}\.\d{1,2}$/;
const RULE_ID = /^[a-z0-9][a-z0-9._/-]{0,119}$/i;

/** Distinct page URLs (each page counts once across viewports and states). */
function pageCount(result: ScanResult): number {
  return new Set(result.pages.map((p) => p.url)).size;
}

/**
 * Builds the run event for a finished scan (ADR 0004). Copies only counts, finding ids, rule ids
 * and tiers: nothing from the page (URLs, titles, selectors, names, messages, evidence, source
 * paths) ever goes into the event. The result is validated against the strict `RunEventSchema`.
 */
export function buildRunEvent(result: ScanResult, context: RunEventContext): RunEventV1 {
  const byTier = { violation: 0, likely: 0, 'needs-review': 0 };
  const bySc: Record<string, number> = {};
  for (const f of result.findings) {
    byTier[f.tier]++;
    for (const sc of f.wcag) if (SC.test(sc)) bySc[sc] = (bySc[sc] ?? 0) + 1;
  }
  const findings = result.findings
    .filter((f) => RULE_ID.test(f.ruleId))
    .map((f) => ({
      // Finding ids are stable hashes already; anything else is hashed so it can't carry text.
      id: SAFE_ID.test(f.id) ? f.id : stableHash(f.id),
      ruleId: f.ruleId,
      tier: f.tier,
    }));
  const repo = {
    ...(context.repo && isValidRepoName(context.repo) ? { name: context.repo } : {}),
    ...(context.commit && /^[0-9a-f]{7,64}$/.test(context.commit)
      ? { commit: context.commit }
      : {}),
  };
  const finishedAt = new Date(result.finishedAt);
  const timestamp =
    context.timestamp ??
    (Number.isNaN(finishedAt.getTime()) ? new Date() : finishedAt).toISOString();
  return RunEventV1Schema.parse({
    schemaVersion: RUN_EVENT_V1_SCHEMA_VERSION,
    runId: context.runId ?? randomUUID(),
    timestamp,
    tool: {
      name: 'clear-a11y',
      version: /^[0-9A-Za-z.+-]{1,40}$/.test(result.tool.version) ? result.tool.version : 'unknown',
    },
    ...(Object.keys(repo).length ? { repo } : {}),
    target: { type: context.target, pages: pageCount(result) },
    counts: { total: result.findings.length, byTier, bySc },
    findings: findings.slice(0, RUN_EVENT_MAX_FINDINGS),
    ...(findings.length > RUN_EVENT_MAX_FINDINGS ? { truncated: true } : {}),
  });
}
