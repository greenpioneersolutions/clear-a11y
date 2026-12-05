import { TIERS, type Finding, type ScanResult, type Tier } from '@clear-a11y/core';
import { locationKey } from '@clear-a11y/knowledge';

/** Findings at one source location, fixed together by one patch. */
export interface FixTarget {
  /** `file:line`. */
  key: string;
  file: string;
  line: number;
  component?: string;
  /** The findings at this location that passed the filters, most severe first. */
  findings: Finding[];
  /** The most severe tier among them. */
  tier: Tier;
}

export interface Selection {
  targets: FixTarget[];
  /** Findings left out, and why (counts). */
  left: { noSource: number; tier: number; notAsked: number; overLimit: number };
}

export interface SelectOptions {
  tiers: readonly Tier[];
  /** Most locations per run. */
  max: number;
  /** Only locations holding one of these finding ids. */
  findingIds?: readonly string[];
}

const rank = (t: Tier) => TIERS.indexOf(t);

/**
 * Picks the locations to fix: findings with a source file and line, of the given tiers, grouped
 * by location, most severe first, then by file and line, at most `max` locations.
 */
export function selectTargets(
  report: Pick<ScanResult, 'findings'>,
  options: SelectOptions,
): Selection {
  const left = { noSource: 0, tier: 0, notAsked: 0, overLimit: 0 };
  const groups = new Map<string, Finding[]>();
  for (const f of report.findings) {
    const key = locationKey(f);
    if (!key) {
      left.noSource++;
      continue;
    }
    if (!options.tiers.includes(f.tier)) {
      left.tier++;
      continue;
    }
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  const asked = options.findingIds ? new Set(options.findingIds) : undefined;
  const all: FixTarget[] = [];
  for (const [key, list] of groups) {
    if (asked && !list.some((f) => asked.has(f.id))) {
      left.notAsked += list.length;
      continue;
    }
    const findings = [...list].sort(
      (a, b) =>
        rank(a.tier) - rank(b.tier) || a.ruleId.localeCompare(b.ruleId) || a.id.localeCompare(b.id),
    );
    const first = findings[0] as Finding;
    const src = first.source as NonNullable<Finding['source']>;
    all.push({
      key,
      file: src.file,
      line: src.line,
      ...(src.component ? { component: src.component } : {}),
      findings,
      tier: first.tier,
    });
  }
  all.sort(
    (a, b) => rank(a.tier) - rank(b.tier) || a.file.localeCompare(b.file) || a.line - b.line,
  );
  const targets = all.slice(0, options.max);
  for (const t of all.slice(options.max)) left.overLimit += t.findings.length;
  return { targets, left };
}
