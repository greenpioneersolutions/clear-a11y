import { dirname, isAbsolute, resolve } from 'node:path';
import { consoleLogger } from '@clear-a11y/browser';
import {
  diffScans,
  resolveConfig,
  tierAtLeast,
  type Finding,
  type RunEventTargetType,
  type ScanResult,
  FIX_MAX_PER_RUN,
  TICKET_GROUPINGS,
  TICKET_TRACKERS,
  type ClearA11yConfigInput,
  TIERS as TIERS_LIST,
  type TicketGrouping,
  type TicketTracker,
  type Tier,
} from '@clear-a11y/core';
import {
  diffToText,
  parseFormats,
  parseScanResult,
  renderAnalyticsHtml,
  toText,
  WEBSITE_URL,
  writeReports,
  type AnalyticsDashboardData,
  type ReportFormat,
} from '@clear-a11y/reporter';
import {
  allRules,
  appRetestConfig,
  auditScoreToMarkdown,
  benchmarkToMarkdown,
  crawlCapped,
  engineKeys,
  enginesNarrowedByConfig,
  formatFlowSummary,
  isAppScanResult,
  optInFromConfig,
  parseReviewExport,
  parseRouteMap,
  repoRuntimeGaps,
  reportRun,
  retest,
  runAuditBenchmark,
  runFixtureBenchmark,
  scan,
  scanApp,
  scanNarrowing,
  scanRepo,
  scanScope,
  VERSION,
  watchRepo,
  type AppScanOptions,
  type RepoRuntimeGaps,
  type RepoRuntimeSummary,
} from '@clear-a11y/runner';
import {
  explain,
  renderRuleExplanation,
  renderWcagLookup,
  type ExplainResult,
} from '@clear-a11y/knowledge';
import {
  fixSummaryText,
  reportRepoRoot,
  runFix,
  selectTargets,
  writeContextBundles,
} from '@clear-a11y/fix';
import {
  exportTickets,
  planToText,
  type ExportTicketsResult,
  type TicketAction,
} from '@clear-a11y/tickets';
import { Command, InvalidArgumentError, Option } from 'commander';
import { z } from 'zod';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  buildConfig,
  recommendNote,
  classifyTargets,
  parseAiTool,
  parseColorSchemes,
  parseList,
  parseTier,
  type RetestFlags,
  type ScanFlags,
  type ScanTarget,
} from './options.js';
import { renderWatchEvent } from './watch-output.js';
import { addAiCommand } from './ai-check.js';
import { addConnectCommand } from './connect.js';
import { addCoverageCommand } from './coverage.js';
import { addSampleCommand } from './sample.js';
import { addFlowCommand } from './flow.js';
import { addReviewCommand } from './review.js';
import { ticketReviewLookup } from './ticket-review.js';
import { addHistoryCommand, scanIndexOption } from './history.js';

export interface Io {
  out(text: string): void;
  err(text: string): void;
  setExitCode(code: number): void;
  /** True when `out` is an interactive terminal that may get ANSI colours. */
  color?: boolean;
  /** Environment for `DO_NOT_TRACK` and the analytics token. Default: `process.env`. */
  env?: NodeJS.ProcessEnv;
  /**
   * HTTP client for `clear-a11y analytics` and for run analytics events. Default: the global
   * `fetch`. Tests pass a fake.
   */
  fetch?: AnalyticsFetch;
  /** The project folder: the scan index path (`index.path`) is relative to it. Default: `process.cwd()`. */
  cwd?: string;
}

/** The part of `fetch` that `clear-a11y analytics` uses. */
export type AnalyticsFetch = (
  url: string,
  init: RequestInit,
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const processIo: Io = {
  out: (t) => process.stdout.write(t),
  err: (t) => process.stderr.write(t),
  setExitCode: (c) => {
    process.exitCode = c;
  },
  color: Boolean(process.stdout.isTTY) && !process.env['NO_COLOR'],
};

const intArg = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new InvalidArgumentError('expected a positive integer');
  return n;
};
const wrap =
  <T>(fn: (v: string) => T) =>
  (v: string) => {
    try {
      return fn(v);
    } catch (err) {
      throw new InvalidArgumentError(err instanceof Error ? err.message : String(err));
    }
  };

/** One line about what the runtime layer of a repo scan covered (or how to enable it). */
export function runtimeNote(runtime: RepoRuntimeSummary): string {
  if (runtime.mode === 'none') return runtime.reason ?? 'Runtime checks skipped.';
  const what =
    runtime.mode === 'storybook'
      ? `${runtime.stories ?? 0} Storybook ${runtime.stories === 1 ? 'story' : 'stories'} from ${runtime.origin}`
      : `${runtime.pages} page(s) of the dev server at ${runtime.origin} (stopped after the scan)`;
  return `Repo scan: source lint plus ${what}, scanned with every enabled engine.`;
}

/** The run analytics target type (ADR 0004) for a scan target: a site is 'url'. */
export function runEventTarget(kind: ScanTarget['kind']): RunEventTargetType {
  if (kind === 'repo') return 'repo';
  if (kind === 'app') return 'app';
  return 'url';
}

export function shouldFail(findings: readonly Finding[], failOn: Tier): boolean {
  return findings.some((f) => tierAtLeast(f.tier, failOn));
}

/** Reads a previous report.json (and optionally a guided-review export) for a retest. */
export async function readPrevious(
  reportPath: string,
  reviewPath?: string,
): Promise<{
  previous: ScanResult;
  previousFile: string;
  review?: { file: string; findings: Finding[] };
}> {
  const previous = parseScanResult(await readFile(resolve(reportPath), 'utf-8'));
  const review = reviewPath
    ? {
        file: basename(reviewPath),
        findings: parseReviewExport(await readFile(resolve(reviewPath), 'utf-8')),
      }
    : undefined;
  return { previous, previousFile: basename(reportPath), ...(review ? { review } : {}) };
}

/** Prints the report (text or JSON), the written files and notes; sets the exit code. */
function finish(
  io: Io,
  result: ScanResult,
  written: readonly { format: string; path: string }[],
  flags: { json?: boolean },
  failOn: Tier,
  notes: readonly string[] = [],
): void {
  if (flags.json) io.out(JSON.stringify(result, null, 2) + '\n');
  else {
    io.out(toText(result));
    for (const note of notes) io.out(`Note: ${note}\n`);
    for (const w of written) io.out(`Wrote ${w.format}: ${w.path}\n`);
  }
  if (shouldFail(result.findings, failOn)) io.setExitCode(1);
}

/** The CLI definition. Also used to generate the CLI reference docs. */
export function createProgram(io: Io = processIo): Command {
  const program = new Command('clear-a11y')
    .description(
      'Accessibility testing that works like a human expert: keyboard, states, reflow and the accessibility tree, not just rules.',
    )
    .version(VERSION)
    .addHelpText('after', `\nLearn more about Clear A11Y: ${WEBSITE_URL}`)
    .configureOutput({ writeOut: io.out, writeErr: io.err })
    // Options belong to the command they follow, so `bench import-audit --out` is the
    // subcommand's --out, not bench's. Global options (--version) go before the command.
    .enablePositionalOptions()
    .exitOverride();

  program
    .command('scan')
    .description(
      "Scan one or more URLs, a local source repo directory, or a native app (app://<appId>), and write a report. Only the URLs you list are scanned (plus same-origin links with --crawl). A repo is linted from source and, when it has a built Storybook, every story is scanned in the browser; the repo's dev server runs only with --boot. An app is driven through Appium on an emulator, simulator or device you provide, screen by screen (--screen).",
    )
    .argument(
      '<targets...>',
      'URLs to scan, one path to a source repo, or one app://<appId> (Android package name or iOS bundle id)',
    )
    .option('-c, --config <file>', 'JSON config file (see docs: configuration)')
    .option('-o, --out <dir>', 'report directory', '.clear-a11y')
    .option(
      '-f, --format <list>',
      'report formats: json, sarif, html',
      wrap((v) => parseFormats(parseList(v))),
      ['json'],
    )
    .option(
      '--viewport <list>',
      'viewports: desktop, mobile, reflow or WIDTHxHEIGHT',
      wrap(parseList),
    )
    .option(
      '--color-scheme <list>',
      'colour schemes: light (default) or light,dark to also check contrast and focus visible with the dark scheme emulated (sets colorSchemes)',
      wrap((v) => parseColorSchemes(parseList(v))),
    )
    .option('--crawl', 'also scan same-origin pages linked from the targets')
    .option('--max-pages <n>', 'page limit when crawling', intArg)
    .addOption(
      new Option(
        '--engines <list>',
        `only run these engines (${engineKeys().join(', ')})`,
      ).argParser(wrap(parseList)),
    )
    .option(
      '--fail-on <tier>',
      'exit with code 1 when a finding at or above this tier exists: violation, likely, needs-review',
      wrap(parseTier),
    )
    .option('--no-screenshots', 'do not capture screenshot evidence')
    .option(
      '--recommend',
      'AI judges suggest better alt text, labels and messages, marked as AI-generated (sets ai.recommend; needs an AI provider)',
    )
    .option(
      '--ai <cli>',
      'run the AI judges through an AI command-line tool you are already logged into: copilot, claude (API key or cloud only) or codex (API key only). Sets ai.provider "cli"',
      wrap(parseAiTool),
    )
    .option(
      '--ai-model <id>',
      'model for the AI judges (sets ai.model), e.g. a model your Copilot plan offers',
    )
    .option('--json', 'print the JSON report to stdout instead of a summary')
    .option(
      '--trust-repo-plugins',
      "repo scans: load lint plugins from the repo's own node_modules (Angular template rules). Runs code from the repo; only for repos you trust",
    )
    .option(
      '--storybook-url <url>',
      'repo scans: read stories from a Storybook already running on this machine (http://localhost:6006/)',
    )
    .option(
      '--storybook-static <dir>',
      'repo scans: built Storybook folder inside the repo (default: a detected storybook-static/)',
    )
    .option(
      '--boot',
      "repo scans without Storybook: start the app's dev script and crawl it. Runs the repo's code on this machine; only for repos you trust. Never installs dependencies",
    )
    .option('--max-stories <n>', 'repo scans: scan at most this many stories (default 50)', intArg)
    .option(
      '--previous <report>',
      'compare with a previous report.json: every earlier finding gets a retest status (resolved, still open...) in a "Since your last report" section',
    )
    .option(
      '--review <file>',
      'with --previous: a guided-review export whose manual findings are retested too',
    )
    .option(
      '--app <path>',
      'app scans: app build to install first (.apk or .aab for Android, .app or .ipa for iOS). Omit when the app is already installed',
    )
    .option(
      '--platform <android|ios>',
      'app scans: android or ios (default: from the --app file extension)',
    )
    .option(
      '--screen <link...>',
      'app scans: deep links to scan, one per screen (repeatable), e.g. myapp://settings. Default: the screen shown after launch',
    )
    .option(
      '--appium-url <url>',
      'app scans: the Appium server that drives the device (default http://127.0.0.1:4723)',
    )
    .option(
      '--device <name>',
      'app scans: emulator, simulator or device name (default: the one Appium picks)',
    )
    .option(
      '--keyboard',
      'app scans: walk each screen with an external keyboard (Tab) to check reachability, focus visibility, order and traps (Android only)',
    )
    .option(
      '--explore',
      'app scans: tap each control once and also scan the new screens it opens, within limits. Never types text',
    )
    .option(
      '--screen-reader',
      'app scans: swipe through each screen with TalkBack and use what it says to confirm findings (Android only; needs TalkBack on the emulator)',
    )
    .option(
      '--source-root <dir>',
      'app scans: React Native source folder, so findings on elements with a testID get the file and line that sets it',
    )
    .option(
      '--record <dir>',
      'app scans: also save every screen capture (page source, screenshots) to this folder, for offline scans and the benchmark',
    )
    .option(
      '--flow <file...>',
      'URL scans: replay this recorded flow (*.flow.json) after the targets and scan the page at each of its scan steps (repeatable; adds to flows.files). Values come from ${env:CLEAR_A11Y_FLOW_...} variables or the secrets file, never from the flow file',
    )
    .action(async (targets: string[], flags: ScanFlags) => {
      const target = await classifyTargets(targets);
      if (flags.flow?.length && target.kind !== 'site')
        throw new InvalidArgumentError('--flow works with URL targets only.');
      const input = await buildConfig(flags, target.kind === 'app' ? target.appId : undefined);
      const config = resolveConfig(input);
      const outDir = isAbsolute(config.output.dir) ? config.output.dir : resolve(config.output.dir);
      const log = consoleLogger(flags.json ? 'warn' : 'info');
      const notes: string[] = [];
      const recommend = recommendNote(flags, config.ai.provider);
      if (recommend) notes.push(recommend);
      let result: ScanResult;
      // What a repo scan's runtime layer left unchecked (run analytics narrowing).
      let repoGaps: Partial<RepoRuntimeGaps> = {};
      if (flags.review && !flags.previous)
        throw new InvalidArgumentError('--review needs --previous <report.json>.');
      const prior = flags.previous ? await readPrevious(flags.previous, flags.review) : undefined;
      if (target.kind === 'app') {
        // `recordDir` is typed separately so this compiles whether or not AppScanOptions declares it.
        const options: AppScanOptions & { recordDir?: string } = {
          config,
          outDir,
          log,
          ...(flags.record ? { recordDir: resolve(flags.record) } : {}),
        };
        if (prior) {
          // A plain Error (not a commander error) so the CLI exits 2 with this one line.
          if (!isAppScanResult(prior.previous))
            throw new Error(
              `${basename(flags.previous as string)} is not an app report: --previous with an app:// target compares with an earlier app scan.`,
            );
          // `scan app://... --previous`: scan the app again and compare (ADR 0016, ADR 0028).
          result = await retest({ ...prior, config: input, outDir, log, app: options });
          if (resolve(flags.previous as string) === join(outDir, 'report.json'))
            notes.push('The previous report was replaced; the new one records it as "previous".');
        } else {
          result = await scanApp(options);
        }
      } else if (prior) {
        result = await retest({
          ...prior,
          ...(target.kind === 'repo' ? { repoPath: target.path } : { targets: target.urls }),
          config: input,
          outDir,
          only: flags.engines,
          log,
        });
        if (resolve(flags.previous as string) === join(outDir, 'report.json'))
          notes.push('The previous report was replaced; the new one records it as "previous".');
      } else if (target.kind === 'repo') {
        const scanned = await scanRepo({
          path: target.path,
          config: input,
          toolVersion: VERSION,
          outDir,
          only: flags.engines,
          log,
        });
        result = scanned.result;
        repoGaps = repoRuntimeGaps(scanned.runtime);
        notes.push(runtimeNote(scanned.runtime), ...scanned.runtime.notes);
      } else {
        result = await scan({
          targets: target.urls,
          config: input,
          outDir,
          only: flags.engines,
          log,
        });
      }
      notes.push(...formatFlowSummary(result.flows ?? []));
      // A crawl that stopped at its page limit left linked pages unchecked.
      const pagesCapped = !prior && target.kind !== 'repo' && crawlCapped(result, config.crawl);
      const kind = target.kind === 'site' ? 'url' : target.kind;
      const coverage = scanScope(
        { kind },
        // App scans read native.* options, not engines.* (enginesNarrowedByConfig).
        { ...flags, ...repoGaps, pagesCapped, enginesOff: enginesNarrowedByConfig(config, kind) },
      );
      // The scan index entry and the run analytics event describe the scan the same way.
      const facts = {
        // `scan --previous` is a retest: it re-checks the earlier report's findings.
        source: prior ? ('retest' as const) : ('cli' as const),
        ...(coverage.narrowed ? { narrowed: coverage.narrowed } : {}),
        optIn: optInFromConfig(config, kind),
        target: runEventTarget(target.kind),
      };
      const written = await writeReports(result, outDir, config.output.formats as ReportFormat[], {
        rules: allRules(),
        ...(target.kind === 'repo' ? { repoRoot: target.path } : {}),
        ...scanIndexOption(io, config, result, facts),
      });
      finish(io, result, written, flags, config.failOn, notes);
      // Opt-in run analytics (ADR 0004): a no-op unless analytics.endpoint is set. Never throws.
      await reportRun({
        result,
        ...facts,
        scope: coverage.scope,
        analytics: config.analytics,
        gitDir: target.kind === 'repo' ? target.path : process.cwd(),
        env: io.env ?? process.env,
        warn: io.err,
        ...(io.fetch ? { fetch: io.fetch } : {}),
      });
    });

  program
    .command('retest')
    .description(
      'Retest a previous report.json: re-open its pages, states and viewports (or re-scan its repo), find each element again, re-run the rule and the checks that prove the recommended fix, and give every earlier finding a status (resolved, resolved differently, still open, changed, element removed, not verifiable). Needs no AI and keeps no database: the new report has a "Since your last report" section and records which report it compared against.',
    )
    .argument('<previous-report>', 'path to a report.json written by `clear-a11y scan`')
    .option(
      '--review <file>',
      'a guided-review export whose manual findings are retested too (each becomes a yes/no question unless it names an automated rule)',
    )
    .option(
      '--repo <path>',
      'repo reports: where the repo is now (default: the path in the report)',
    )
    .option('-c, --config <file>', 'JSON config file (see docs: configuration)')
    .option('-o, --out <dir>', 'report directory', '.clear-a11y/retest')
    .option(
      '-f, --format <list>',
      'report formats: json, sarif, html',
      wrap((v) => parseFormats(parseList(v))),
      ['json'],
    )
    .addOption(
      new Option(
        '--engines <list>',
        `only run these engines (${engineKeys().join(', ')}); findings of other engines become not verifiable`,
      ).argParser(wrap(parseList)),
    )
    .option(
      '--fail-on <tier>',
      'exit with code 1 when a finding at or above this tier exists: violation, likely, needs-review',
      wrap(parseTier),
    )
    .option('--no-screenshots', 'do not capture screenshot evidence')
    .option(
      '--recommend',
      'AI judges suggest better alt text, labels and messages, marked as AI-generated (sets ai.recommend; needs an AI provider)',
    )
    .option(
      '--ai <cli>',
      'run the AI judges through an AI command-line tool you are already logged into: copilot, claude (API key or cloud only) or codex (API key only). Sets ai.provider "cli"',
      wrap(parseAiTool),
    )
    .option(
      '--ai-model <id>',
      'model for the AI judges (sets ai.model), e.g. a model your Copilot plan offers',
    )
    .option('--json', 'print the JSON report to stdout instead of a summary')
    .action(async (reportPath: string, flags: RetestFlags) => {
      const prior = await readPrevious(reportPath, flags.review);
      const input = await buildConfig({ ...flags, format: flags.format });
      const config = resolveConfig(input);
      const outDir = isAbsolute(config.output.dir) ? config.output.dir : resolve(config.output.dir);
      const repoTarget = prior.previous.targets.find((t) => t.startsWith('repo:'));
      const repoPath = flags.repo ? resolve(flags.repo) : undefined;
      const log = consoleLogger(flags.json ? 'warn' : 'info');
      // App reports: scan the same app again; its screens (deep links) come from the config.
      const appReport = isAppScanResult(prior.previous);
      const result = await retest({
        ...prior,
        ...(repoPath ? { repoPath } : {}),
        config: input,
        outDir,
        only: flags.engines,
        log,
        ...(appReport
          ? { app: { config: appRetestConfig(config, prior.previous), outDir, log } }
          : {}),
      });
      const repoDir = repoPath ?? repoTarget?.slice('repo:'.length);
      const retestKind: RunEventTargetType = appReport ? 'app' : repoTarget ? 'repo' : 'url';
      // A retest re-checks only the earlier report's findings: narrowed to pages, or to engines.
      const narrowed = scanNarrowing({
        engines: flags.engines,
        previous: reportPath,
        enginesOff: enginesNarrowedByConfig(config, retestKind),
      });
      // The scan index entry and the run analytics event describe the retest the same way.
      const facts = {
        source: 'retest' as const,
        ...(narrowed ? { narrowed } : {}),
        optIn: optInFromConfig(config, retestKind),
        target: retestKind,
      };
      const written = await writeReports(result, outDir, config.output.formats as ReportFormat[], {
        rules: allRules(),
        ...(repoTarget ? { repoRoot: repoPath ?? repoTarget.slice('repo:'.length) } : {}),
        ...scanIndexOption(io, config, result, facts),
      });
      const recommend = recommendNote(flags, config.ai.provider);
      finish(io, result, written, flags, config.failOn, recommend ? [recommend] : []);
      // A retest is a scan too: one run analytics event (ADR 0004) when analytics.endpoint is set.
      await reportRun({
        result,
        ...facts,
        scope: 'partial',
        analytics: config.analytics,
        gitDir: repoDir ?? process.cwd(),
        env: io.env ?? process.env,
        warn: io.err,
        ...(io.fetch ? { fetch: io.fetch } : {}),
      });
    });

  program
    .command('report')
    .description(
      'Render SARIF and/or HTML from an existing report.json (screenshots are read from its folder).',
    )
    .argument('<report>', 'path to a report.json written by `clear-a11y scan`')
    .option(
      '-f, --format <list>',
      'formats to write: json, sarif, html',
      wrap((v) => parseFormats(parseList(v))),
      ['html'] as ReportFormat[],
    )
    .option('-o, --out <dir>', 'output directory (default: the folder of <report>)')
    .action(async (reportPath: string, flags: { format: ReportFormat[]; out?: string }) => {
      const input = resolve(reportPath);
      const result = parseScanResult(await readFile(input, 'utf-8'));
      const written = await writeReports(
        result,
        resolve(flags.out ?? dirname(input)),
        flags.format,
        {
          rules: allRules(),
          artifactsDir: dirname(input),
        },
      );
      for (const w of written) io.out(`Wrote ${w.format}: ${w.path}\n`);
    });

  addReviewCommand(program, io);
  addConnectCommand(program, io);
  addAiCommand(program, io);
  addHistoryCommand(program, io);
  addCoverageCommand(program, io);
  addSampleCommand(program, io);
  addFlowCommand(program, io);

  program
    .command('watch')
    .description(
      "Watch a repo's source files and, after each change, re-scan only the routes it affects on your local dev server, then print what is new and what is fixed. Localhost only: pass --url of a dev server on this machine, or --boot to start the repo's dev script. Writes report.json with the latest state to --out after every run.",
    )
    .argument('[repo]', 'the repo to watch', '.')
    .option('--url <url>', 'your running dev server, e.g. http://localhost:3000/ (localhost only)')
    .option(
      '--boot',
      "start the repo's dev script instead of --url. Runs the repo's code on this machine; only for repos you trust. Never installs dependencies",
    )
    .option(
      '--routes <file>',
      'route map JSON: source globs to routes, e.g. {"src/pages/checkout/**": ["/checkout"]} (same format as the GitHub Action)',
    )
    .option(
      '--route <list>',
      'routes scanned at start and when a change maps to no route',
      wrap(parseList),
      ['/'],
    )
    .option(
      '--watch <list>',
      'repo folders to watch (default: the detected source folders)',
      wrap(parseList),
    )
    .option('--debounce <ms>', 'quiet time after the last change before a re-scan', intArg, 300)
    .option('-c, --config <file>', 'JSON config file (engines, viewports, timeouts)')
    .option(
      '-o, --out <dir>',
      'where report.json with the latest state is written',
      '.clear-a11y/watch',
    )
    .option(
      '--viewport <list>',
      'viewports: desktop, mobile, reflow or WIDTHxHEIGHT',
      wrap(parseList),
    )
    .addOption(
      new Option(
        '--engines <list>',
        `only run these engines (${engineKeys().join(', ')})`,
      ).argParser(wrap(parseList)),
    )
    .option('--screenshots', 'capture screenshot evidence (off by default to keep re-scans fast)')
    .option('--json', 'print one JSON object per event instead of text')
    .action(
      async (
        repoPath: string,
        flags: {
          url?: string;
          boot?: boolean;
          routes?: string;
          route: string[];
          watch?: string[];
          debounce: number;
          config?: string;
          out: string;
          viewport?: string[];
          engines?: string[];
          screenshots?: boolean;
          json?: boolean;
        },
      ) => {
        const root = resolve(repoPath);
        const routes = flags.routes
          ? parseRouteMap(JSON.parse(await readFile(resolve(flags.routes), 'utf-8')))
          : {};
        const input = await buildConfig({
          ...(flags.config ? { config: flags.config } : {}),
          out: flags.out,
          format: ['json'],
          ...(flags.viewport ? { viewport: flags.viewport } : {}),
          screenshots: flags.screenshots === true,
        });
        const outDir = resolve(flags.out);
        const resolved = resolveConfig(input);
        // Watch scans pages of a local dev server (a URL target), only the routes a change affects.
        const facts = {
          source: 'watch' as const,
          narrowed:
            flags.engines?.length || enginesNarrowedByConfig(resolved, 'url')
              ? ('engines' as const)
              : ('pages' as const),
          optIn: optInFromConfig(resolved, 'url'),
          target: 'url' as const,
        };
        const stop = new AbortController();
        const onSignal = () => stop.abort();
        process.once('SIGINT', onSignal);
        process.once('SIGTERM', onSignal);
        let baseUrl = flags.url ?? '';
        let latest: ScanResult | undefined;
        try {
          const handle = await watchRepo({
            root,
            ...(flags.url ? { url: flags.url } : {}),
            ...(flags.boot ? { boot: true } : {}),
            routes,
            fallbackRoutes: flags.route,
            ...(flags.watch ? { watchDirs: flags.watch } : {}),
            debounceMs: flags.debounce,
            config: input,
            ...(flags.engines ? { only: flags.engines } : {}),
            ignore: [outDir],
            log: consoleLogger('warn'),
            signal: stop.signal,
            onEvent: (event) => {
              if (event.type === 'ready') baseUrl = event.baseUrl;
              if (flags.json) {
                const { type } = event;
                const body =
                  type === 'scanned'
                    ? { type, files: event.files, urls: event.urls, diff: event.diff }
                    : event;
                io.out(JSON.stringify(body) + '\n');
              } else io.out(renderWatchEvent(event, baseUrl, { color: io.color === true }));
              if (event.type === 'scanned') latest = event.state;
              // report.json holds every route's latest state; the index entry lists only the
              // routes this run scanned, so it never makes earlier scans look fresh.
              if (event.type === 'scanned')
                void writeReports(
                  event.state,
                  outDir,
                  ['json'],
                  scanIndexOption(io, resolved, event.result, facts),
                ).catch((err: unknown) =>
                  io.err(`clear-a11y: could not write report.json: ${String(err)}\n`),
                );
            },
          });
          await handle.done;
          // One run analytics event per watch session (ADR 0004), when a scan happened.
          if (latest) {
            await reportRun({
              result: latest,
              ...facts,
              scope: 'partial',
              analytics: resolved.analytics,
              gitDir: root,
              env: io.env ?? process.env,
              warn: io.err,
              ...(io.fetch ? { fetch: io.fetch } : {}),
            });
          }
        } finally {
          process.off('SIGINT', onSignal);
          process.off('SIGTERM', onSignal);
        }
      },
    );

  program
    .command('diff')
    .description(
      'Compare two report.json files from scans of the same site or repo: which findings are new, fixed or recurring. A finding only counts as fixed when the newer scan checked the same page, state and viewport again; the rest are listed as not re-checked.',
    )
    .argument('<baseline>', 'the earlier report.json')
    .argument('<current>', 'the newer report.json')
    .option('--json', 'print the diff as JSON instead of a summary')
    .option('--show-recurring', 'also list recurring findings, not just their count')
    .option('--max <n>', 'findings listed per section in the summary', intArg, 10)
    .option(
      '--fail-on <tier>',
      'exit with code 1 when a new finding at or above this tier appears: violation, likely, needs-review',
      wrap(parseTier),
    )
    .action(
      async (
        baselinePath: string,
        currentPath: string,
        flags: { json?: boolean; showRecurring?: boolean; max: number; failOn?: Tier },
      ) => {
        const read = async (p: string) => parseScanResult(await readFile(resolve(p), 'utf-8'));
        const diff = diffScans(await read(baselinePath), await read(currentPath));
        if (flags.json) io.out(JSON.stringify(diff, null, 2) + '\n');
        else
          io.out(
            diffToText(diff, {
              maxPerList: flags.max,
              color: io.color === true,
              ...(flags.showRecurring ? { showRecurring: true } : {}),
            }),
          );
        if (flags.failOn && shouldFail(diff.new, flags.failOn)) io.setExitCode(1);
      },
    );

  program
    .command('issues')
    .description(
      'File findings as tickets in GitHub Issues, Jira Cloud, Azure DevOps or a CSV file, with the evidence, fix guidance, source location and the retest command. A dry run by default: it prints what it would create, and --create files them. Existing tickets are found by a tracking key, so a finding is never filed twice. Verdicts from a guided-review session of the same scan are used: findings a reviewer marked not a problem are not filed, and issues the tester logged are filed with the findings. Credentials come only from the environment variables named in the config.',
    )
    .argument(
      '<input>',
      'a report.json from scan, a retest result (report.json from retest), or a diff from `clear-a11y diff --json`',
    )
    .option(
      '-c, --config <file>',
      'JSON config file with a "tickets" section (see docs: ticket export)',
    )
    .option(
      '--tracker <name>',
      `where to file: ${TICKET_TRACKERS.join(', ')} (default: tickets.tracker, else csv)`,
      wrap((v) => oneOf(v, TICKET_TRACKERS, '--tracker')),
    )
    .option(
      '--project <name>',
      'GitHub owner/repo, Jira project key or Azure DevOps project, instead of the one in the config',
    )
    .option(
      '--tier <list>',
      'tiers that get a ticket (default: violation,likely)',
      wrap((v) => parseList(v).map(parseTierValue)),
    )
    .option(
      '--group <how>',
      'finding: one ticket per finding (default); rule-page: one per rule per page, state and viewport; instance: one per problem repeated across pages and components, listing every instance',
      wrap((v) => oneOf(v, TICKET_GROUPINGS, '--group')),
    )
    .option(
      '--new-only',
      'retest results: only file findings that are new since the previous report',
    )
    .option(
      '--update',
      'rewrite the title and description of existing open tickets instead of skipping them',
    )
    .option(
      '--close-resolved',
      'comment on and close open tickets whose findings the retest or diff marks resolved, or a reviewer marked not a problem',
    )
    .option(
      '--review-session <path>',
      'a guided-review session folder (or its session.json) whose verdicts to use: findings a reviewer marked not a problem are not filed, confirmed ones say so in the ticket, confirmed needs-review findings are filed, and issues the tester logged in a session of this scan are filed too. Default: the most recently saved session of this scan in review/ next to the input or in .clear-a11y/review',
    )
    .option('--no-review-session', 'ignore guided-review verdicts and logged issues')
    .option('--max <n>', 'most tickets created in one run (default: 50)', intArg)
    .option('--create', 'create, update and close tickets. Without it nothing is written')
    .option('--show-body', 'also print each new or updated ticket body as the tracker receives it')
    .option('--json', 'print the plan (or the result) as JSON')
    .action(
      async (
        inputPath: string,
        flags: {
          config?: string;
          tracker?: TicketTracker;
          project?: string;
          tier?: Tier[];
          group?: TicketGrouping;
          newOnly?: boolean;
          update?: boolean;
          closeResolved?: boolean;
          reviewSession?: string | false;
          max?: number;
          create?: boolean;
          showBody?: boolean;
          json?: boolean;
        },
      ) => {
        const review = ticketReviewLookup({
          ...(flags.reviewSession !== undefined ? { reviewSession: flags.reviewSession } : {}),
          inputPath,
          // Notes go to stderr with --json, so the JSON stays parseable.
          note: (t) => (flags.json ? io.err(t) : io.out(t)),
        });
        const fileConfig = flags.config
          ? (JSON.parse(await readFile(resolve(flags.config), 'utf-8')) as { tickets?: unknown })
          : {};
        const result = await exportTickets({
          json: await readFile(resolve(inputPath), 'utf-8'),
          inputPath,
          config: (fileConfig.tickets ?? {}) as Parameters<typeof exportTickets>[0]['config'],
          ...(flags.tracker ? { tracker: flags.tracker } : {}),
          ...(flags.project ? { project: flags.project } : {}),
          ...(flags.tier ? { tiers: flags.tier } : {}),
          ...(flags.group ? { group: flags.group } : {}),
          ...(flags.newOnly ? { newOnly: true } : {}),
          ...(flags.update ? { update: true } : {}),
          ...(flags.closeResolved ? { closeResolved: true } : {}),
          ...(review ? { review } : {}),
          ...(flags.max ? { max: flags.max } : {}),
          ...(flags.create ? { create: true } : {}),
          env: io.env ?? process.env,
        });
        if (flags.json) io.out(JSON.stringify(planJson(result), null, 2) + '\n');
        else {
          io.out(planToText(result, { inputName: basename(inputPath) }));
          if (flags.showBody)
            for (const a of result.plan.actions)
              if (a.ticket && (a.kind === 'create' || a.kind === 'update'))
                io.out(`\n--- ${a.ticket.title}\n${result.adapter.render(a.ticket)}\n`);
        }
        if (result.plan.actions.some((a) => a.error)) io.setExitCode(1);
      },
    );

  program
    .command('fix')
    .description(
      'Draft fixes for repo findings that have a source location, with your own AI model. Each patch is applied to a scratch copy of the repo and kept only when the patch guard passes and a retest proves every finding at that location resolved with no new findings. Writes .patch files and fix-summary.md; --pr opens draft pull requests labeled ai-suggested. Off by default (fix.enabled) and at most 10 locations per run; never pushes to the default branch and never merges. With --context it writes fix context bundles for your coding agent instead, with no AI.',
    )
    .argument('<report>', 'a report.json from `clear-a11y scan <repo-path>`')
    .option(
      '-c, --config <file>',
      'JSON config file with "fix" and "ai" sections (see docs: fix pull requests)',
    )
    .option('--repo <path>', 'where the repo is now (default: the path in the report)')
    .option(
      '--tier <list>',
      'tiers to fix (default: fix.tiers, else violation,likely)',
      wrap((v) => parseList(v).map(parseTierValue)),
    )
    .option(
      '--max <n>',
      `most locations in one run (default: fix.maxFixes, else 10; at most ${FIX_MAX_PER_RUN})`,
      wrap((v) => {
        const n = intArg(v);
        if (n > FIX_MAX_PER_RUN) throw new Error(`--max takes at most ${FIX_MAX_PER_RUN}`);
        return n;
      }),
    )
    .option(
      '--finding <ids>',
      'only the locations of these finding ids (comma-separated)',
      parseList,
    )
    .option('-o, --out <dir>', 'where patches and fix-summary.md go', '.clear-a11y/fixes')
    .option(
      '--pr',
      'open a draft pull request for each kept fix on a new clear-a11y/fix/... branch (GitHub; token from the variable named by fix.github.tokenEnv, default GITHUB_TOKEN)',
    )
    .option(
      '--base <branch>',
      'branch the pull requests target (default: the repository default branch)',
    )
    .option(
      '--context',
      'write a fix context bundle (findings, rule guidance, correct pattern, source snippet, how to verify) per location for your coding agent; no AI',
    )
    .option('--json', 'print the run as JSON')
    .action(
      async (
        reportPath: string,
        flags: {
          config?: string;
          repo?: string;
          tier?: Tier[];
          max?: number;
          finding?: string[];
          out: string;
          pr?: boolean;
          base?: string;
          context?: boolean;
          json?: boolean;
        },
      ) => {
        const configInput: ClearA11yConfigInput = flags.config
          ? (JSON.parse(await readFile(resolve(flags.config), 'utf-8')) as ClearA11yConfigInput)
          : {};
        const report = parseScanResult(await readFile(resolve(reportPath), 'utf-8'));
        const common = {
          report,
          reportPath,
          config: configInput,
          ...(flags.repo ? { repoRoot: resolve(flags.repo) } : {}),
          ...(flags.tier ? { tiers: flags.tier } : {}),
          ...(flags.max ? { max: flags.max } : {}),
          ...(flags.finding ? { findingIds: flags.finding } : {}),
        };
        const outDir = resolve(flags.out);
        if (flags.context) {
          const { files } = await writeContextBundles({ ...common, outDir });
          if (flags.json) io.out(JSON.stringify({ outDir, files }, null, 2) + '\n');
          else
            io.out(
              `Wrote ${files.length} fix context bundle${files.length === 1 ? '' : 's'} to ${flags.out}:\n${files.map((f) => `  ${f}`).join('\n')}\nGive one to your coding agent, then prove the fix with: clear-a11y retest ${reportPath}\n`,
            );
          return;
        }
        const config = resolveConfig(configInput);
        if (!config.fix.enabled) {
          io.out(fixDisabledText(report, common, basename(reportPath)));
          return;
        }
        if (config.ai.provider === 'none') {
          io.err(
            'fix.enabled is on but no AI provider is configured (ai.provider is "none"). Set ai.provider and its key variable (see docs: AI providers), or run with --context and give the bundles to your coding agent.\n',
          );
          io.setExitCode(1);
          return;
        }
        const run = await runFix({
          ...common,
          outDir,
          ...(flags.pr ? { pullRequests: true } : {}),
          ...(flags.base ? { base: flags.base } : {}),
          env: io.env ?? process.env,
          ...(flags.json ? {} : { log: (line: string) => io.err(`${line}\n`) }),
        });
        io.out(flags.json ? JSON.stringify(run, null, 2) + '\n' : fixSummaryText(run));
        if (run.counts.error > 0) io.setExitCode(1);
        // The fix event carries counts only, never findings (ADR 0004). Its time and tool are this
        // fix run's, not the scanned report's.
        await reportRun({
          result: {
            tool: { name: 'clear-a11y', version: VERSION },
            finishedAt: new Date().toISOString(),
            findings: [],
            pages: [],
            errors: [],
          },
          source: 'fix',
          scope: 'partial',
          target: 'repo',
          fix: {
            drafted: run.counts.drafted,
            kept: run.counts.kept,
            dropped: run.counts.dropped,
            skipped: run.counts.skipped,
            error: run.counts.error,
          },
          analytics: config.analytics,
          gitDir: flags.repo ? resolve(flags.repo) : process.cwd(),
          env: io.env ?? process.env,
          warn: io.err,
          ...(io.fetch ? { fetch: io.fetch } : {}),
        });
      },
    );

  const bench = program
    .command('bench')
    // Options after `import-audit` belong to it, not to bench (both have --out and --engines).
    .enablePositionalOptions()
    .description(
      'Score Clear A11Y against a fixture site with expected findings (precision of violation, recall by WCAG SC and layer). Requires --site and --expected. Subcommand: import-audit.',
    )
    .option('--site <dir>', 'directory with the fixture pages (required)')
    .option('--expected <dir>', 'directory with expected-findings JSON files (required)')
    .option('-o, --out <dir>', 'where to write latest.json and latest.md', 'bench-results')
    .option('--label <name>', 'also write <label>.json and <label>.md')
    .option('--filter <prefix>', 'only pages whose path starts with this prefix')
    .addOption(new Option('--engines <list>', 'only run these engines').argParser(wrap(parseList)))
    .action(
      async (flags: {
        site?: string;
        expected?: string;
        out: string;
        label?: string;
        filter?: string;
        engines?: string[];
      }) => {
        // Checked here, not with requiredOption: commander checks a parent's required options
        // for its subcommands too, and `bench import-audit` doesn't take them.
        for (const name of ['site', 'expected'] as const)
          if (!flags[name])
            bench.error(`error: required option '--${name} <dir>' not specified`, {
              code: 'commander.missingMandatoryOptionValue',
            });
        if (flags.label && !/^[a-z0-9][a-z0-9._-]*$/i.test(flags.label))
          throw new InvalidArgumentError('--label must be a simple name');
        const result = await runFixtureBenchmark({
          siteDir: resolve(flags.site as string),
          expectedDir: resolve(flags.expected as string),
          label: flags.label,
          filter: flags.filter,
          only: flags.engines,
        });
        const md = benchmarkToMarkdown(result);
        await mkdir(flags.out, { recursive: true });
        const json = JSON.stringify(result, null, 2) + '\n';
        await writeFile(join(flags.out, 'latest.json'), json);
        await writeFile(join(flags.out, 'latest.md'), md);
        if (flags.label) {
          await writeFile(join(flags.out, `${flags.label}.json`), json);
          await writeFile(join(flags.out, `${flags.label}.md`), md);
        }
        io.out(md);
      },
    );

  bench
    .command('import-audit')
    .description(
      'Score Clear A11Y against your own sanitized human audit, privately: nothing leaves this machine. The audit is a .csv or .json file with page (URL or saved .html file), sc, description, and optional selector and severity. Issues with a selector are matched on page + criterion + selector; the rest are written to a mapping file for a person to confirm, then scored when you pass it back with --mapping. See docs/audit-import.md.',
    )
    .argument('<audit>', 'the audit file (.csv or .json)')
    .option(
      '-o, --out <dir>',
      'where to write score.json, score.md and mapping.json',
      'audit-results',
    )
    .option('--mapping <file>', 'a mapping file you confirmed: its decisions are used and kept')
    .option(
      '--report <file>',
      'use the findings in an existing report.json of the audited pages instead of scanning them',
    )
    .addOption(new Option('--engines <list>', 'only run these engines').argParser(wrap(parseList)))
    .action(
      async (
        auditPath: string,
        flags: { out: string; mapping?: string; report?: string; engines?: string[] },
      ) => {
        const findings = flags.report
          ? parseScanResult(await readFile(resolve(flags.report), 'utf-8')).findings
          : undefined;
        const result = await runAuditBenchmark({
          auditFile: resolve(auditPath),
          ...(flags.mapping ? { mappingFile: resolve(flags.mapping) } : {}),
          ...(findings ? { findings } : {}),
          only: flags.engines,
          onPage: (page, n) => io.err(`  ${page}: ${n} finding(s)\n`),
        });
        await mkdir(flags.out, { recursive: true });
        const mappingPath = join(flags.out, 'mapping.json');
        await writeFile(
          join(flags.out, 'score.json'),
          JSON.stringify(result.score, null, 2) + '\n',
        );
        await writeFile(join(flags.out, 'score.md'), auditScoreToMarkdown(result.score));
        await writeFile(mappingPath, JSON.stringify(result.mapping, null, 2) + '\n');
        io.out(auditScoreToMarkdown(result.score));
        if (result.score.pending)
          io.out(
            `\n${result.score.pending} issue(s) need a person to confirm the matching finding: edit ${mappingPath}, then run again with --mapping ${mappingPath}\n`,
          );
      },
    );

  program
    .command('explain')
    .description(
      'Explain a rule or a WCAG 2.2 success criterion: what it checks, why it matters, how to fix it (with code) and how to verify the fix. Answers from the rule docs built into Clear A11Y: offline, no AI. Links to the W3C Understanding documents for the standard itself.',
    )
    .argument(
      '<query...>',
      'a rule id (keyboard/focus-not-visible, static/image-alt, repo/jsx-a11y/alt-text), a success criterion (2.4.7), a guideline (2.4) or words from a criterion title (focus visible)',
    )
    .option('--json', 'print the structured answer as JSON')
    .action((words: string[], flags: { json?: boolean }) => {
      const result = explain(words.join(' '));
      if (flags.json) io.out(JSON.stringify(result, null, 2) + '\n');
      else io.out(explainText(result) + '\n');
      if (result.kind === 'none') io.setExitCode(1);
    });

  program
    .command('analytics')
    .description(
      'Build the run analytics dashboard from your self-hosted Clear A11Y server: reads GET /runs/summary and GET /runs/lifecycle and writes analytics.json and a self-contained, accessible analytics.html (open findings by tier, new and fixed findings, median time to fix, a weekly trend, runs by repo and source, top recurring rules, retest, review and fix outcomes). The bearer token is read from an environment variable and never printed.',
    )
    .requiredOption(
      '--server <url>',
      'base URL of your Clear A11Y server, e.g. https://a11y.internal.example.com (http or https)',
      wrap(analyticsServerUrl),
    )
    .option('--repo <name>', 'only runs of this repo (owner/name)')
    .option('--since <date>', 'start of the window: YYYY-MM-DD or an ISO date-time')
    .option('--until <date>', 'end of the window: YYYY-MM-DD (the whole day) or an ISO date-time')
    .option(
      '--token-env <name>',
      'environment variable that holds the server bearer token',
      'CLEAR_A11Y_ANALYTICS_TOKEN',
    )
    .option(
      '-o, --out <dir>',
      'where analytics.json and analytics.html go',
      '.clear-a11y/analytics',
    )
    .option('--json', 'print analytics.json to stdout instead of a summary')
    .action(
      async (flags: {
        server: string;
        repo?: string;
        since?: string;
        until?: string;
        tokenEnv: string;
        out: string;
        json?: boolean;
      }) => {
        const env = io.env ?? process.env;
        const token = env[flags.tokenEnv]?.trim() || undefined;
        const query = {
          ...(flags.repo ? { repo: flags.repo } : {}),
          ...(flags.since ? { since: flags.since } : {}),
          ...(flags.until ? { until: flags.until } : {}),
        };
        if (isInsecureRemote(flags.server))
          io.err(
            `clear-a11y analytics: warning: ${flags.server} is plain http on a non-loopback host, so the token is sent unencrypted. Use https.\n`,
          );
        const fail = (message: string) => {
          io.err(`clear-a11y analytics: ${message}\n`);
          io.setExitCode(1);
        };
        const get = (path: '/runs/summary' | '/runs/lifecycle') =>
          fetchAnalyticsJson(io.fetch ?? ((url, init) => fetch(url, init)), {
            url: analyticsEndpoint(flags.server, path, query),
            path,
            token,
            tokenEnv: flags.tokenEnv,
          });
        const summaryRes = await get('/runs/summary');
        if (!summaryRes.ok) return fail(summaryRes.message);
        const summary = RunsSummaryResponseSchema.safeParse(summaryRes.body);
        if (!summary.success) return fail(unexpectedShape('/runs/summary'));
        const lifecycleRes = await get('/runs/lifecycle');
        if (!lifecycleRes.ok) return fail(lifecycleRes.message);
        const lifecycle = LifecycleResponseSchema.safeParse(lifecycleRes.body);
        if (!lifecycle.success) return fail(unexpectedShape('/runs/lifecycle'));

        const data: AnalyticsDashboardData = {
          generatedAt: new Date().toISOString(),
          server: flags.server,
          query,
          summary: summary.data,
          lifecycle: lifecycle.data,
        };
        const outDir = resolve(flags.out);
        await mkdir(outDir, { recursive: true });
        const json = JSON.stringify(data, null, 2) + '\n';
        const jsonPath = join(outDir, 'analytics.json');
        const htmlPath = join(outDir, 'analytics.html');
        await writeFile(jsonPath, json);
        await writeFile(htmlPath, renderAnalyticsHtml(data));
        if (flags.json) {
          io.out(json);
          return;
        }
        const s = data.lifecycle.summary;
        io.out(
          `${data.summary.runs} run${data.summary.runs === 1 ? '' : 's'} in the window. ` +
            `Open findings: ${s.open.total} (${s.open.violation} violation, ${s.open.likely} likely, ${s.open['needs-review']} needs review); ` +
            `${s.newInWindow} new and ${s.fixedInWindow} fixed in the window.\n`,
        );
        io.out(`Wrote json: ${jsonPath}\nWrote html: ${htmlPath}\n`);
      },
    );

  return program;
}

const count = z.number().int().nonnegative();
const tierTotals = z.object({
  violation: z.number().int(),
  likely: z.number().int(),
  'needs-review': z.number().int(),
  total: z.number().int(),
});
const outcomeCounts = z.record(z.string(), z.number()).nullable();

/** The `GET /runs/summary` response, as the dashboard reads it (unknown fields are dropped). */
export const RunsSummaryResponseSchema = z.object({
  runs: count,
  runsByRepo: z.array(
    z.object({ repo: z.string().nullable(), runs: count, lastRunAt: z.string() }),
  ),
  topRecurringRules: z.array(
    z.object({ ruleId: z.string(), runs: count, repos: count, findings: count }),
  ),
  findingsByTier: tierTotals,
  bySource: z.array(z.object({ source: z.string(), runs: count })).default([]),
  outcomes: z
    .object({ retest: outcomeCounts, review: outcomeCounts, fix: outcomeCounts })
    .default({ retest: null, review: null, fix: null }),
});

const timeToFix = z.object({ count, medianMs: z.number().nonnegative().nullable() });

/** The `GET /runs/lifecycle` response without its findings list. */
export const LifecycleResponseSchema = z.object({
  window: z.object({ since: z.string().optional(), until: z.string().optional() }),
  summary: z.object({
    open: tierTotals,
    newInWindow: count,
    fixedInWindow: count,
    reopenedInWindow: count,
    timeToFix: timeToFix.extend({
      byTier: z.object({ violation: timeToFix, likely: timeToFix, 'needs-review': timeToFix }),
    }),
  }),
  trend: z.array(
    z.object({
      weekStart: z.string(),
      runs: count,
      open: tierTotals,
      new: count,
      fixed: count,
      reopened: count,
    }),
  ),
});

/** Timeout for each analytics request. */
export const ANALYTICS_FETCH_TIMEOUT_MS = 10_000;

/** Checks `--server`: an http(s) URL without credentials, query or fragment. Returns it normalized. */
export function analyticsServerUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('--server must be an http or https URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new Error('--server must be an http or https URL');
  if (url.username || url.password)
    throw new Error(
      '--server must not contain a user name or password; put the token in the variable named by --token-env',
    );
  url.search = '';
  url.hash = '';
  return url.href.replace(/\/+$/, '');
}

/** `<server>/runs/summary?repo=...&since=...&until=...` (the server path is kept as a prefix). */
export function analyticsEndpoint(
  server: string,
  path: string,
  query: { repo?: string; since?: string; until?: string },
): string {
  // A loop, not /\/+$/, so a server value with many slashes can't make the trim slow.
  let end = server.length;
  while (end > 0 && server[end - 1] === '/') end -= 1;
  const url = new URL(`${server.slice(0, end)}${path}`);
  for (const key of ['repo', 'since', 'until'] as const) {
    const value = query[key];
    if (value) url.searchParams.set(key, value);
  }
  return url.href;
}

/** True for a plain-http URL whose host is not loopback (localhost, 127.0.0.0/8, ::1). */
export function isInsecureRemote(server: string): boolean {
  let url: URL;
  try {
    url = new URL(server);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:') return false;
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return false;
  return !/^127(\.\d{1,3}){3}$/.test(host);
}

type AnalyticsResponse = { ok: true; body: unknown } | { ok: false; message: string };

/** One GET with the bearer token. Never throws, and no message ever contains the token. */
export async function fetchAnalyticsJson(
  doFetch: AnalyticsFetch,
  options: { url: string; path: string; token: string | undefined; tokenEnv: string },
): Promise<AnalyticsResponse> {
  const { path, token, tokenEnv } = options;
  let res: Awaited<ReturnType<AnalyticsFetch>>;
  try {
    res = await doFetch(options.url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': `clear-a11y/${VERSION}`,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      // Refuse redirects, so the token only ever goes to the server named by --server.
      redirect: 'error',
      signal: AbortSignal.timeout(ANALYTICS_FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    const e = err as { name?: string; cause?: { code?: string } };
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError')
      return {
        ok: false,
        message: `${path} timed out after ${ANALYTICS_FETCH_TIMEOUT_MS / 1000} s.`,
      };
    return {
      ok: false,
      message: `could not reach the server for ${path} (${e?.cause?.code ? `network error ${e.cause.code}` : 'network error or redirect'}).`,
    };
  }
  if (res.status === 401 || res.status === 403) {
    const hint = token
      ? `Check the token in ${tokenEnv}.`
      : `${tokenEnv} is not set; put the server's bearer token in it (or name another variable with --token-env).`;
    return { ok: false, message: `the server refused ${path} (HTTP ${res.status}). ${hint}` };
  }
  if (!res.ok) {
    const hint = res.status === 400 ? ' Check --repo, --since and --until.' : '';
    return { ok: false, message: `the server answered HTTP ${res.status} for ${path}.${hint}` };
  }
  try {
    return { ok: true, body: await res.json() };
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    if (name === 'TimeoutError' || name === 'AbortError')
      return {
        ok: false,
        message: `${path} timed out after ${ANALYTICS_FETCH_TIMEOUT_MS / 1000} s.`,
      };
    return { ok: false, message: `the server did not return JSON for ${path}.` };
  }
}

const unexpectedShape = (path: string) =>
  `the server's ${path} response is not what this version of clear-a11y expects. Is the server older than the CLI?`;

const parseTierValue = (v: string): Tier => {
  if (!(TIERS_LIST as readonly string[]).includes(v))
    throw new Error(`--tier takes ${TIERS_LIST.join(', ')}`);
  return v as Tier;
};

/** What `clear-a11y fix` prints while drafting is off: the fixable locations and how to proceed. */
export function fixDisabledText(
  report: ScanResult,
  options: { config?: ClearA11yConfigInput; tiers?: Tier[]; max?: number; findingIds?: string[] },
  reportName: string,
): string {
  if (!reportRepoRoot(report))
    return 'This report is not a repo scan. `clear-a11y fix` works on findings with a source location: scan the repo with `clear-a11y scan <repo-path>`.\n';
  const fix = resolveConfig(options.config).fix;
  const { targets } = selectTargets(report, {
    tiers: options.tiers ?? fix.tiers,
    max: options.max ?? fix.maxFixes,
    ...(options.findingIds ? { findingIds: options.findingIds } : {}),
  });
  return [
    `${targets.length} location${targets.length === 1 ? '' : 's'} in ${reportName} could get a drafted fix:`,
    ...targets.map((t) => `  ${t.key}  ${t.findings.map((f) => f.ruleId).join(', ')}`),
    '',
    'Drafting fixes is off. It sends source snippets to your AI provider, so turn it on in your config:',
    '  { "fix": { "enabled": true }, "ai": { "provider": "anthropic" } }',
    'Or, with no AI here: clear-a11y fix --context writes a fix context bundle per location for your coding agent (or use the MCP tool fix_context).',
    '',
  ].join('\n');
}

function oneOf<T extends string>(value: string, allowed: readonly T[], flag: string): T {
  if (!(allowed as readonly string[]).includes(value))
    throw new Error(`${flag} must be one of ${allowed.join(', ')}`);
  return value as T;
}

/** The plan as JSON for `issues --json`: actions with titles and ids, without the body model. */
export function planJson(result: ExportTicketsResult) {
  const { plan } = result;
  return {
    dryRun: result.dryRun,
    tracker: plan.tracker,
    project: result.adapter.defaultProject || undefined,
    file: result.file,
    input: { kind: plan.inputKind, findings: plan.findings, selected: plan.selected },
    existingChecked: plan.existingChecked,
    existingNote: plan.existingNote,
    existingCount: plan.existingCount,
    review: plan.review,
    actions: plan.actions.map((a: TicketAction) => ({
      kind: a.kind,
      key: a.key,
      project: a.project || undefined,
      reason: a.reason,
      title: a.ticket?.title,
      tier: a.ticket?.tier,
      ruleId: a.ticket?.ruleId,
      findingIds: a.ticket?.findings.map((f) => f.id),
      labels: a.ticket?.labels,
      assignee: a.ticket?.assignee,
      existing: a.existing,
      result: a.result,
      error: a.error,
      notes: a.notes,
    })),
  };
}

/** Terminal text for `clear-a11y explain`. */
export function explainText(result: ExplainResult): string {
  if (result.kind === 'rule') return renderRuleExplanation(result.rule);
  if (result.kind === 'wcag') return renderWcagLookup(result.wcag);
  return [
    `No rule or WCAG success criterion matches "${result.query}".`,
    ...(result.suggestions.length ? [`Did you mean: ${result.suggestions.join(', ')}?`] : []),
    'Try a rule id such as keyboard/focus-not-visible, a criterion such as 2.4.7, or words from a criterion title.',
  ].join('\n');
}

/** Runs the CLI. Returns the exit code instead of exiting, so it can be tested in-process. */
export async function run(argv: readonly string[], io: Io = processIo): Promise<number> {
  let code = 0;
  const program = createProgram({ ...io, setExitCode: (c) => (code = c) });
  try {
    await program.parseAsync([...argv], { from: 'user' });
  } catch (err) {
    const e = err as { code?: string; exitCode?: number; message?: string };
    if (e.code === 'commander.helpDisplayed' || e.code === 'commander.version') return 0;
    if (e.code?.startsWith('commander.')) return e.exitCode ?? 2;
    io.err(`clear-a11y: ${e.message ?? String(err)}\n`);
    return 2;
  }
  return code;
}
