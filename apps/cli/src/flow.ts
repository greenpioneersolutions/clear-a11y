import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import {
  formatFlowIssues,
  RECORDER_LIMITS,
  recorderToFlow,
  type RecorderToFlowResult,
} from '@clear-a11y/core';
import { InvalidArgumentError, type Command } from 'commander';
import type { Io } from './program.js';

export interface FlowImportFlags {
  out?: string;
  id?: string;
  force?: boolean;
}

const idArg = (v: string): string => {
  if (!/^[A-Za-z0-9-]{1,40}$/.test(v))
    throw new InvalidArgumentError('use up to 40 letters, digits and dashes');
  return v;
};

/** `checkout.json` -> `checkout.flow.json`, next to the recording. */
export function defaultFlowPath(recording: string): string {
  const ext = extname(recording);
  const stem = basename(recording, ext.toLowerCase() === '.json' ? ext : '');
  return join(dirname(recording), `${stem}.flow.json`);
}

/** What `clear-a11y flow import` prints after writing the flow. */
export function importSummary(result: RecorderToFlowResult, written: string): string {
  const scans = result.flow.steps.filter((s) => s.do === 'scan').length;
  const lines = [
    `Wrote ${written} (${result.flow.steps.length} steps, ${scans} scan step${scans === 1 ? '' : 's'}).`,
  ];
  if (result.warnings.length) {
    lines.push('', 'Warnings:');
    for (const w of result.warnings)
      lines.push(`  ${w.step !== undefined ? `step ${w.step}: ` : ''}${w.message}`);
  }
  lines.push('');
  if (result.todos > 0) {
    lines.push(
      `The flow has ${result.todos} TODO step${result.todos === 1 ? '' : 's'}. It won't run until you replace or remove ${result.todos === 1 ? 'it' : 'each one'}.`,
    );
  } else if (!result.valid) {
    lines.push('The flow needs changes before it runs:', formatFlowIssues(result.issues));
  }
  lines.push(
    'Read the flow before you run it: check each target, the scan steps and the placeholders. A flow file holds placeholders only; never put a password in it.',
    '',
  );
  return lines.join('\n');
}

/** Adds `clear-a11y flow import` to the program. The conversion lives in @clear-a11y/core. */
export function addFlowCommand(program: Command, io: Io): void {
  const flow = program
    .command('flow')
    .description('Recorded flow helpers (see docs/flows.md). Subcommand: import.');
  flow
    .command('import')
    .alias('convert')
    .description(
      "Convert a Chrome DevTools Recorder export (JSON) into a flow file for you to read before using it. Offline: nothing in the recording runs. Typed text is never copied: each field gets a ${secret:name} placeholder. Steps a flow can't express (other tabs or frames, customStep, a click with no usable selector) are written as TODO steps, and the flow won't run until you replace them (exit code 1).",
    )
    .argument('<recording>', 'the Recorder export (.json)')
    .option(
      '-o, --out <file>',
      'where to write the flow (default: <recording>.flow.json beside it)',
    )
    .option(
      '--id <id>',
      'flow id: letters, digits and dashes (default: from the recording title)',
      idArg,
    )
    .option('--force', 'overwrite the output file if it exists')
    .action(async (recordingArg: string, flags: FlowImportFlags) => {
      const cwd = io.cwd ?? process.cwd();
      const recording = resolve(cwd, recordingArg);
      const info = await stat(recording);
      if (!info.isFile()) throw new Error(`${recordingArg} is not a file.`);
      if (info.size > RECORDER_LIMITS.maxBytes)
        throw new Error(
          `${recordingArg} is larger than ${RECORDER_LIMITS.maxBytes / 1024} KiB; record a shorter journey.`,
        );
      const out = flags.out ? resolve(cwd, flags.out) : defaultFlowPath(recording);
      if (out === recording) throw new Error('The flow would overwrite the recording; pass --out.');

      const result = recorderToFlow(
        await readFile(recording, 'utf-8'),
        flags.id ? { id: flags.id } : {},
      );
      try {
        await writeFile(out, JSON.stringify(result.flow, null, 2) + '\n', {
          flag: flags.force ? 'w' : 'wx',
        });
      } catch (err) {
        if ((err as { code?: string }).code === 'EEXIST')
          throw new Error(`${out} already exists. Pass --force to overwrite it, or --out.`);
        throw err;
      }
      io.out(importSummary(result, out));
      if (result.todos > 0 || !result.valid) io.setExitCode(1);
    });
}
