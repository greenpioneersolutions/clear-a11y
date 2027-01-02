import type { Finding, ResolvedFinding, Tier } from '@clear-a11y/core';

/**
 * Reporting only (#562, prep for #502): the axe-core `target-size` findings engine-visual measured
 * and passed. The scan settles them (ADR 0034, `settleOverlapsWithPasses`): they leave
 * `findings` and go to `PageScanResult.resolved` with the pass that settled them, so the
 * benchmark never scores them. This keeps a small record of each, for the target-size
 * disagreement list. It never puts a finding back and never changes a score.
 */

/** axe-core's rule, the one a settling rule resolves. */
export const AXE_TARGET_SIZE_RULE = 'static/target-size';
/** engine-visual's rule, the settling rule of the 2.5.8 group (`SETTLING_RULES`). */
export const VISUAL_TARGET_SIZE_RULE = 'visual/target-size';

/** One axe-core target-size finding that an engine-visual pass settled. */
export interface SettledTargetSize {
  /** The page the finding was on: its URL, or its path when the collector maps it (`pageOf`). */
  page: string;
  state: string;
  viewport: string;
  selector: string;
  name?: string;
  /** axe-core's tier before the pass settled it. */
  tier: Tier;
  /** The element's own box in CSS px, as engine-visual measured it. */
  size?: { width: number; height: number };
  /** The area that takes the click, when engine-visual measured one larger than the box. */
  hitArea?: { width: number; height: number };
  /**
   * engine-visual's reason for the pass: `hit-area`, `spacing`, `inline`, `user-agent` or
   * `equivalent-href`. `unknown` when the pass didn't say.
   */
  reason: string;
  /** For `equivalent-href`: the passing control that goes to the same address. */
  equivalent?: string;
}

const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

const pair = (w: unknown, h: unknown): { width: number; height: number } | undefined => {
  const width = num(w);
  const height = num(h);
  return width === undefined || height === undefined ? undefined : { width, height };
};

const isSettled = (r: ResolvedFinding): boolean =>
  r.finding.ruleId === AXE_TARGET_SIZE_RULE && r.resolvedBy.ruleId === VISUAL_TARGET_SIZE_RULE;

/**
 * Pure: the axe-core target-size findings in `resolved` that an engine-visual `visual/target-size`
 * pass settled, with what engine-visual measured. Every other resolved finding is left out.
 * `pageOf` maps a page URL to the key the caller uses (a fixture path); the default keeps the URL.
 */
export function settledTargetSizes(
  resolved: readonly ResolvedFinding[],
  pageOf: (url: string) => string = (u) => u,
): SettledTargetSize[] {
  return resolved.filter(isSettled).map(({ finding, resolvedBy }) => {
    const data = resolvedBy.evidence?.data;
    const size = pair(data?.['width'], data?.['height']);
    const hitArea = pair(data?.['hitWidth'], data?.['hitHeight']);
    const reason = data?.['reason'];
    const equivalent = data?.['equivalent'];
    return {
      page: pageOf(finding.page.url),
      state: finding.page.state,
      viewport: finding.page.viewport,
      selector: finding.target.selector,
      ...(finding.target.name ? { name: finding.target.name } : {}),
      tier: finding.tier,
      ...(size ? { size } : {}),
      ...(hitArea ? { hitArea } : {}),
      reason: typeof reason === 'string' && reason ? reason : 'unknown',
      ...(typeof equivalent === 'string' && equivalent ? { equivalent } : {}),
    };
  });
}

/** Adds `records` to `byPage`, keyed by each record's page. */
export function addSettledTargetSizes(
  byPage: Map<string, SettledTargetSize[]>,
  records: readonly SettledTargetSize[],
): void {
  for (const r of records) byPage.set(r.page, [...(byPage.get(r.page) ?? []), r]);
}

/**
 * The findings of the two target-size rules, keyed by page. Every page keeps its key, with an
 * empty list when it has none, so a reader can count the pages it read.
 */
export function targetSizeFindings(
  byPage: ReadonlyMap<string, readonly Finding[]>,
): Map<string, Finding[]> {
  const out = new Map<string, Finding[]>();
  for (const [page, findings] of byPage)
    out.set(
      page,
      findings.filter(
        (f) => f.ruleId === AXE_TARGET_SIZE_RULE || f.ruleId === VISUAL_TARGET_SIZE_RULE,
      ),
    );
  return out;
}
