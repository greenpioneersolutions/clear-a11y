import type { Finding, ScanIndexEntry, ScanResult } from '@clear-a11y/core';

/** A finding with sensible defaults, for tests. */
export function finding(over: Partial<Finding> & { id: string }): Finding {
  return {
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 1,
    engine: 'engine-static',
    page: { url: 'https://example.com/', state: 'default', viewport: 'desktop' },
    target: { selector: 'img' },
    evidence: {},
    message: 'Image has no text alternative.',
    ...over,
  };
}

const tierCounts = (findings: Finding[]): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const f of findings) counts[f.tier] = (counts[f.tier] ?? 0) + 1;
  return counts;
};

/** A scan result of the given pages (default state only unless `states` is given). */
export function result(
  findings: Finding[],
  pages: { url: string; viewport?: string; states?: string[]; error?: string }[] = [
    { url: 'https://example.com/' },
  ],
  over: Partial<ScanResult> = {},
): ScanResult {
  return {
    schemaVersion: 1,
    tool: { name: 'clear-a11y', version: '0.1.0' },
    startedAt: '2027-01-01T10:00:00.000Z',
    finishedAt: '2027-01-01T10:01:00.000Z',
    targets: pages.map((p) => p.url),
    pages: pages.map((p) => ({
      url: p.url,
      viewport: p.viewport ?? 'desktop',
      states: p.states ?? ['default'],
      ...(p.error ? { error: p.error } : {}),
    })),
    findings,
    errors: [],
    summary: { total: findings.length, byTier: tierCounts(findings), byEngine: {}, bySc: {} },
    ...over,
  };
}

/** An index entry for `r`, as the runner would write it. */
export function entry(r: ScanResult, over: Partial<ScanIndexEntry> = {}): ScanIndexEntry {
  return {
    v: 1,
    scanId: `s-${r.finishedAt}`,
    finishedAt: r.finishedAt,
    source: 'cli',
    target: 'url',
    report: 'report.json',
    pages: r.pages
      .filter((p) => !p.error)
      .flatMap((p) => p.states.map((state) => ({ url: p.url, state, viewport: p.viewport }))),
    optIn: [],
    counts: {
      violation: r.findings.filter((f) => f.tier === 'violation').length,
      likely: r.findings.filter((f) => f.tier === 'likely').length,
      needsReview: r.findings.filter((f) => f.tier === 'needs-review').length,
    },
    ...over,
  };
}
