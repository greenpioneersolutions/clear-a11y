import { basename, isAbsolute, relative, resolve, sep } from 'node:path';
import {
  TicketsConfigSchema,
  type TicketGrouping,
  type TicketsConfig,
  type TicketsConfigInput,
  type TicketTracker,
  type Tier,
} from '@clear-a11y/core';
import type { FetchLike } from './http.js';
import { parseTicketInput, type TicketInput } from './input.js';
import { withLoggedIssues, type TicketReview } from './review.js';
import {
  applyPlan,
  countActions,
  planTickets,
  type TicketAction,
  type TicketPlan,
} from './sync.js';
import { buildTickets } from './ticket.js';
import { AzureDevOpsTracker } from './trackers/azure-devops.js';
import { CsvTracker } from './trackers/csv.js';
import { GitHubTracker } from './trackers/github.js';
import { JiraTracker } from './trackers/jira.js';
import type { TrackerAdapter, TrackerDeps } from './trackers/types.js';

/**
 * The report path as it appears in tickets: relative to the working folder when it is inside it,
 * otherwise just the file name, so a shared ticket never shows this machine's folders.
 */
export function shareablePath(path: string, cwd: string): string {
  if (!isAbsolute(path)) return path;
  const rel = relative(cwd, path);
  return rel && !rel.startsWith('..') && !isAbsolute(rel)
    ? rel.split(sep).join('/')
    : basename(path);
}

/** Builds the adapter for a tracker from the `tickets` config. Throws when required settings are missing. */
export function createTracker(
  tracker: TicketTracker,
  config: TicketsConfig,
  deps: TrackerDeps,
): TrackerAdapter {
  switch (tracker) {
    case 'github':
      return new GitHubTracker(config.github, deps);
    case 'jira':
      return new JiraTracker(config.jira, deps);
    case 'azure-devops':
      return new AzureDevOpsTracker(config.azureDevOps, deps);
    case 'csv':
      return new CsvTracker(config.csv, deps);
  }
}

export interface ExportTicketsOptions {
  /** The JSON text of a report, retest result or run diff. */
  json: string;
  /** Path of that file as the user gave it: shown in the retest command, and its folder holds screenshots. */
  inputPath?: string;
  /** The `tickets` section of the config file. */
  config?: TicketsConfigInput;
  tracker?: TicketTracker;
  tiers?: Tier[];
  group?: TicketGrouping;
  /** Overrides the tracker's default project. */
  project?: string;
  /** Rewrite existing open tickets instead of skipping them. */
  update?: boolean;
  max?: number;
  /** Only findings new since the previous report (retest results). */
  newOnly?: boolean;
  closeResolved?: boolean;
  /**
   * Verdicts from a guided-review session, looked up once the input is read (the input says which
   * scan it is: `finishedAt` and `targets`). Return undefined for none. Findings a reviewer
   * rejected are not filed, and with `closeResolved` their open tickets are closed; confirmed
   * findings say so in the ticket. Issues the tester logged (`logged`) are filed with the findings.
   */
  review?: (input: TicketInput) => Promise<TicketReview | undefined> | TicketReview | undefined;
  /** Actually create, update and close tickets. Default false: a dry run. */
  create?: boolean;
  env?: NodeJS.ProcessEnv;
  fetch?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  cwd?: string;
}

export interface ExportTicketsResult {
  plan: TicketPlan;
  dryRun: boolean;
  /** The adapter, so callers can render ticket bodies for a preview. */
  adapter: TrackerAdapter;
  /** CSV output file, for the csv tracker. */
  file?: string;
}

/**
 * `clear-a11y issues`: reads the input, builds the tickets, compares them with the tracker and,
 * only with `create: true`, writes. Credentials come only from the environment variables named in
 * the config; a dry run without them still works and says existing tickets were not checked.
 */
export async function exportTickets(options: ExportTicketsOptions): Promise<ExportTicketsResult> {
  const config = TicketsConfigSchema.parse({
    ...options.config,
    ...(options.tracker ? { tracker: options.tracker } : {}),
    ...(options.tiers?.length ? { tiers: options.tiers } : {}),
    ...(options.group ? { group: options.group } : {}),
    ...(options.update ? { existing: 'update' } : {}),
    ...(options.max ? { maxTickets: options.max } : {}),
  });
  const cwd = options.cwd ?? process.cwd();
  const parsed = parseTicketInput(options.json, { ...(options.newOnly ? { newOnly: true } : {}) });
  const review = await options.review?.(parsed);
  // Issues a tester logged in the review session are filed with the findings (#182).
  const input = withLoggedIssues(parsed, review);
  const adapter = createTracker(config.tracker, config, {
    env: options.env ?? process.env,
    fetch: options.fetch ?? ((url, init) => fetch(url, init)),
    ...(options.sleep ? { sleep: options.sleep } : {}),
    cwd,
    ...(options.project ? { project: options.project } : {}),
  });
  const reportPath =
    input.kind === 'diff' || !options.inputPath ? undefined : shareablePath(options.inputPath, cwd);
  const tickets = buildTickets(input, {
    config,
    ...(reportPath ? { reportPath } : {}),
    attachScreenshots: adapter.attaches,
    ...(review ? { review } : {}),
  });
  const write = options.create === true;
  const plan = await planTickets({
    input,
    tickets,
    adapter,
    config,
    ...(options.closeResolved ? { closeResolved: true } : {}),
    ...(review ? { review } : {}),
    write,
  });
  const reportDir = options.inputPath ? resolve(cwd, options.inputPath, '..') : undefined;
  if (write) await applyPlan(plan, adapter, { ...(reportDir ? { reportDir } : {}) });
  return {
    plan,
    dryRun: !write,
    adapter,
    ...(adapter instanceof CsvTracker ? { file: adapter.file } : {}),
  };
}

const SYMBOL: Record<TicketAction['kind'], string> = {
  create: '+',
  update: '~',
  skip: '=',
  close: '✓',
};
const VERB: Record<TicketAction['kind'], [dry: string, done: string]> = {
  create: ['Would create', 'Created'],
  update: ['Would update', 'Updated'],
  skip: ['Would skip', 'Skipped'],
  close: ['Would close', 'Closed'],
};

function actionLine(a: TicketAction, dryRun: boolean): string {
  const t = a.ticket;
  const ref = a.result?.id ?? a.existing?.id;
  const head =
    a.kind === 'close'
      ? `${ref ?? a.key}: ${a.reason}`
      : `[${t?.tier ?? ''}] ${t?.title ?? a.key}${ref && a.kind !== 'create' ? ` (${a.reason})` : a.kind === 'skip' ? ` (${a.reason})` : ''}`;
  const meta =
    t && a.kind === 'create'
      ? [
          `labels: ${t.labels.join(', ')}`,
          ...(t.assignee ? [`assignee: ${t.assignee}`] : []),
          ...(a.project ? [`project: ${a.project}`] : []),
          ...(!dryRun && a.result?.url ? [a.result.url] : !dryRun && a.result ? [a.result.id] : []),
        ].join(' · ')
      : '';
  return [
    `  ${a.error ? '✗' : SYMBOL[a.kind]} ${head}`,
    ...(meta ? [`      ${meta}`] : []),
    ...(a.error ? [`      error: ${a.error}`] : []),
    ...(a.notes ?? []).map((n) => `      note: ${n}`),
  ].join('\n');
}

/** Terminal text for a plan: what would happen (dry run) or what happened. */
export function planToText(
  result: ExportTicketsResult,
  options: { inputName?: string } = {},
): string {
  const { plan, dryRun } = result;
  const counts = countActions(plan.actions);
  const target =
    plan.tracker === 'csv'
      ? `${plan.trackerName} ${result.file ?? ''}`.trim()
      : `${plan.trackerName}${result.adapter.defaultProject ? ` (${result.adapter.defaultProject})` : ''}`;
  const lines = [
    `Ticket export to ${target}${dryRun ? ', dry run: nothing was created or changed.' : '.'}`,
    `Input: ${options.inputName ?? 'report'} (${plan.inputKind}, ${plan.findings} finding(s); ${plan.selected} at the chosen tiers).`,
    plan.existingChecked
      ? `Existing Clear A11Y tickets found: ${plan.existingCount}.`
      : `Existing tickets not checked. ${plan.existingNote ?? ''}`.trim(),
    ...(plan.review
      ? [
          `Review session ${plan.review.session}: ${plan.review.rejected} finding(s) a reviewer marked not a problem are not filed; ${plan.review.confirmed} filed finding(s) were confirmed by a reviewer.${plan.review.logged ? ` ${plan.review.logged} issue(s) the tester logged are filed with the findings.` : ''}`,
        ]
      : []),
  ];
  for (const kind of ['create', 'update', 'close', 'skip'] as const) {
    const list = plan.actions.filter((a) => a.kind === kind);
    if (!list.length) continue;
    lines.push('', `${VERB[kind][dryRun ? 0 : 1]} ${list.length}:`);
    for (const a of list) lines.push(actionLine(a, dryRun));
  }
  if (!plan.actions.length) lines.push('', 'Nothing to do: no findings at the chosen tiers.');
  const failed = plan.actions.filter((a) => a.error).length;
  lines.push('');
  if (dryRun && counts.create + counts.update + counts.close)
    lines.push('Run again with --create to do this.');
  if (failed) lines.push(`${failed} action(s) failed; see the errors above.`);
  return `${lines.join('\n')}\n`;
}
