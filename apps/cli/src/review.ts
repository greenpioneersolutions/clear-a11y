import { readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { consoleLogger } from '@clear-a11y/browser';
import { resolveConfig, type ClearA11yConfigInput, type ScanResult } from '@clear-a11y/core';
import { parseScanResult, writeReports } from '@clear-a11y/reporter';
import {
  buildMissedExport,
  carryVerdicts,
  createSession,
  defaultTester,
  findEarlierSessions,
  formatDuration,
  importReportAnswers,
  isSessionPath,
  loadSession,
  parseSampleFile,
  reopenCarried,
  sampleCoverage,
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
  /** False with `--no-carry`. */
  carry: boolean;
  previousSession?: string[];
  reopenCarried?: boolean;
  /** A sample.json from `clear-a11y sample`. */
  sample?: string;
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
      'Guided review: open the scanned pages in a real browser window and confirm or reject each finding on the live page with one keystroke, log issues the scan missed, and export an audit report (HTML and JSON). Pass a report.json from `clear-a11y scan`, a review session folder to resume, or URLs to scan first. A new session fills in the verdicts of earlier sessions of the same pages where nothing they depend on has changed.',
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
    .option(
      '--sample <file>',
      'a sample.json from `clear-a11y sample`: walk its pages in order (pages without findings too), mark each one reviewed after checking it by hand, and state the sample and how much of it was reviewed in the audit report. Scan the sample first: clear-a11y scan $(cat sample.txt)',
    )
    .option('--no-browser', 'do not open a browser: only import answers and write the audit report')
    .option(
      '--previous-session <list>',
      'earlier review session folders to carry verdicts from (comma-separated). Default: every session in <out>/review that shares a page with this one',
      (v: string) => parseList(v),
    )
    .option(
      '--no-carry',
      'ask every question again: do not carry verdicts from earlier review sessions, even where nothing changed',
    )
    .option(
      '--reopen-carried',
      'ask again the questions whose verdicts were carried from an earlier review session',
    )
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
    if (flags.sample) {
      io.out('Note: a sample is set when a session starts; --sample is ignored when resuming.\n');
    }
    if (flags.previousSession?.length) {
      io.out(
        'Note: verdicts are carried only when a session starts; --previous-session is ignored when resuming.\n',
      );
    }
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
    const sample = flags.sample
      ? parseSampleFile(JSON.parse(await readFile(flags.sample, 'utf-8')), flags.sample)
      : undefined;
    session = createSession({
      result,
      reportPath,
      tester: flags.tester ?? defaultTester(),
      ...(flags.page?.length ? { pages: flags.page } : {}),
      ...(sample ? { sample } : {}),
    });
    dir = sessionDir(join(outRoot, 'review'), session.id);
    io.out(`Started review session ${session.id} for ${session.tester}.\n`);
    if (session.sample) {
      const pages = session.sample.pages;
      const unscanned = pages.filter((p) => p.scanned === false).length;
      io.out(
        `The review walks the sample of ${pages.length} page(s) in ${session.sample.templates.length} template(s), seed ${session.sample.seed}, in order.\n`,
      );
      if (unscanned)
        io.out(
          `Note: ${unscanned} sampled page(s) are not in this scan, so they have no findings to judge; check them by hand, or scan the sample first: clear-a11y scan $(cat sample.txt)\n`,
        );
    }
    if (flags.carry !== false) {
      session = await carryEarlier(session, flags, join(outRoot, 'review'), result, io, show);
    }
    await saveSession(dir, session);
  }

  if (flags.reopenCarried) {
    const reopened = reopenCarried(session);
    session = reopened.session;
    io.out(
      reopened.reopened
        ? `Re-opened ${reopened.reopened} carried verdict(s): they are asked again, with the earlier verdict shown.\n`
        : 'This session has no carried verdicts to re-open.\n',
    );
    await saveSession(dir, session);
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
  const openPages = sampleCoverage(session)?.open ?? 0;
  if (flags.browser && (before.pending > 0 || openPages > 0)) {
    io.out(
      `Opening a browser window to review ${before.pending} finding(s)${openPages ? ` on ${openPages} sampled page(s)` : ''}. In the window: Alt+Shift+A agree, Alt+Shift+D disagree, Alt+Shift+S skip, Alt+Shift+M new issue, Alt+Shift+R read the focused element with the virtual screen reader. Close the window to stop; the session is saved after every action.\n`,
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
      onShowPage: ({ stop, position, total }) => {
        io.out(`  ${position}/${total} page ${stop.url} [${stop.template}]\n`);
      },
    });
    session = out.session;
    if (out.reason === 'closed') io.out('The browser window was closed.\n');
  } else if (flags.browser) {
    io.out(
      session.sample
        ? 'Every finding in scope has a verdict, and every sampled page is marked.\n'
        : 'Every finding in scope already has a verdict.\n',
    );
  }

  const written = await writeSessionOutputs(dir, session, TOOL);
  const s = sessionStats(session);
  io.out(
    `Review: ${s.confirmed} confirmed, ${s.rejected} rejected, ${s.skipped} skipped, ${s.pending} not reviewed, ${s.manual} logged by you.` +
      (s.carried ? ` ${s.carried} of the decisions were carried from an earlier review.` : '') +
      (s.totalTimeMs ? ` Review time ${formatDuration(s.totalTimeMs)}` : '') +
      (s.averageItemMs ? `, ${formatDuration(s.averageItemMs)} per item on average.` : '.') +
      '\n',
  );
  const coverage = sampleCoverage(session);
  if (coverage) {
    io.out(
      `Sample: ${coverage.reviewed} of ${coverage.sampled} page(s) reviewed, covering ${coverage.templatesReviewed} of ${coverage.templates} template(s) (${coverage.pagesRepresented} of ${coverage.pagesFound} page(s) found).\n`,
    );
  }
  io.out(`Wrote audit report: ${show(written.auditHtml)} (and ${show(written.auditJson)})\n`);
  io.out(`Wrote calibration answers: ${show(written.calibration)}\n`);
  if (s.pending || coverage?.open) io.out(`Resume with: clear-a11y review ${show(dir)}\n`);
}

/**
 * Carries verdicts from earlier sessions of the same pages into a new session (#178): the folders
 * given with --previous-session, else every session in `<out>/review` that shares a page.
 */
async function carryEarlier(
  session: ReviewSession,
  flags: ReviewFlags,
  root: string,
  result: ScanResult,
  io: Io,
  show: (p: string) => string,
): Promise<ReviewSession> {
  let earlier: ReviewSession[];
  if (flags.previousSession?.length) {
    earlier = [];
    for (const path of flags.previousSession) earlier.push((await loadSession(path)).session);
  } else {
    const found = await findEarlierSessions(root, session);
    for (const dir of found.unreadable) {
      io.out(`Note: skipped ${show(dir)}: not a review session this version can read.\n`);
    }
    earlier = found.sessions;
  }
  if (!earlier.length) return session;
  const carried = carryVerdicts(session, earlier, result.retest ? { retest: result.retest } : {});
  const s = carried.summary;
  if (!s.carried && !s.askedAgain && !s.groups) return session;
  const from = s.sessions.map((e) => e.id).join(', ');
  io.out(
    (s.carried
      ? `Carried ${s.carried} verdict(s) from earlier review session(s) ${from}: nothing they depend on has changed, so they are not asked again. Use --reopen-carried to answer them again, or Previous in the review window to change one.`
      : `No verdicts carried from earlier review session(s) ${from}.`) +
      (s.groups
        ? ` Carried ${s.groups} group answer(s) for problems repeated across pages; they filled in ${s.groupApplied} more verdict(s). Use "Ask the group again" on the group's item to undo one.`
        : '') +
      (s.askedAgain
        ? ` ${s.askedAgain} question(s) are asked again because the evidence changed; the earlier verdict is shown with each.`
        : '') +
      '\n',
  );
  return carried.session;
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
