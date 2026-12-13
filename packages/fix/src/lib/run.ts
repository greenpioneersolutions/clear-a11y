import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join, posix } from 'node:path';
import {
  resolveConfig,
  stableHash,
  type ClearA11yConfigInput,
  type FixConfig,
  type ScanResult,
  type Tier,
} from '@clear-a11y/core';
import { createProvider, draftFix, type AiProvider, type FixDraftInput } from '@clear-a11y/ai';
import {
  fixBundle,
  readRepoSource,
  renderFixBundle,
  sourceLanguage,
  type FixBundle,
} from '@clear-a11y/knowledge';
import { applyEdits } from './edits.js';
import { checkPatch } from './guard.js';
import { unifiedDiff } from './diff.js';
import { selectTargets, type FixTarget, type Selection } from './select.js';
import { verifyPatch, type RetestFn, type Verification } from './verify.js';
import { createScratchWorktree } from './workspace.js';
import {
  AlreadyProposedError,
  GitHubPullRequests,
  gitPrefix,
  originRepo,
  type PullRequestResult,
} from './github.js';
import { pullRequestBody, pullRequestTitle, commitMessage } from './pr.js';

export type FixOutcome = 'kept' | 'dropped' | 'skipped' | 'error';

export interface FixItem {
  key: string;
  file: string;
  line: number;
  component?: string;
  tier: Tier;
  findingIds: string[];
  ruleIds: string[];
  outcome: FixOutcome;
  /** Plain sentence: what happened. */
  reason: string;
  /** The model's explanation of its change (AI-generated). */
  explanation?: string;
  confidence?: number;
  model?: string;
  /** The drafted change, also for dropped patches (for review). */
  diff?: string;
  changed?: { added: number; removed: number };
  guard?: string[];
  verification?: Verification;
  /** The .patch file written for a kept fix. */
  patchFile?: string;
  pullRequest?: PullRequestResult;
  /** Why no pull request was opened for a kept fix. */
  pullRequestNote?: string;
}

export interface FixRun {
  report: string;
  repoRoot: string;
  provider: string;
  generatedAt: string;
  selection: Selection['left'] & { locations: number };
  items: FixItem[];
  counts: Record<FixOutcome, number> & { drafted: number };
  /** Kept ÷ locations tried; null when nothing was tried. */
  successRate: number | null;
  /** Kept ÷ patches drafted (how often a drafted patch passed the guard and retest). */
  verifiedRate: number | null;
  /** Where the patches and the summary were written. */
  outDir?: string;
}

export interface FixOptions {
  report: ScanResult;
  /** Path of the report (its file name goes into retest and the summary). */
  reportPath: string;
  /** Where the repo is now. Default: the path recorded in the report. */
  repoRoot?: string;
  config?: ClearA11yConfigInput;
  /** The model. Default: the provider configured in the config's `ai` section. */
  provider?: AiProvider;
  /** Overrides of the config's `fix` section. */
  tiers?: Tier[];
  max?: number;
  findingIds?: string[];
  /** Write patches and the summary here (created). */
  outDir?: string;
  /** Open draft pull requests for kept fixes. */
  pullRequests?: boolean;
  /** Repository for pull requests (`owner/repo`); default: config, then the origin remote. */
  repo?: string;
  base?: string;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  retestFn?: RetestFn;
  /** Progress lines. */
  log?: (line: string) => void;
}

const REPO_PREFIX = 'repo:';

/** The repo root a report was scanned from, when it is a repo report. */
export function reportRepoRoot(report: Pick<ScanResult, 'targets'>): string | undefined {
  const t = report.targets.find((x) => x.startsWith(REPO_PREFIX));
  return t?.slice(REPO_PREFIX.length);
}

/** Model input from a fix bundle. */
export function draftInput(bundle: FixBundle): FixDraftInput {
  if (!bundle.source) throw new Error('the bundle has no source');
  return {
    file: bundle.location.file,
    line: bundle.location.line,
    language: sourceLanguage(bundle.location.file),
    problems: bundle.findings.map((f) => ({
      ruleId: f.ruleId,
      wcag: f.wcag,
      message: f.message,
      ...(f.fix ? { fix: f.fix } : {}),
    })),
    howToFix: bundle.rules
      .map(
        (r) =>
          `${r.ruleTitle} (${r.ruleId}${r.guideRuleId ? `, guidance from ${r.guideRuleId}, which found the same barrier` : ''}): ${r.howToFix}${r.correctPattern ? `\n\nCorrect pattern (produces no findings):\n\n${r.correctPattern}` : ''}`,
      )
      .join('\n\n'),
    correctPattern: bundle.correctPattern
      .filter((p): p is typeof p & { code: string } => Boolean(p.code))
      .slice(0, 3)
      .map((p) => ({ path: p.path, code: p.code })),
    source: { firstLine: bundle.source.firstLine, text: bundle.source.text },
  };
}

const slug = (file: string) =>
  basename(file)
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'file';

/** Stable name for a location: `avatar-3-1a2b3c4d`. Same location, same name, every run. */
export const fixName = (t: FixTarget) =>
  `${slug(t.file)}-${t.line}-${stableHash(`${t.key}|${t.findings.map((f) => f.ruleId).join(',')}`).slice(0, 8)}`;

const base = (t: FixTarget): Omit<FixItem, 'outcome' | 'reason'> => ({
  key: t.key,
  file: t.file,
  line: t.line,
  ...(t.component ? { component: t.component } : {}),
  tier: t.tier,
  findingIds: t.findings.map((f) => f.id),
  ruleIds: [...new Set(t.findings.map((f) => f.ruleId))],
});

function summarize(items: FixItem[]): Pick<FixRun, 'counts' | 'successRate' | 'verifiedRate'> {
  const counts = { kept: 0, dropped: 0, skipped: 0, error: 0, drafted: 0 };
  for (const i of items) {
    counts[i.outcome]++;
    if (i.diff) counts.drafted++;
  }
  const rate = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 1000 : null);
  return {
    counts,
    successRate: rate(counts.kept, items.length),
    verifiedRate: rate(counts.kept, counts.drafted),
  };
}

/**
 * Drafts, checks and verifies a fix for each selected location (ADR 0025): fix bundle → model
 * draft → apply in a scratch worktree → patch guard → retest. Kept fixes are written as .patch
 * files and, when asked, opened as draft pull requests. Nothing touches the user's checkout.
 */
export async function runFix(options: FixOptions): Promise<FixRun> {
  const config = resolveConfig(options.config);
  const fix: FixConfig = config.fix;
  const log = options.log ?? (() => undefined);
  const provider =
    options.provider ??
    createProvider(options.config?.ai ?? {}, { env: options.env ?? process.env });
  const repoRoot = options.repoRoot ?? reportRepoRoot(options.report);
  if (!repoRoot)
    throw new Error(
      'This report is not a repo scan. `clear-a11y fix` drafts fixes for findings with a source location: scan the repo with `clear-a11y scan <repo-path>`.',
    );
  const selection = selectTargets(options.report, {
    tiers: options.tiers ?? fix.tiers,
    max: Math.min(options.max ?? fix.maxFixes, 50),
    ...(options.findingIds ? { findingIds: options.findingIds } : {}),
  });
  const items: FixItem[] = [];
  const reportFile = basename(options.reportPath);

  let prs: GitHubPullRequests | undefined;
  let prefix = '';
  if (options.pullRequests) {
    const repo = options.repo ?? fix.github.repo ?? (await originRepo(repoRoot));
    if (!repo)
      throw new Error(
        'Set fix.github.repo (owner/repo) in the config: the repo has no GitHub origin remote to read it from.',
      );
    prs = new GitHubPullRequests(
      repo,
      { ...fix.github, ...(options.base ? { base: options.base } : {}) },
      { env: options.env ?? process.env, ...(options.fetch ? { fetch: options.fetch } : {}) },
    );
    prefix = await gitPrefix(repoRoot);
  }

  const worktree = selection.targets.length ? await createScratchWorktree(repoRoot) : undefined;
  try {
    for (const [n, target] of selection.targets.entries()) {
      log(
        `[${n + 1}/${selection.targets.length}] ${target.key} (${target.findings.map((f) => f.ruleId).join(', ')})`,
      );
      const item = await fixOne(target, {
        ...options,
        provider,
        repoRoot,
        reportFile,
        fix,
        worktree: (worktree as { dir: string }).dir,
      });
      if (item.outcome === 'kept' && prs) {
        try {
          item.pullRequest = await prs.open({
            path: posix.join(prefix, target.file),
            original: (item as KeptItem).original,
            patched: (item as KeptItem).patched,
            branchName: fixName(target),
            title: pullRequestTitle(item),
            body: pullRequestBody(item, { provider: provider.name, report: reportFile }),
            commitMessage: commitMessage(item),
          });
        } catch (e) {
          if (e instanceof AlreadyProposedError) item.pullRequestNote = e.message;
          else {
            item.outcome = 'error';
            item.reason = `Verified, but opening the pull request failed: ${(e as Error).message}`;
          }
        }
      }
      delete (item as Partial<KeptItem>).original;
      delete (item as Partial<KeptItem>).patched;
      items.push(item);
      log(`  ${item.outcome}: ${item.reason}${item.pullRequest ? ` ${item.pullRequest.url}` : ''}`);
    }
  } finally {
    await worktree?.cleanup();
  }

  const run: FixRun = {
    report: reportFile,
    repoRoot: '.',
    provider: provider.name,
    generatedAt: new Date().toISOString(),
    selection: { ...selection.left, locations: selection.targets.length },
    items,
    ...summarize(items),
  };
  if (options.outDir) await writeOutputs(run, options.outDir);
  return run;
}

type KeptItem = FixItem & { original: string; patched: string };

async function fixOne(
  target: FixTarget,
  ctx: FixOptions & {
    provider: AiProvider;
    repoRoot: string;
    reportFile: string;
    fix: FixConfig;
    worktree: string;
  },
): Promise<FixItem> {
  const item = base(target);
  const src = await readRepoSource(ctx.repoRoot, target.file);
  if ('error' in src) return { ...item, outcome: 'skipped', reason: `Not drafted: ${src.error}.` };
  const bundle = fixBundle(target.findings[0] as FixTarget['findings'][number], {
    findings: target.findings,
    sourceText: src.text,
    contextLines: ctx.fix.contextLines,
    reportPath: ctx.reportFile,
  });
  const draft = await draftFix(ctx.provider, draftInput(bundle));
  if (draft.status !== 'drafted')
    return {
      ...item,
      outcome: draft.status === 'failed' ? 'error' : 'skipped',
      reason: `${draft.status === 'failed' ? 'Draft failed' : 'Not drafted'}: ${draft.reason}`,
      ...('model' in draft && draft.model ? { model: draft.model } : {}),
    };
  const drafted = {
    ...item,
    explanation: draft.explanation,
    confidence: draft.confidence,
    model: draft.model,
  };
  const source = bundle.source as NonNullable<FixBundle['source']>;
  const applied = applyEdits(src.text, draft.edits, {
    first: source.firstLine,
    last: source.lastLine,
  });
  if (!applied.ok) return { ...drafted, outcome: 'dropped', reason: `Dropped: ${applied.reason}.` };
  const diff = unifiedDiff(target.file, src.text, applied.text);
  const guard = checkPatch(src.text, applied.text, { maxChangedLines: ctx.fix.maxChangedLines });
  const withDiff = { ...drafted, diff, changed: { added: guard.added, removed: guard.removed } };
  if (!guard.ok)
    return {
      ...withDiff,
      outcome: 'dropped',
      guard: guard.reasons,
      reason: `Dropped by the patch guard: the patch ${guard.reasons.join('; ')}.`,
    };
  const verification = await verifyPatch({
    report: ctx.report,
    reportFile: ctx.reportFile,
    worktree: ctx.worktree,
    target,
    original: src.text,
    patched: applied.text,
    ...(ctx.config ? { config: ctx.config } : {}),
    ...(ctx.retestFn ? { retestFn: ctx.retestFn } : {}),
  });
  if (!verification.ok)
    return { ...withDiff, outcome: 'dropped', verification, reason: verification.reason };
  const kept: KeptItem = {
    ...withDiff,
    outcome: 'kept',
    verification,
    reason: verification.reason,
    original: src.text,
    patched: applied.text,
  };
  return kept;
}

/** Writes `NN-<name>.patch` per kept fix, `fix-summary.md` and `fix-summary.json`. */
async function writeOutputs(run: FixRun, outDir: string): Promise<void> {
  await mkdir(outDir, { recursive: true });
  let n = 0;
  for (const item of run.items) {
    if (item.outcome !== 'kept' || !item.diff) continue;
    n++;
    const file = `${String(n).padStart(2, '0')}-${slug(item.file)}-${item.line}.patch`;
    await writeFile(join(outDir, file), item.diff);
    item.patchFile = file;
  }
  // The summary files are shareable: no local folders in them.
  await writeFile(join(outDir, 'fix-summary.json'), `${JSON.stringify(run, null, 2)}\n`);
  await writeFile(join(outDir, 'fix-summary.md'), fixSummaryMarkdown(run));
  run.outDir = outDir;
}

/** Text for one Markdown table cell: backslashes first, then pipes, on one line. */
export const tableCell = (text: string) =>
  text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

const pct = (r: number | null) => (r === null ? 'n/a' : `${Math.round(r * 1000) / 10}%`);

/** Plain summary for the terminal. */
export function fixSummaryText(run: FixRun): string {
  const lines = [
    `Fix run on ${run.report} (provider: ${run.provider})`,
    `${run.selection.locations} location${run.selection.locations === 1 ? '' : 's'} tried · ${run.counts.drafted} patch${run.counts.drafted === 1 ? '' : 'es'} drafted · ${run.counts.kept} kept · ${run.counts.dropped} dropped · ${run.counts.skipped} skipped${run.counts.error ? ` · ${run.counts.error} errors` : ''}`,
    `Fix success rate: ${pct(run.successRate)} of locations; ${pct(run.verifiedRate)} of drafted patches passed the guard and retest.`,
    '',
  ];
  const mark: Record<FixOutcome, string> = { kept: '✓', dropped: '✗', skipped: '–', error: '!' };
  for (const i of run.items) {
    lines.push(`${mark[i.outcome]} ${i.key} ${i.ruleIds.join(', ')}`);
    lines.push(`    ${i.reason}`);
    if (i.patchFile) lines.push(`    patch: ${i.patchFile}`);
    if (i.pullRequest) lines.push(`    draft pull request: ${i.pullRequest.url}`);
    if (i.pullRequestNote) lines.push(`    ${i.pullRequestNote}`);
  }
  const left = run.selection;
  const notes = [
    left.overLimit && `${left.overLimit} finding(s) over the per-run limit (fix.maxFixes, --max)`,
    left.tier && `${left.tier} finding(s) of other tiers (fix.tiers, --tier)`,
    left.noSource && `${left.noSource} finding(s) without a source location`,
  ].filter(Boolean);
  if (notes.length) lines.push('', `Not tried: ${notes.join('; ')}.`);
  if (run.outDir) lines.push('', `Patches and fix-summary.md written to ${run.outDir}.`);
  lines.push(
    '',
    'Patches are AI-drafted and verified by retest. Review each one before applying it: git apply <file>.patch',
  );
  return `${lines.join('\n')}\n`;
}

/** The summary as Markdown, with each kept patch's diff. */
export function fixSummaryMarkdown(run: FixRun): string {
  const out = [
    '# Clear A11Y fix run',
    `Report \`${run.report}\` · provider \`${run.provider}\` · ${run.generatedAt}`,
    `**Fix success rate: ${pct(run.successRate)}** (${run.counts.kept} of ${run.items.length} locations got a verified patch). ${pct(run.verifiedRate)} of the ${run.counts.drafted} drafted patches passed the patch guard and retest.`,
    '| Location | Rules | Outcome | Why |',
    '| --- | --- | --- | --- |',
    ...run.items.map(
      (i) =>
        `| \`${i.key}\` | ${i.ruleIds.map((r) => `\`${r}\``).join(', ')} | ${i.outcome}${i.patchFile ? ` (\`${i.patchFile}\`)` : ''}${i.pullRequest ? ` ([#${i.pullRequest.number}](${i.pullRequest.url}))` : ''} | ${tableCell(i.reason)} |`,
    ),
  ];
  for (const i of run.items.filter((x) => x.outcome === 'kept' && x.diff))
    out.push(`## \`${i.key}\``, '```diff', (i.diff as string).trimEnd(), '```');
  out.push(
    '> Patches are drafted by an AI model and kept only when the patch guard passes and a retest proves every finding at the location resolved with no new findings. A person reviews each one; Clear A11Y never pushes to the default branch and never merges.',
  );
  return `${out.join('\n\n')}\n`;
}

/** Fix context bundles for an agent, with no AI: one Markdown file per location. */
export async function writeContextBundles(options: {
  report: ScanResult;
  reportPath: string;
  repoRoot?: string;
  config?: ClearA11yConfigInput;
  tiers?: Tier[];
  max?: number;
  findingIds?: string[];
  outDir: string;
}): Promise<{ files: string[]; selection: Selection }> {
  const fix = resolveConfig(options.config).fix;
  const repoRoot = options.repoRoot ?? reportRepoRoot(options.report);
  if (!repoRoot) throw new Error('This report is not a repo scan.');
  const selection = selectTargets(options.report, {
    tiers: options.tiers ?? fix.tiers,
    max: Math.min(options.max ?? fix.maxFixes, 50),
    ...(options.findingIds ? { findingIds: options.findingIds } : {}),
  });
  await mkdir(options.outDir, { recursive: true });
  const files: string[] = [];
  for (const [n, target] of selection.targets.entries()) {
    const src = await readRepoSource(repoRoot, target.file);
    const bundle = fixBundle(target.findings[0] as FixTarget['findings'][number], {
      findings: target.findings,
      ...('text' in src ? { sourceText: src.text } : { sourceError: src.error }),
      contextLines: fix.contextLines,
      reportPath: basename(options.reportPath),
    });
    const file = `${String(n + 1).padStart(2, '0')}-${slug(target.file)}-${target.line}.md`;
    await writeFile(join(options.outDir, file), `${renderFixBundle(bundle)}\n`);
    files.push(file);
  }
  return { files, selection };
}
