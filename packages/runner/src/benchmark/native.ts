import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  compareSc,
  getSuccessCriterion,
  resolveConfig,
  type Finding,
  type Tier,
} from '@clear-a11y/core';
import { loadCaptures, type Platform } from '@clear-a11y/device';
import { z } from 'zod';
import { scanCaptures } from '../app/scan-app.js';
import { tallyCriteria, type CriterionTally } from './criteria.js';
import { round } from './score.js';
import type { Ratio } from './types.js';

const PLATFORMS = ['android', 'ios'] as const satisfies readonly Platform[];

/**
 * Ground truth for one fixture app screen: `fixtures/expected-native/<screen>.json`.
 *
 * An issue matches a finding on the same screen with an overlapping WCAG SC and, when the issue
 * names a `target` (a testID), the finding's selector is `id=<target>`.
 */
export const NativeExpectedIssueSchema = z.object({
  id: z.string(),
  /** Rule we expect to fire (informational; matching uses screen, SC and target). */
  rule: z.string().optional(),
  /** First SC is the primary one used for recall-by-SC. */
  wcag: z.array(z.string()).min(1),
  /** testID of the element. Absent for screen-level issues (for example orientation-lock). */
  target: z.string().optional(),
  /** Platforms the issue is expected on. Defaults to both. */
  platforms: z.array(z.enum(PLATFORMS)).min(1).default(['android', 'ios']),
  description: z.string(),
});
export type NativeExpectedIssue = z.infer<typeof NativeExpectedIssueSchema>;

export const NativeExpectedSchema = z
  .object({
    $schema: z.string().optional(),
    /** Screen name, as in `clearfixture://screen/<name>` and the last segment of the page URL. */
    screen: z.string().min(1),
    title: z.string(),
    /** A screen with no barriers: any finding on it is noise. */
    correctPattern: z.boolean(),
    issues: z.array(NativeExpectedIssueSchema),
  })
  .refine((d) => !d.correctPattern || d.issues.length === 0, {
    message: 'a correct-pattern screen has no issues',
  });
export type NativeExpected = z.infer<typeof NativeExpectedSchema>;

/** The screen name of a finding: the last path segment of its `app://<appId>/<screen>` URL. */
function screenOfUrl(url: string): string {
  const path = url.split(/[?#]/)[0] ?? '';
  const parts = path.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

/** Whether `finding` is the expected issue on `screen`. */
export function nativeFindingMatchesIssue(
  finding: Finding,
  issue: NativeExpectedIssue,
  screen: string,
): boolean {
  if (screenOfUrl(finding.page.url) !== screen) return false;
  if (!finding.wcag.some((sc) => issue.wcag.includes(sc))) return false;
  if (issue.target !== undefined && finding.target.selector !== `id=${issue.target}`) return false;
  return true;
}

export interface NativePlatformResult {
  screens: number;
  expectedIssues: number;
  matchedIssues: number;
  recall: number;
  violation: {
    total: number;
    truePositive: number;
    falsePositive: number;
    precision: number | null;
  };
  findings: { total: number; byTier: Record<Tier, number> };
  /** Per criterion, counting every criterion an issue lists (rule in `criteria.ts`). */
  bySc: Record<string, Ratio>;
  byScreen: Record<string, Ratio>;
  missed: Array<{ screen: string; id: string; wcag: string[]; description: string }>;
  falsePositives: Array<{ screen: string; ruleId: string; selector: string; message: string }>;
  /** Findings of any tier on correct-pattern screens. */
  correctPatternNoise: Array<{ screen: string; ruleId: string; selector: string; tier: Tier }>;
}

export interface NativeBenchmarkResult {
  /** Why the layer was not measured. `platforms` is then empty. */
  skipped?: string;
  platforms: Partial<Record<Platform, NativePlatformResult>>;
}

export interface NativeBenchmarkEntry {
  platform: Platform;
  expected: NativeExpected;
  /** Findings from this platform's scan of the screen. */
  findings: readonly Finding[];
}

const ratio = (e: number, m: number): Ratio => ({
  expected: e,
  matched: m,
  recall: e === 0 ? 1 : round(m / e),
});

function emptyPlatform(): NativePlatformResult {
  return {
    screens: 0,
    expectedIssues: 0,
    matchedIssues: 0,
    recall: 0,
    violation: { total: 0, truePositive: 0, falsePositive: 0, precision: null },
    findings: { total: 0, byTier: { violation: 0, likely: 0, 'needs-review': 0 } },
    bySc: {},
    byScreen: {},
    missed: [],
    falsePositives: [],
    correctPatternNoise: [],
  };
}

function scorePlatform(entries: readonly NativeBenchmarkEntry[]): NativePlatformResult {
  const r = emptyPlatform();
  const bySc: CriterionTally = {};
  const byScreen: Record<string, { e: number; m: number }> = {};
  r.screens = entries.length;
  for (const { platform, expected, findings } of entries) {
    const screen = expected.screen;
    // Only the issues expected on this platform count (iOS keyboard walks are not supported).
    const issues = expected.issues.filter((i) => i.platforms.includes(platform));
    byScreen[screen] ??= { e: 0, m: 0 };
    for (const f of findings) {
      r.findings.total++;
      r.findings.byTier[f.tier]++;
      if (expected.correctPattern)
        r.correctPatternNoise.push({
          screen,
          ruleId: f.ruleId,
          selector: f.target.selector,
          tier: f.tier,
        });
      if (f.tier !== 'violation') continue;
      r.violation.total++;
      if (issues.some((i) => nativeFindingMatchesIssue(f, i, screen))) r.violation.truePositive++;
      else
        r.falsePositives.push({
          screen,
          ruleId: f.ruleId,
          selector: f.target.selector,
          message: f.message,
        });
    }
    for (const issue of issues) {
      const hits = findings.filter((f) => nativeFindingMatchesIssue(f, issue, screen));
      tallyCriteria(bySc, issue.wcag, hits);
      r.expectedIssues++;
      byScreen[screen].e++;
      if (hits.length) {
        r.matchedIssues++;
        byScreen[screen].m++;
      } else
        r.missed.push({ screen, id: issue.id, wcag: issue.wcag, description: issue.description });
    }
  }
  r.recall = r.expectedIssues === 0 ? 0 : round(r.matchedIssues / r.expectedIssues);
  r.violation.falsePositive = r.violation.total - r.violation.truePositive;
  r.violation.precision =
    r.violation.total === 0 ? null : round(r.violation.truePositive / r.violation.total);
  r.bySc = Object.fromEntries(
    Object.entries(bySc)
      .sort(([a], [b]) => compareSc(a, b))
      .map(([k, v]) => [k, ratio(v.e, v.m)]),
  );
  r.byScreen = Object.fromEntries(
    Object.entries(byScreen)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, ratio(v.e, v.m)]),
  );
  return r;
}

/** Scores native findings against the expected-native files, per platform. Pure. */
export function scoreNativeBenchmark(
  entries: readonly NativeBenchmarkEntry[],
): NativeBenchmarkResult {
  const platforms: Partial<Record<Platform, NativePlatformResult>> = {};
  for (const platform of PLATFORMS) {
    const mine = entries.filter((e) => e.platform === platform);
    if (mine.length) platforms[platform] = scorePlatform(mine);
  }
  return { platforms };
}

/** Loads every `<dir>/*.json` expected-native file. */
export async function loadNativeExpected(dir: string): Promise<NativeExpected[]> {
  const files = (await readdir(dir).catch(() => [] as string[]))
    .filter((f) => f.endsWith('.json'))
    .sort();
  return Promise.all(
    files.map(async (file) => {
      const parsed = NativeExpectedSchema.safeParse(
        JSON.parse(await readFile(join(dir, file), 'utf-8')),
      );
      if (!parsed.success) throw new Error(`expected-native/${file}: ${parsed.error.message}`);
      return parsed.data;
    }),
  );
}

/**
 * Scans the recorded captures (no device) with the native engines and scores the findings.
 * Returns a skipped result when nothing was recorded yet, so the benchmark runs everywhere.
 */
export async function runNativeBenchmark(options: {
  recordedDir: string;
  expectedDir: string;
  platforms?: readonly Platform[];
  onScreen?: (platform: Platform, screen: string, findings: number) => void;
}): Promise<NativeBenchmarkResult> {
  const expected = await loadNativeExpected(options.expectedDir);
  const wanted = options.platforms ?? PLATFORMS;
  const entries: NativeBenchmarkEntry[] = [];
  let anyCaptures = false;
  for (const platform of wanted) {
    const captures = await loadCaptures(options.recordedDir, platform);
    if (!captures.length) continue;
    anyCaptures = true;
    const result = await scanCaptures(captures, { config: resolveConfig({}) });
    for (const e of expected) {
      const findings = result.findings.filter((f) => screenOfUrl(f.page.url) === e.screen);
      entries.push({ platform, expected: e, findings });
      options.onScreen?.(platform, e.screen, findings.length);
    }
  }
  if (!anyCaptures)
    return { skipped: 'no recorded captures in fixtures/native/recorded', platforms: {} };
  return scoreNativeBenchmark(entries);
}

const pct = (n: number | null) => (n === null ? 'n/a' : `${(n * 100).toFixed(1)}%`);

/** Markdown section for the native layer, appended to the benchmark report (no timestamps). */
export function nativeBenchmarkToMarkdown(r: NativeBenchmarkResult): string {
  const lines: string[] = ['## Native layer (recorded app screens)', ''];
  const measured = PLATFORMS.filter((p) => r.platforms[p]);
  if (r.skipped || !measured.length) {
    lines.push(
      `Not measured: ${r.skipped ?? 'no platform was scored'}. Record captures with \`clear-a11y scan app://... --record\` to measure this layer.`,
      '',
    );
    return lines.join('\n');
  }
  lines.push(
    'Fixture app screens recorded on a device or simulator, scanned offline by the native engines and scored by screen, element (testID) and WCAG SC. Separate from the site numbers above.',
    '',
  );
  for (const platform of measured) {
    const p = r.platforms[platform] as NativePlatformResult;
    lines.push(
      `### ${platform === 'ios' ? 'iOS' : 'Android'}`,
      '',
      '| Metric | Value |',
      '|---|---|',
      `| Recall (any tier) | ${pct(p.recall)} (${p.matchedIssues}/${p.expectedIssues}) |`,
      `| Precision of \`violation\` | ${pct(p.violation.precision)} (${p.violation.truePositive}/${p.violation.total}) |`,
      `| Findings | ${p.findings.total} (violation ${p.findings.byTier.violation}, likely ${p.findings.byTier.likely}, needs-review ${p.findings.byTier['needs-review']}) |`,
      `| Noise in correct-pattern screens | ${p.correctPatternNoise.length} |`,
      '',
      '| Screen | Recall | Matched / expected |',
      '|---|---|---|',
      ...Object.entries(p.byScreen).map(
        ([k, v]) => `| ${k} | ${pct(v.recall)} | ${v.matched}/${v.expected} |`,
      ),
      '',
      '| SC | Title | Recall | Matched / expected |',
      '|---|---|---|---|',
      ...Object.entries(p.bySc).map(
        ([sc, v]) =>
          `| ${sc} | ${getSuccessCriterion(sc)?.title ?? ''} | ${pct(v.recall)} | ${v.matched}/${v.expected} |`,
      ),
    );
    if (p.falsePositives.length) {
      lines.push('', `#### ${platform} false positives (violation tier)`, '');
      for (const f of p.falsePositives)
        lines.push(`- \`${f.screen}\` ${f.selector} ${f.ruleId}: ${f.message}`);
    }
    if (p.correctPatternNoise.length) {
      lines.push('', `#### ${platform} findings on correct-pattern screens`, '');
      for (const f of p.correctPatternNoise)
        lines.push(`- \`${f.screen}\` ${f.selector} ${f.ruleId} [${f.tier}]`);
    }
    if (p.missed.length) {
      lines.push('', `#### ${platform} issues missed`, '');
      for (const m of p.missed)
        lines.push(`- \`${m.screen}\` (${m.wcag.join(', ')}): ${m.description}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
