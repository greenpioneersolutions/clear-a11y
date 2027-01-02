import { createHash } from 'node:crypto';
import {
  FIXED_STATUSES,
  LIFECYCLE_SOURCES,
  ScanIndexEntrySchema,
  ScanResultSchema,
  type Finding,
  type IncompletePage,
  type OptInFamily,
  type PageViewKey,
  type ScanError,
  type ScanIndexEntry,
  type ScanResult,
} from '@clear-a11y/core';
import { normalizeUrl } from './url.js';

/** How a page view's state was covered by the scan, from its index entry. */
export type SnapshotCoverage = 'covered' | 'incomplete' | 'scanned' | 'not-loaded';

/** One state of a page view in a scan. */
export interface PreparedSnapshot {
  state: string;
  coverage: SnapshotCoverage;
  findings: Finding[];
}

/** One page at one viewport in a scan. URLs are normalized throughout (`normalizeUrl`). */
export interface PreparedView {
  url: string;
  site?: string;
  viewport: string;
  loadedStates: string[];
  errors: ScanError[];
  incompletePages: IncompletePage[];
  retestFixed: string[];
  snapshots: PreparedSnapshot[];
}

/** A scan ready to store: validated, hashed and split into page views. */
export interface PreparedScan {
  /** SHA-256 of the `report.json` text, so the same report never makes two scans. */
  id: string;
  report: ScanResult;
  entry?: ScanIndexEntry;
  /** May mark findings fixed: an index entry from a lifecycle source (ADR 0026, ADR 0031). */
  lifecycle: boolean;
  narrowed?: string;
  optIn: OptInFamily[];
  finishedAt: string;
  views: PreparedView[];
}

export class InvalidScanError extends Error {
  override name = 'InvalidScanError';
}

const describeIssues = (issues: readonly { path: PropertyKey[]; message: string }[]) =>
  issues
    .slice(0, 5)
    .map((i) => `${i.path.map(String).join('.') || 'value'}: ${i.message}`)
    .join('; ');

const viewKey = (url: string, viewport: string) => JSON.stringify([url, viewport]);
const stateKey = (key: PageViewKey) => JSON.stringify([key.url, key.state, key.viewport]);

/** SHA-256 hex of a report's text. */
export const reportId = (reportJson: string): string =>
  createHash('sha256').update(reportJson).digest('hex');

/**
 * Validates a report (and its index entry, when there is one) and splits it into page views with
 * normalized URLs. Throws `InvalidScanError` when either doesn't match its schema.
 *
 * Without an index entry (a report folder from before the index, RFC 0002), the scan is stored
 * and its findings open or reopen, but it never marks anything fixed: nothing says how it was
 * narrowed or which source ran it.
 */
export function prepareScan(reportJson: string, entryInput?: unknown): PreparedScan {
  let raw: unknown;
  try {
    raw = JSON.parse(reportJson);
  } catch (err) {
    throw new InvalidScanError(`report.json is not JSON: ${(err as Error).message}`);
  }
  const parsed = ScanResultSchema.safeParse(raw);
  if (!parsed.success) {
    throw new InvalidScanError(`Invalid report.json (${describeIssues(parsed.error.issues)}).`);
  }
  const report = parsed.data;

  let entry: ScanIndexEntry | undefined;
  if (entryInput !== undefined) {
    const e = ScanIndexEntrySchema.safeParse(entryInput);
    if (!e.success) {
      throw new InvalidScanError(`Invalid scan index entry (${describeIssues(e.error.issues)}).`);
    }
    entry = e.data;
  }

  const norm = (url: string) => normalizeUrl(url);
  const views = new Map<string, PreparedView>();
  const viewFor = (rawUrl: string, viewport: string): PreparedView => {
    const { url, site } = norm(rawUrl);
    const key = viewKey(url, viewport);
    let view = views.get(key);
    if (!view) {
      view = {
        url,
        ...(site ? { site } : {}),
        viewport,
        loadedStates: [],
        errors: [],
        incompletePages: [],
        retestFixed: [],
        snapshots: [],
      };
      views.set(key, view);
    }
    return view;
  };
  const snapshotFor = (view: PreparedView, state: string): PreparedSnapshot => {
    let snap = view.snapshots.find((s) => s.state === state);
    if (!snap) {
      snap = { state, coverage: 'not-loaded', findings: [] };
      view.snapshots.push(snap);
    }
    return snap;
  };
  const addUnique = (list: string[], value: string) => {
    if (!list.includes(value)) list.push(value);
  };

  for (const page of report.pages) {
    const view = viewFor(page.url, page.viewport);
    for (const state of page.states) {
      snapshotFor(view, state);
      if (!page.error) addUnique(view.loadedStates, state);
    }
  }
  for (const e of report.errors) {
    const view = viewFor(e.url, e.viewport);
    view.errors.push({ ...e, url: view.url });
  }
  for (const p of report.incompletePages ?? []) {
    const view = viewFor(p.url, p.viewport);
    view.incompletePages.push({ ...p, url: view.url });
  }
  for (const f of report.findings) {
    const view = viewFor(f.page.url, f.page.viewport);
    snapshotFor(view, f.page.state).findings.push({ ...f, page: { ...f.page, url: view.url } });
  }
  for (const item of report.retest?.items ?? []) {
    if (!FIXED_STATUSES.includes(item.status)) continue;
    const prev = item.previous.page;
    addUnique(viewFor(prev.url, prev.viewport).retestFixed, item.previous.id);
  }

  // Coverage per state, from the index entry (normalized like everything else).
  const covered = new Set(
    (entry?.pages ?? []).map((k) => stateKey({ ...k, url: norm(k.url).url })),
  );
  const incomplete = new Set(
    (entry?.incomplete ?? []).map((k) => stateKey({ ...k, url: norm(k.url).url })),
  );
  for (const view of views.values()) {
    for (const snap of view.snapshots) {
      const key = stateKey({ url: view.url, state: snap.state, viewport: view.viewport });
      if (covered.has(key)) snap.coverage = 'covered';
      else if (incomplete.has(key)) snap.coverage = 'incomplete';
      else if (view.loadedStates.includes(snap.state)) snap.coverage = 'scanned';
    }
  }

  return {
    id: reportId(reportJson),
    report,
    ...(entry ? { entry } : {}),
    lifecycle: entry !== undefined && LIFECYCLE_SOURCES.includes(entry.source),
    ...(entry?.narrowed ? { narrowed: entry.narrowed } : {}),
    optIn: [...(entry?.optIn ?? [])],
    finishedAt: entry?.finishedAt ?? report.finishedAt,
    views: [...views.values()],
  };
}
