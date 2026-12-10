import {
  incompletePagesField,
  resolveConfig,
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  tierAtLeast,
  type ClearA11yConfigInput,
  type Finding,
  type ScannedPage,
  type ScanResult,
  type Tier,
} from '@clear-a11y/core';
import {
  appScreenUrl,
  parseAndroidSource,
  parseIosSource,
  walk,
  type NativeNode,
  type Platform,
  type ScreenCapture,
} from '@clear-a11y/device';
import { writeReports as writeReportFiles, type ReportFormat } from '@clear-a11y/reporter';
import {
  finalizeFindings,
  incompleteFamiliesField,
  scanCaptures,
  VERSION,
} from '@clear-a11y/runner';
import { readBaseline } from './baseline.js';

export interface NativeA11yOptions {
  /** Clear A11Y config (the `native` section's fontScales/orientation don't apply: tests drive the app). */
  config?: ClearA11yConfigInput;
  /** Lowest tier that fails `expectNoViolations`. Default `violation`; `off` never fails. */
  failOn?: Tier | 'off';
  /** A previous clear-a11y JSON report: findings already in it never fail a test. */
  baseline?: string;
  /** Where `writeReports` writes. Default `.clear-a11y`. */
  outDir?: string;
  formats?: Array<'json' | 'sarif' | 'html'>;
}

/** One screen as a test runner sees it. */
export interface ScreenInput {
  platform: Platform;
  appId: string;
  /** Screen name for the report, e.g. "checkout". */
  screen: string;
  /** Raw UiAutomator2 / XCUITest page source. */
  source: string;
  /** PNG screenshot (enables contrast checks). */
  screenshot?: Uint8Array;
  /** Screenshot pixels per point (Android density / 160). Default 1. */
  scale?: number;
  /** Device label for the report. Default "device". */
  device?: string;
}

export interface NativeA11y {
  /** Scans one screen and keeps its findings for the merged report. */
  scanScreen(input: ScreenInput): Promise<Finding[]>;
  /** Findings of every screen scanned so far, deduplicated. */
  findings(): Finding[];
  /** Throws an Error listing the findings at or above `failOn` that are not in the baseline. */
  expectNoViolations(findings?: readonly Finding[]): void;
  /** Writes the merged report; returns the written file paths. */
  writeReports(): Promise<string[]>;
}

export const DEFAULT_OUT_DIR = '.clear-a11y';
export const DEFAULT_FORMATS: readonly ReportFormat[] = ['json', 'html'];
/** Most findings an `expectNoViolations` error lists; the rest are counted. */
export const MAX_LISTED_FAILURES = 20;

const PLATFORMS: readonly string[] = ['android', 'ios'] satisfies Platform[];

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Screen size in points: the root's bounds, or (when the parser gave the root no size) the extent
 * of the visible nodes.
 */
export function screenSize(root: NativeNode): { width: number; height: number } {
  if (root.bounds.width > 0 && root.bounds.height > 0) {
    return { width: root.bounds.width, height: root.bounds.height };
  }
  let width = 0;
  let height = 0;
  for (const n of walk(root)) {
    if (!n.visible) continue;
    width = Math.max(width, n.bounds.x + n.bounds.width);
    height = Math.max(height, n.bounds.y + n.bounds.height);
  }
  return { width, height };
}

/**
 * The `ScreenCapture` for one screen a test reached: its default snapshot only. Larger text sizes,
 * landscape, the keyboard walk and the platform audit are not captured, because the test, not
 * Clear A11Y, drives the app. Throws on invalid input or page source the parser cannot read.
 */
export function buildCapture(input: ScreenInput): ScreenCapture {
  const platform = input.platform;
  if (!PLATFORMS.includes(platform)) {
    throw new Error(`Clear A11Y: platform must be "android" or "ios", got "${String(platform)}".`);
  }
  const appId = typeof input.appId === 'string' ? input.appId.trim() : '';
  if (!appId) {
    throw new Error('Clear A11Y: scanScreen needs the appId (Android package or iOS bundle id).');
  }
  const screen = typeof input.screen === 'string' ? input.screen.trim() : '';
  if (!screen) {
    throw new Error('Clear A11Y: scanScreen needs a screen name for the report, e.g. "checkout".');
  }
  const scale = input.scale ?? 1;
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error(
      `Clear A11Y: scale must be a positive number of screenshot pixels per point, got ${String(scale)}.`,
    );
  }

  let root: NativeNode;
  try {
    root =
      platform === 'android'
        ? parseAndroidSource(input.source, { scale })
        : parseIosSource(input.source);
  } catch (error) {
    throw new Error(
      `Clear A11Y could not read the ${platform} page source of screen "${screen}": ${errorMessage(error)}`,
      { cause: error },
    );
  }

  const size = screenSize(root);
  return {
    platform,
    appId,
    screen,
    url: appScreenUrl(appId, screen),
    device: input.device?.trim() || 'device',
    default: {
      platform,
      root,
      screen: size,
      scale,
      ...(input.screenshot?.length ? { screenshot: input.screenshot } : {}),
      orientation: size.width > size.height ? 'landscape' : 'portrait',
      fontScale: 1,
    },
    fontScaled: [],
  };
}

/** Findings that fail a test: at or above `failOn`, and not already in the baseline. */
export function failingFindings(
  findings: readonly Finding[],
  failOn: Tier | 'off',
  baseline: ReadonlySet<string> = new Set(),
): Finding[] {
  if (failOn === 'off') return [];
  return findings.filter((f) => tierAtLeast(f.tier, failOn) && !baseline.has(f.id));
}

/**
 * A readable failure message: one entry per finding (tier, rule, WCAG SCs, element, state,
 * message, screen URL), at most `max` of them, then a count of the rest.
 */
export function describeFailures(
  findings: readonly Finding[],
  failOn: Tier,
  max = MAX_LISTED_FAILURES,
): string {
  const one = findings.length === 1;
  const what =
    failOn === 'violation'
      ? `violation${one ? '' : 's'}`
      : `finding${one ? '' : 's'} at "${failOn}" or above`;
  const head = `Clear A11Y found ${findings.length} accessibility ${what}:`;
  const lines = findings.slice(0, max).map((f) => {
    const sc = f.wcag.length ? ` (WCAG ${f.wcag.join(', ')})` : '';
    const state = f.page.state === 'default' ? '' : ` [${f.page.state}]`;
    return `  - [${f.tier}] ${f.ruleId}${sc} ${f.target.selector}${state}\n    ${f.message}\n    on ${f.page.url}`;
  });
  const more = findings.length > max ? [`  ...and ${findings.length - max} more.`] : [];
  return [head, ...lines, ...more].join('\n');
}

const uniqueBy = <T>(items: readonly T[], key: (item: T) => string): T[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/** Merges pages by URL and viewport, keeping every state any scan saw. */
function mergePages(pages: readonly ScannedPage[]): ScannedPage[] {
  const byKey = new Map<string, ScannedPage>();
  for (const p of pages) {
    const key = `${p.viewport} ${p.url}`;
    const seen = byKey.get(key);
    if (!seen) {
      byKey.set(key, { ...p, states: [...p.states] });
      continue;
    }
    for (const s of p.states) if (!seen.states.includes(s)) seen.states.push(s);
    if (!seen.title && p.title) seen.title = p.title;
    // A screen that was scanned once was scanned; keep an error only if every scan failed.
    if (seen.error && !p.error) delete seen.error;
  }
  return [...byKey.values()];
}

/**
 * Merges the results of scanning screens one at a time into one `ScanResult`: findings
 * deduplicated by id (the most confident copy wins, as in a CLI scan), pages merged by URL and
 * viewport, errors and pass records deduplicated, the summary recomputed. Incomplete page views
 * (`incompletePages`, one per key) and incomplete opt-in families (`incompleteFamilies`, the union
 * in `OPT_IN_FAMILIES` order) are carried, so a gap in one screen's scan still keeps its findings
 * from counting as fixed (ADR 0026).
 */
export function mergeScanResults(
  results: readonly ScanResult[],
  meta: { startedAt: string; finishedAt: string },
): ScanResult {
  const findings = finalizeFindings(results.flatMap((r) => r.findings));
  const resolved = uniqueBy(
    results.flatMap((r) => r.resolved ?? []),
    (r) => r.finding.id,
  );
  const checked = uniqueBy(
    results.flatMap((r) => r.checked ?? []),
    (c) => JSON.stringify(c),
  );
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: VERSION },
    startedAt: meta.startedAt,
    finishedAt: meta.finishedAt,
    targets: [...new Set(results.flatMap((r) => r.targets))],
    pages: mergePages(results.flatMap((r) => r.pages)),
    findings,
    errors: uniqueBy(
      results.flatMap((r) => r.errors),
      (e) => JSON.stringify(e),
    ),
    summary: summarize(findings, resolved),
    resolved,
    ...(checked.length ? { checked } : {}),
    ...incompletePagesField(results.flatMap((r) => r.incompletePages ?? [])),
    ...incompleteFamiliesField(results.flatMap((r) => r.incompleteFamilies ?? [])),
  };
}

/**
 * The test-runner-neutral entry point: give it the page source (and a screenshot) of each screen
 * your test reaches, assert with `expectNoViolations`, and write one merged report at the end.
 * Throws when `options.config` is not a valid Clear A11Y config.
 */
export function createNativeA11y(options: NativeA11yOptions = {}): NativeA11y {
  const config = resolveConfig(options.config);
  const failOn: Tier | 'off' = options.failOn ?? config.failOn;
  const outDir = options.outDir ?? DEFAULT_OUT_DIR;
  const formats: readonly ReportFormat[] = options.formats ?? DEFAULT_FORMATS;
  const results: ScanResult[] = [];
  let startedAt: string | undefined;
  let baseline: ReadonlySet<string> | undefined;

  // Read once, and only when an assertion needs it.
  const knownIds = (): ReadonlySet<string> =>
    (baseline ??= options.baseline ? readBaseline(options.baseline) : new Set<string>());
  const findings = (): Finding[] => finalizeFindings(results.flatMap((r) => r.findings));

  return {
    async scanScreen(input) {
      const capture = buildCapture(input);
      startedAt ??= new Date().toISOString();
      const result = await scanCaptures([capture], { config, outDir });
      results.push(result);
      return result.findings;
    },
    findings,
    expectNoViolations(list) {
      if (failOn === 'off') return;
      const failing = failingFindings(list ?? findings(), failOn, knownIds());
      if (failing.length) throw new Error(describeFailures(failing, failOn));
    },
    async writeReports() {
      const finishedAt = new Date().toISOString();
      const merged = mergeScanResults(results, { startedAt: startedAt ?? finishedAt, finishedAt });
      const written = await writeReportFiles(merged, outDir, formats);
      return written.map((w) => w.path);
    },
  };
}
