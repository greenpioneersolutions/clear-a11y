import {
  DEFAULT_ZOOM_WALK_MAX_STOPS,
  isTabWalkTiming,
  type FixtureBenchmarkOptions,
  type TabWalkPart,
  type TabWalkTiming,
} from '@clear-a11y/runner';

/**
 * What the runner's zoom Tab walk costs in the seeded benchmark (#507). The walk (rules
 * `keyboard/reflow-tab-stop-lost` and `keyboard/text-resize-tab-stop-lost`) runs by default; the
 * runner writes one `TAB_WALK_TIMING` log line for its pre-check, its walk at the scan viewport and
 * each zoom layout. The benchmark collects those lines and reports the 320 px walk's time next to
 * the walk at the scan viewport, in `latest.md`, `latest.json` (`timing.tabWalk`) and the CI job
 * summary. Timings vary from run to run and are never scored.
 */

type BenchLogger = NonNullable<FixtureBenchmarkOptions['log']>;

/** One timing line, with the fixture page path instead of the served URL. */
export interface TabWalkTimingEntry extends Omit<TabWalkTiming, 'url'> {
  page: string;
}

/** The fixture page of a served URL: its path without the leading slash (pure). */
export function pageOfUrl(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname).replace(/^\/+/, '');
  } catch {
    return url;
  }
}

/**
 * A logger for the scanner that keeps the runner's Tab walk timing lines and drops every other
 * line, as the default silent logger does.
 */
export function createTabWalkTimingLog(): { log: BenchLogger; entries: TabWalkTimingEntry[] } {
  const entries: TabWalkTimingEntry[] = [];
  const ignore = () => undefined;
  return {
    entries,
    log: {
      debug: ignore,
      warn: ignore,
      error: ignore,
      info(message, data) {
        if (!isTabWalkTiming(message, data)) return;
        const { url, ...rest } = data;
        entries.push({ ...pickTiming(rest), page: pageOfUrl(url) });
      },
    },
  };
}

/** Only the fields of a timing line, so stray keys don't end up in the shard file. */
function pickTiming(d: Omit<TabWalkTiming, 'url'>): Omit<TabWalkTiming, 'url'> {
  return {
    viewport: d.viewport,
    state: d.state,
    part: d.part,
    ms: Math.max(0, Math.round(d.ms)),
    ...(typeof d.walkMs === 'number' ? { walkMs: Math.max(0, Math.round(d.walkMs)) } : {}),
    ...(typeof d.stops === 'number' ? { stops: d.stops } : {}),
    ...(typeof d.end === 'string' ? { end: d.end } : {}),
    ...(typeof d.ran === 'boolean' ? { ran: d.ran } : {}),
    ...(typeof d.skipped === 'string' ? { skipped: d.skipped } : {}),
  };
}

/** The walk layouts, in report order. */
export const WALK_PARTS = ['scan', 'reflow', 'text-size'] as const satisfies readonly TabWalkPart[];
export type WalkPart = (typeof WALK_PARTS)[number];

/** One viewport and layout of the summary. */
export interface TabWalkLayoutRow {
  viewport: string;
  part: WalkPart;
  /** Walks that ran. */
  walks: number;
  /** Layouts not walked (time budget, no replay left, or the layout couldn't be made). */
  skipped: number;
  /** Walks that used every allowed Tab press (`keyboard.zoomWalkMaxStops`). */
  capped: number;
  /** The Tab presses alone, summed over page views, in ms. */
  walkMs: number;
  /** The whole layout (switching to it and back, toggles, reloads), summed, in ms. */
  totalMs: number;
  /** `walkMs / walks`, rounded. */
  meanWalkMs: number;
  /** Longest single walk, in ms. */
  maxWalkMs: number;
  /** The page view with the longest walk. */
  slowest?: { page: string; state: string; ms: number };
}

/** One shard of a sharded run. */
export interface TabWalkShardRow {
  index: number;
  /** Wall time of the shard's site scan, in ms. */
  siteScanMs: number;
  /** The whole step (pre-checks and every layout), summed over page views, in ms. */
  stepMs: number;
  /** The 320 px layouts, summed, in ms. */
  reflowMs: number;
}

/** `timing.tabWalk` in `latest.json`. */
export interface TabWalkTimingSummary {
  /** The Tab presses each walk may use (`keyboard.zoomWalkMaxStops`; the benchmark's default). */
  maxStops: number;
  /** Pages scanned at the same time: summed times are higher than wall time by about this much. */
  concurrency: number;
  /** Page views the pre-check looked at, and those it let walk. */
  pageViews: number;
  walkedPageViews: number;
  /** Pre-checks, summed, in ms. */
  precheckMs: number;
  /** The whole step (pre-checks and every layout), summed, in ms. */
  stepMs: number;
  /** Wall time of the site scan (summed over shards in a sharded run), in ms. */
  siteScanMs?: number;
  rows: TabWalkLayoutRow[];
  shards?: TabWalkShardRow[];
}

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** The step's summed time over these entries: pre-checks and every layout, in ms (pure). */
const stepMsOf = (entries: readonly TabWalkTimingEntry[]) => sum(entries.map((e) => e.ms));

/**
 * The summary of a run's timing lines (pure). Rows are grouped by viewport (in first-seen order)
 * and layout (scan, 320 px, 200% text); a layout with no line at a viewport has no row.
 */
export function summarizeTabWalkTiming(
  entries: readonly TabWalkTimingEntry[],
  options: {
    concurrency: number;
    siteScanMs?: number;
    shards?: { index: number; siteScanMs: number; entries: readonly TabWalkTimingEntry[] }[];
    maxStops?: number;
  },
): TabWalkTimingSummary {
  const prechecks = entries.filter((e) => e.part === 'precheck');
  const viewports = [...new Set(entries.map((e) => e.viewport))];
  const rows: TabWalkLayoutRow[] = [];
  for (const viewport of viewports) {
    for (const part of WALK_PARTS) {
      const lines = entries.filter((e) => e.viewport === viewport && e.part === part);
      if (!lines.length) continue;
      const walked = lines.filter((e) => !e.skipped);
      const walkTimes = walked.map((e) => e.walkMs ?? e.ms);
      const slowest = walked.reduce<TabWalkTimingEntry | undefined>(
        (best, e) => (!best || (e.walkMs ?? e.ms) > (best.walkMs ?? best.ms) ? e : best),
        undefined,
      );
      rows.push({
        viewport,
        part,
        walks: walked.length,
        skipped: lines.length - walked.length,
        capped: walked.filter((e) => e.end === 'max').length,
        walkMs: sum(walkTimes),
        totalMs: stepMsOf(lines),
        meanWalkMs: walked.length ? Math.round(sum(walkTimes) / walked.length) : 0,
        maxWalkMs: walkTimes.length ? Math.max(...walkTimes) : 0,
        ...(slowest
          ? {
              slowest: {
                page: slowest.page,
                state: slowest.state,
                ms: slowest.walkMs ?? slowest.ms,
              },
            }
          : {}),
      });
    }
  }
  const shards = options.shards
    ?.map((s) => ({
      index: s.index,
      siteScanMs: s.siteScanMs,
      stepMs: stepMsOf(s.entries),
      reflowMs: stepMsOf(s.entries.filter((e) => e.part === 'reflow')),
    }))
    .sort((a, b) => a.index - b.index);
  const siteScanMs =
    options.siteScanMs ?? (shards ? sum(shards.map((s) => s.siteScanMs)) : undefined);
  return {
    maxStops: options.maxStops ?? DEFAULT_ZOOM_WALK_MAX_STOPS,
    concurrency: options.concurrency,
    pageViews: prechecks.length,
    walkedPageViews: prechecks.filter((e) => e.ran === true).length,
    precheckMs: stepMsOf(prechecks),
    stepMs: stepMsOf(entries),
    ...(siteScanMs !== undefined ? { siteScanMs } : {}),
    rows,
    ...(shards?.length ? { shards } : {}),
  };
}

/** `1234` -> `1.2 s`, `420` -> `0.42 s`. */
export const seconds = (ms: number): string =>
  ms >= 1_000 ? `${(ms / 1_000).toFixed(1)} s` : `${(ms / 1_000).toFixed(2)} s`;

const LAYOUT_LABEL: Record<WalkPart, string> = {
  scan: 'Scan viewport',
  reflow: '320 × 256 CSS px',
  'text-size': '200% text',
};

/** Pipes and line breaks in page paths would break a table row. */
const cell = (text: string) => text.replace(/[|\r\n]/g, ' ');

/** The "Tab walk time" section of `latest.md` (pure). */
export function tabWalkTimingToMarkdown(s: TabWalkTimingSummary): string {
  const out: string[] = ['## Tab walk time at 320 CSS px (#507)', ''];
  out.push(
    `The runner walks the Tab order again at 320 × 256 CSS px and with text at 200%, and compares it with the walk at the scan viewport (\`keyboard/reflow-tab-stop-lost\`, \`keyboard/text-resize-tab-stop-lost\`). It runs by default. A read-only pre-check let it walk ${s.walkedPageViews} of ${s.pageViews} page views. Each walk stops after ${s.maxStops} Tab presses (\`keyboard.zoomWalkMaxStops\`). Times are summed over page views; pages are scanned ${s.concurrency} at a time, so they cost less wall time than the sums. Timings vary from run to run and are not scored.`,
    '',
  );
  if (!s.rows.length) {
    out.push('No Tab walk ran in this run.', '');
    return out.join('\n');
  }
  out.push(
    '| Viewport | Layout | Walks | Skipped | Hit the cap | Walk time | With layout change and toggles | Mean walk | Longest walk |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  );
  for (const r of s.rows) {
    const longest = r.slowest
      ? `${seconds(r.maxWalkMs)} (${cell(r.slowest.page)}${r.slowest.state !== 'default' ? ` [${cell(r.slowest.state)}]` : ''})`
      : 'n/a';
    out.push(
      `| ${cell(r.viewport)} | ${LAYOUT_LABEL[r.part]} | ${r.walks} | ${r.skipped} | ${r.capped} | ${seconds(r.walkMs)} | ${seconds(r.totalMs)} | ${seconds(r.meanWalkMs)} | ${longest} |`,
    );
  }
  out.push('');
  const reflow = s.rows.filter((r) => r.part === 'reflow');
  const scan = s.rows.filter((r) => r.part === 'scan');
  const reflowTotal = sum(reflow.map((r) => r.totalMs));
  const scanTotal = sum(scan.map((r) => r.walkMs));
  out.push(
    `320 px layouts: ${seconds(reflowTotal)} summed, against ${seconds(scanTotal)} for the walks at the scan viewport. ` +
      `Whole step (pre-checks ${seconds(s.precheckMs)} and every layout): ${seconds(s.stepMs)} summed` +
      (s.siteScanMs
        ? `; the site scan took ${seconds(s.siteScanMs)} of wall time${s.shards ? ' (shards added up)' : ''}.`
        : '.'),
    '',
  );
  if (s.shards?.length) {
    out.push(
      '| Shard | Site scan (wall) | Tab walk step (summed) | 320 px layouts (summed) | 320 px layouts ÷ concurrency |',
      '| ---: | ---: | ---: | ---: | ---: |',
    );
    for (const sh of s.shards)
      out.push(
        `| ${sh.index} | ${seconds(sh.siteScanMs)} | ${seconds(sh.stepMs)} | ${seconds(sh.reflowMs)} | ${seconds(Math.round(sh.reflowMs / Math.max(1, s.concurrency)))} |`,
      );
    out.push(
      '',
      'The last column estimates the wall time the 320 px layouts add to a shard, assuming the pages running at the same time overlap fully.',
      '',
    );
  }
  return out.join('\n');
}

/** One console line for the summary. */
export function tabWalkTimingLine(s: TabWalkTimingSummary): string {
  const reflow = sum(s.rows.filter((r) => r.part === 'reflow').map((r) => r.totalMs));
  const scan = sum(s.rows.filter((r) => r.part === 'scan').map((r) => r.walkMs));
  return (
    `Tab walk: ${s.walkedPageViews}/${s.pageViews} page views walked · ` +
    `scan viewport ${seconds(scan)} · 320 px ${seconds(reflow)} · whole step ${seconds(s.stepMs)} (summed, ${s.concurrency} pages at a time)`
  );
}
