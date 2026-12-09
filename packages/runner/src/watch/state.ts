import { summarize, type ScanResult } from '@clear-a11y/core';
import { incompleteFamiliesField } from '../incomplete-families.js';
import { incompletePagesField } from '../incomplete-pages.js';

/**
 * The latest scan of every URL watch mode has seen. Each run replaces the entries of the URLs it
 * scanned; `baselineFor` gives the previous state of just those URLs, so a diff never reports
 * findings on routes that were not re-scanned.
 */
export class WatchState {
  private readonly byUrl = new Map<string, ScanResult>();

  /** True when `url` was scanned before. */
  has(url: string): boolean {
    return this.byUrl.has(url);
  }

  /** Records a run: for every URL it scanned, its pages, findings and errors replace the old ones. */
  record(result: ScanResult, urls: readonly string[]): void {
    for (const url of urls) this.byUrl.set(url, onlyUrl(result, url));
  }

  /** The previous state of these URLs, or undefined when none was scanned before. */
  baselineFor(urls: readonly string[]): ScanResult | undefined {
    const parts = urls.flatMap((u) => this.byUrl.get(u) ?? []);
    return parts.length ? merge(parts) : undefined;
  }

  /** Everything seen so far, for report.json. Undefined before the first run. */
  snapshot(): ScanResult | undefined {
    const parts = [...this.byUrl.values()];
    return parts.length ? merge(parts) : undefined;
  }
}

function onlyUrl(result: ScanResult, url: string): ScanResult {
  const findings = result.findings.filter((f) => f.page.url === url);
  const resolved = result.resolved?.filter((r) => r.finding.page.url === url);
  const { incompletePages, ...rest } = result;
  return {
    ...rest,
    ...incompletePagesField(incompletePages?.filter((p) => p.url === url)),
    targets: [url],
    pages: result.pages.filter((p) => p.url === url),
    findings,
    errors: result.errors.filter((e) => e.url === url),
    summary: summarize(findings, resolved),
    ...(resolved ? { resolved } : {}),
  };
}

function merge(parts: readonly ScanResult[]): ScanResult {
  const first = parts[0] as ScanResult;
  const findings = parts.flatMap((p) => p.findings);
  const resolved = parts.flatMap((p) => p.resolved ?? []);
  const times = (k: 'startedAt' | 'finishedAt') => parts.map((p) => p[k]).sort();
  const { incompleteFamilies: _first, incompletePages: _firstPages, ...rest } = first;
  return {
    ...rest,
    // A family that did not finish for any URL did not finish for the watch session (ADR 0026).
    ...incompleteFamiliesField(parts.flatMap((p) => p.incompleteFamilies ?? [])),
    // Each URL keeps the page views its latest run left incomplete.
    ...incompletePagesField(parts.flatMap((p) => p.incompletePages ?? [])),
    startedAt: times('startedAt')[0] ?? first.startedAt,
    finishedAt: times('finishedAt').at(-1) ?? first.finishedAt,
    targets: parts.flatMap((p) => p.targets),
    pages: parts.flatMap((p) => p.pages),
    findings,
    errors: parts.flatMap((p) => p.errors),
    summary: summarize(findings, resolved),
    resolved,
  };
}
