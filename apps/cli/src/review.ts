import { readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { consoleLogger } from '@clear-a11y/browser';
import { resolveConfig, type ClearA11yConfigInput, type ScanResult } from '@clear-a11y/core';
import { parseScanResult, writeReports } from '@clear-a11y/reporter';
import {
  buildMissedExport,
  createSession,
  defaultTester,
  formatDuration,
  importReportAnswers,
  isSessionPath,
  loadSession,
  runLiveReview,
  saveSession,
  sessionDir,
  sessionStats,
  writeMissedExport,
  writeSessionOutputs,
  type ReviewSession,
} from '@clear-a11y/review';
import { allRules, scan, VERSION } from '@clear-a11y/runner';
import { Option, type Command } from 'commander';
import { parseList } from './options.js';
import type { Io } from './program.js';

export interface ReviewFlags {
  tester?: string;
  out: string;
  config?: string;
  storageState?: string;
  page?: string[];
  importAnswers?: string;
  browser: boolean;
  headless?: boolean;
  exportMissed?: string;
}

const isHttpUrl = (value: string) => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

/** What `review` was given: URLs to scan first, a report to start from, or a session to resume. */
export type ReviewTarget =
  | { kind: 'urls'; urls: string[] }
  | { kind: 'session'; path: string }
  | { kind: 'report'; path: string };

export function classifyReviewTarget(targets: readonly string[]): ReviewTarget {
  if (targets.every(isHttpUrl)) return { kind: 'urls', urls: [...targets] };
  if (targets.length > 1) {
    throw new Error('Review one report or session at a time, or pass only URLs.');
  }
  const path = targets[0] as string;
  if (isSessionPath(path)) return { kind: 'session', path };
  return { kind: 'report', path };
}

const TOOL = { name: 'clear-a11y', version: VERSION };

/** Adds `clear-a11y review` to the program. */
export function addReviewCommand(program: Command, io: Io): void {
  program
    .command('review')
    .description(
      'Guided review: open the scanned pages in a real browser window and confirm or reject each finding on the live page with one keystroke, log issues the scan missed, and export an audit report (HTML and JSON). Pass a report.json from `clear-a11y scan`, a review session folder to resume, or URLs to scan first.',
    )
    .argument('<target...>', 'report.json, a review session folder, or URLs to scan first')
    .option(
      '--tester <name>',
      'name on the audit report (default: $CLEAR_A11Y_TESTER or your user name)',
    )
    .option(
      '-o, --out <dir>',
      'folder for scans of URLs and for review sessions (<out>/review/<session id>/)',
      '.clear-a11y',
    )
    .option('-c, --config <file>', 'JSON config file, for scanning URLs and loading pages')
    .option(
      '--storage-state <file>',
      'Playwright storage state for logged-in sites (default: auth.storageState from the config)',
    )
    .option(
      '--page <list>',
      'only review findings on these page URLs (comma-separated)',
      (v: string) => parseList(v),
    )
    .option(
      '--import-answers <file>',
      'merge the answers downloaded from the HTML report ("Download answers (JSON)")',
    )
    .option('--no-browser', 'do not open a browser: only import answers and write the audit report')
    .option(
      '--export-missed <dir>',
      'write a fixture draft, an expected-findings entry and a missed-issue report for each issue you logged in a session (local files only; check them before sharing). Opens no browser',
    )
    .addOption(new Option('--headless', 'run the browser without a window (tests)').hideHelp())
    .action(async (targets: string[], flags: ReviewFlags) => {
      await runReview(targets, flags, io);
    });
}

async function runReview(targets: string[], flags: ReviewFlags, io: Io): Promise<void> {
  const target = classifyReviewTarget(targets);
  if (flags.exportMissed) {
    await exportMissed(target, flags.exportMissed, io);
    return;
  }
  const input: ClearA11yConfigInput = flags.config
    ? JSON.parse(await readFile(flags.config, 'utf-8'))
    : {};
  const config = resolveConfig(input);
  const outRoot = isAbsolute(flags.out) ? flags.out : resolve(flags.out);
  const log = consoleLogger('warn');
  const show = (p: string) => relative(process.cwd(), p) || '.';

  let session: ReviewSession;
  let dir: string;
  if (target.kind === 'session') {
    ({ session, dir } = await loadSession(target.path));
    if (flags.tester && flags.tester !== session.tester) {
      io.out(
        `Note: this session belongs to ${session.tester}; --tester is ignored when resuming.\n`,
      );
    }
    io.out(`Resuming review session ${session.id}.\n`);
  } else {
    let result: ScanResult;
    let reportPath: string;
    if (target.kind === 'urls') {
      io.out(`Scanning ${target.urls.length} page(s) first...\n`);
      result = await scan({
        targets: target.urls,
        config: { ...input, output: { ...input.output, dir: outRoot } },
        outDir: outRoot,
        log,
      });
      await writeReports(result, outRoot, ['json', 'html'], { rules: allRules() });
      reportPath = show(join(outRoot, 'report.json'));
      io.out(`Scan finished: ${result.findings.length} finding(s). Wrote ${reportPath}\n`);
    } else {
      reportPath = target.path;
      result = parseScanResult(await readFile(target.path, 'utf-8'));
    }
    session = createSession({
      result,
      reportPath,
      tester: flags.tester ?? defaultTester(),
      ...(flags.page?.length ? { pages: flags.page } : {}),
    });
    dir = sessionDir(join(outRoot, 'review'), session.id);
    await saveSession(dir, session);
    io.out(`Started review session ${session.id} for ${session.tester}.\n`);
  }

  if (flags.importAnswers) {
    const imported = importReportAnswers(
      session,
      JSON.parse(await readFile(flags.importAnswers, 'utf-8')),
    );
    session = imported.session;
    const s = imported.summary;
    io.out(
      `Imported ${s.imported} answer(s) from ${flags.importAnswers}` +
        (s.keptLive ? `, kept ${s.keptLive} verdict(s) you gave on the live page` : '') +
        (s.unanswered ? `, ${s.unanswered} unanswered` : '') +
        (s.unknown.length ? `, ${s.unknown.length} for findings not in this report` : '') +
        '.\n',
    );
    await saveSession(dir, session);
  }

  const before = sessionStats(session);
  if (flags.browser && before.pending > 0) {
    io.out(
      `Opening a browser window to review ${before.pending} finding(s). In the window: Alt+Shift+A agree, Alt+Shift+D disagree, Alt+Shift+S skip, Alt+Shift+M new issue. Close the window to stop; the session is saved after every action.\n`,
    );
    const storageState = flags.storageState ?? config.auth.storageState;
    const out = await runLiveReview({
      session,
      save: (s) => saveSession(dir, s).then(() => undefined),
      config: input,
      headless: flags.headless === true,
      ...(storageState ? { storageState } : {}),
      log,
      onShow: ({ item, position, total }) => {
        const f = item.finding;
        io.out(`  ${position}/${total} ${f.tier} ${f.ruleId} ${f.target.selector}\n`);
      },
    });
    session = out.session;
    if (out.reason === 'closed') io.out('The browser window was closed.\n');
  } else if (flags.browser) {
    io.out('Every finding in scope already has a verdict.\n');
  }

  const written = await writeSessionOutputs(dir, session, TOOL);
  const s = sessionStats(session);
  io.out(
    `Review: ${s.confirmed} confirmed, ${s.rejected} rejected, ${s.skipped} skipped, ${s.pending} not reviewed, ${s.manual} logged by you.` +
      (s.totalTimeMs ? ` Review time ${formatDuration(s.totalTimeMs)}` : '') +
      (s.averageItemMs ? `, ${formatDuration(s.averageItemMs)} per item on average.` : '.') +
      '\n',
  );
  io.out(`Wrote audit report: ${show(written.auditHtml)} (and ${show(written.auditJson)})\n`);
  io.out(`Wrote calibration answers: ${show(written.calibration)}\n`);
  if (s.pending) io.out(`Resume with: clear-a11y review ${show(dir)}\n`);
}

/** `review <session> --export-missed <dir>`: fixture drafts from the issues the tester logged. */
async function exportMissed(target: ReviewTarget, out: string, io: Io): Promise<void> {
  if (target.kind !== 'session') {
    throw new Error('--export-missed needs a review session folder (.clear-a11y/review/<id>).');
  }
  const { session } = await loadSession(target.path);
  const exp = buildMissedExport(session);
  if (!exp.drafts.length) {
    io.out('This session has no issues you logged, so there is nothing to export.\n');
    return;
  }
  await writeMissedExport(out, exp);
  const stubs = exp.drafts.filter((d) => !d.fromSnapshot).length;
  io.out(
    `Wrote ${exp.drafts.length} fixture draft(s) to ${relative(process.cwd(), out) || '.'}` +
      (stubs ? ` (${stubs} without a page copy: build those by hand)` : '') +
      '. Nothing was filed or sent.\n',
  );
  io.out(
    'Check every file before you share it: README.md lists what was removed and what is left to do.\n',
  );
}
