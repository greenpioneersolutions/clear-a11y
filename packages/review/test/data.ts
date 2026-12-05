import {
  createFinding,
  summarize,
  type Finding,
  type FindingInput,
  type ScanResult,
} from '@clear-a11y/core';

/** Builds a finding for unit tests. Not exported from the package. */
export function finding(
  over: Partial<Omit<FindingInput, 'page'>> & {
    url?: string;
    state?: string;
    viewport?: string;
    selector?: string;
  } = {},
): Finding {
  const { url, state, viewport, selector, ...rest } = over;
  const tier = rest.tier ?? 'violation';
  return createFinding({
    ruleId: 'keyboard/focus-not-visible',
    wcag: ['2.4.7'],
    tier,
    confidence: 0.9,
    engine: 'engine-keyboard',
    page: {
      url: url ?? 'http://127.0.0.1:4173/a.html',
      state: state ?? 'default',
      viewport: viewport ?? 'desktop',
    },
    target: { selector: selector ?? '#button' },
    message: 'The button has no visible focus indicator.',
    ...(tier === 'needs-review' ? { question: 'Can you see where focus is on this control?' } : {}),
    ...rest,
  });
}

export function scanResult(findings: Finding[]): ScanResult {
  return {
    schemaVersion: 1,
    tool: { name: 'clear-a11y', version: '0.1.0' },
    startedAt: '2026-12-01T10:00:00.000Z',
    finishedAt: '2026-12-01T10:01:00.000Z',
    targets: [...new Set(findings.map((f) => f.page.url))],
    pages: [],
    findings,
    errors: [],
    summary: summarize(findings),
  };
}
