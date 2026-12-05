import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  FIXED_STATUSES,
  type ClearA11yConfigInput,
  type RetestStatus,
  type ScanResult,
  type Tier,
} from '@clear-a11y/core';
import { retest } from '@clear-a11y/runner';
import type { FixTarget } from './select.js';

/** New findings of these tiers make a patch fail verification. */
export const BLOCKING_TIERS: readonly Tier[] = ['violation', 'likely'];

export type RetestFn = typeof retest;

export interface Verification {
  ok: boolean;
  /** Plain sentence: why the patch was kept or dropped. */
  reason: string;
  /** Retest status of each target finding. */
  statuses: {
    findingId: string;
    ruleId: string;
    status: RetestStatus | 'missing';
    note?: string;
  }[];
  /** Findings the patched code has that the report didn't. */
  newFindings: {
    id: string;
    ruleId: string;
    tier: Tier;
    file?: string;
    line?: number;
    message: string;
  }[];
}

export interface VerifyOptions {
  report: ScanResult;
  /** The report's file name (recorded by retest). */
  reportFile: string;
  /** The scratch worktree. */
  worktree: string;
  target: FixTarget;
  /** The target file's original and patched content. */
  original: string;
  patched: string;
  config?: ClearA11yConfigInput;
  retestFn?: RetestFn;
}

/**
 * Writes the patched file into the scratch worktree, retests the report there (ADR 0016) and puts
 * the original back. A patch passes only when every finding at the location is resolved (or
 * resolved differently) and no new violation or likely finding appears anywhere in the repo.
 */
export async function verifyPatch(options: VerifyOptions): Promise<Verification> {
  const { target } = options;
  const path = join(options.worktree, target.file);
  const outDir = await mkdtemp(join(tmpdir(), 'clear-a11y-fix-retest-'));
  await writeFile(path, options.patched);
  let result: ScanResult;
  try {
    result = await (options.retestFn ?? retest)({
      previous: options.report,
      previousFile: options.reportFile,
      repoPath: options.worktree,
      ...(options.config ? { config: options.config } : {}),
      outDir,
    });
  } finally {
    await writeFile(path, options.original);
    await rm(outDir, { recursive: true, force: true });
  }
  const items = new Map((result.retest?.items ?? []).map((i) => [i.previous.id, i]));
  const statuses = target.findings.map((f) => {
    const item = items.get(f.id);
    return {
      findingId: f.id,
      ruleId: f.ruleId,
      status: item?.status ?? ('missing' as const),
      ...(item?.note ? { note: item.note } : {}),
    };
  });
  const fresh = new Set(result.retest?.newFindingIds ?? []);
  const newFindings = result.findings
    .filter((f) => fresh.has(f.id) && BLOCKING_TIERS.includes(f.tier))
    .map((f) => ({
      id: f.id,
      ruleId: f.ruleId,
      tier: f.tier,
      ...(f.source ? { file: f.source.file, line: f.source.line } : {}),
      message: f.message,
    }));
  const open = statuses.filter(
    (s) => s.status === 'missing' || !FIXED_STATUSES.includes(s.status as RetestStatus),
  );
  const reasons: string[] = [];
  if (open.length)
    reasons.push(`retest still finds ${open.map((s) => `${s.ruleId} (${s.status})`).join(', ')}`);
  if (newFindings.length)
    reasons.push(
      `the patch adds ${newFindings.length} new finding${newFindings.length === 1 ? '' : 's'}: ${newFindings
        .map((f) => `${f.ruleId} (${f.tier})`)
        .join(', ')}`,
    );
  return {
    ok: reasons.length === 0,
    reason: reasons.length
      ? `Dropped: ${reasons.join('; ')}.`
      : `Verified: retest says ${statuses.map((s) => `${s.ruleId} ${s.status}`).join(', ')}, and no new findings.`,
    statuses,
    newFindings,
  };
}
