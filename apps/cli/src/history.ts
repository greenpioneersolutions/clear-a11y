import { resolve } from 'node:path';
import {
  RUN_EVENT_SOURCES,
  RunEventSourceSchema,
  RunEventTargetTypeSchema,
  resolveConfig,
  type ClearA11yConfig,
  type RunEventSource,
  type RunEventTargetType,
  type ScanResult,
} from '@clear-a11y/core';
import {
  filterHistory,
  historyToText,
  pruneIndex,
  readIndex,
  type WriteIndexOptions,
} from '@clear-a11y/reporter';
import { buildIndexEntry, readConfigFile, type IndexEntryContext } from '@clear-a11y/runner';
import { InvalidArgumentError, type Command } from 'commander';
import type { Io } from './program.js';

/** The folder the CLI treats as the project: the scan index path is relative to it (RFC 0002). */
const projectDir = (io: Io): string => io.cwd ?? process.cwd();

/**
 * The `index` option for `writeReports`: one scan index entry for this saved report, unless the
 * config turns the index off. `context` takes the same values as the scan's run analytics event,
 * so the index and analytics agree. Problems adding the entry go to stderr; the report is written
 * either way.
 */
export function scanIndexOption(
  io: Io,
  config: Pick<ClearA11yConfig, 'index'>,
  result: ScanResult,
  context: IndexEntryContext,
): { index?: WriteIndexOptions } {
  if (!config.index.enabled) return {};
  return {
    index: {
      path: resolve(projectDir(io), config.index.path),
      entry: buildIndexEntry(result, context),
      onWarning: (message) => io.err(`clear-a11y: ${message}\n`),
    },
  };
}

/** `YYYY-MM-DD` (UTC midnight) or an ISO 8601 date-time. */
export function parseDate(value: string): Date {
  const date = /^\d{4}-\d{2}-\d{2}(?:[T ].*)?$/.test(value) ? new Date(value) : undefined;
  if (!date || Number.isNaN(date.getTime()))
    throw new InvalidArgumentError('expected a date: YYYY-MM-DD or an ISO date-time');
  return date;
}

function parseSource(value: string): RunEventSource {
  const parsed = RunEventSourceSchema.safeParse(value);
  if (!parsed.success)
    throw new InvalidArgumentError(`expected one of ${RUN_EVENT_SOURCES.join(', ')}`);
  return parsed.data;
}

function parseTarget(value: string): RunEventTargetType {
  const parsed = RunEventTargetTypeSchema.safeParse(value);
  if (!parsed.success)
    throw new InvalidArgumentError(
      `expected one of ${RunEventTargetTypeSchema.options.join(', ')}`,
    );
  return parsed.data;
}

interface IndexFlags {
  index?: string;
  config?: string;
}

interface HistoryFlags extends IndexFlags {
  source?: RunEventSource;
  target?: RunEventTargetType;
  url?: string;
  since?: Date;
  json?: boolean;
}

interface PruneFlags extends IndexFlags {
  before?: Date;
}

/** `--index`, else `index.path` from `--config` (default `.clear-a11y/index.jsonl`), from the project folder. */
async function indexPathOf(flags: IndexFlags, io: Io): Promise<string> {
  const cwd = projectDir(io);
  if (flags.index) return resolve(cwd, flags.index);
  const file = flags.config ? await readConfigFile(resolve(cwd, flags.config)) : {};
  return resolve(cwd, resolveConfig(file).index.path);
}

const indexOptions = (command: Command): Command =>
  command
    .option(
      '--index <file>',
      'the scan index file (default: index.path from the config, .clear-a11y/index.jsonl)',
    )
    .option('-c, --config <file>', 'JSON config file, for index.path');

/** Adds `clear-a11y history` and `clear-a11y history prune` to the program. */
export function addHistoryCommand(program: Command, io: Io): void {
  const history = indexOptions(
    program
      .command('history')
      .description(
        "List the scans saved in this project's scan index (.clear-a11y/index.jsonl), newest first: when, which entry point, the first URL or repo, findings by tier and the report path. The index stays on this machine; `history prune` removes entries whose report is gone.",
      )
      .option(
        '--source <source>',
        `only scans from this entry point: ${RUN_EVENT_SOURCES.join(', ')}`,
        parseSource,
      )
      .option('--target <type>', 'only url, repo or app scans', parseTarget)
      .option('--url <prefix>', 'only scans with a page whose URL starts with this')
      .option(
        '--since <date>',
        'only scans that finished at or after this: YYYY-MM-DD (UTC) or an ISO date-time',
        parseDate,
      ),
  )
    .option('--json', 'print the matching entries as a JSON array')
    .action(async (flags: HistoryFlags) => {
      const indexPath = await indexPathOf(flags, io);
      const { entries, skipped } = await readIndex(indexPath);
      const listed = filterHistory(entries, {
        ...(flags.source ? { source: flags.source } : {}),
        ...(flags.target ? { target: flags.target } : {}),
        ...(flags.url !== undefined ? { urlPrefix: flags.url } : {}),
        ...(flags.since ? { since: flags.since } : {}),
      });
      if (flags.json) io.out(JSON.stringify(listed, null, 2) + '\n');
      else io.out(historyToText(listed, { indexPath, cwd: projectDir(io), total: entries.length }));
      if (skipped > 0)
        io.err(
          `clear-a11y: skipped ${skipped} unreadable line${skipped === 1 ? '' : 's'} in ${indexPath}.\n`,
        );
    });

  indexOptions(
    history
      .command('prune')
      .description(
        'Remove scan index entries whose report.json no longer exists. With --before, also remove entries of scans that finished before that date. Rewrites the index under its lock, so scans running at the same time are not lost. Reports are never deleted.',
      )
      .option(
        '--before <date>',
        'also remove scans that finished before this: YYYY-MM-DD (UTC) or an ISO date-time',
        parseDate,
      ),
  ).action(async (flags: PruneFlags) => {
    const indexPath = await indexPathOf(flags, io);
    const result = await pruneIndex(indexPath, flags.before ? { before: flags.before } : {});
    if (result.kept + result.removed + result.skipped === 0) {
      io.out(`Nothing to prune in ${indexPath}.\n`);
      return;
    }
    const reasons = [
      ...(result.missingReport ? [`${result.missingReport} with a missing report`] : []),
      ...(result.older ? [`${result.older} older than ${flags.before?.toISOString()}`] : []),
    ];
    io.out(
      `Removed ${result.removed} ${result.removed === 1 ? 'entry' : 'entries'}${
        reasons.length ? ` (${reasons.join(', ')})` : ''
      }, kept ${result.kept}, in ${indexPath}.\n`,
    );
    if (result.skipped > 0)
      io.err(
        `clear-a11y: dropped ${result.skipped} unreadable line${result.skipped === 1 ? '' : 's'} from ${indexPath}.\n`,
      );
  });
}
