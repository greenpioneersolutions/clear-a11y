import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import type { Logger } from '@clear-a11y/browser';
import {
  createRedactionSet,
  describeFlowStep,
  findingId,
  FLOW_LIMITS,
  flowPlaceholders,
  flowState,
  formatFlowIssues,
  parseFlow,
  parseSecretsFile,
  resolveFlowValues,
  secretsFileModeProblem,
  type Finding,
  type Flow,
  type FlowRun,
  type FlowStep,
  type RedactionSet,
  type ScanResult,
} from '@clear-a11y/core';
import { withEncodedForms } from './encoded-redaction.js';

/**
 * Recorded flows in the runner (ADR 0035, ADR 0036): reading the flow files and the secrets file,
 * resolving every placeholder before the first step, and the run's redaction set. Replaying the
 * steps is `replayFlow` in @clear-a11y/crawler; `scan` calls both.
 */

/** A flow ready to replay, or one that can't start (its reason names placeholders, never values). */
export interface PreparedFlow {
  flow: Flow;
  /** The file as named in the config or on the command line. */
  file?: string;
  /** Text to type at each `type` step, by step number from 0. Absent when the flow can't start. */
  values?: ReadonlyMap<number, string>;
  /** Why the flow can't start (missing or refused placeholders, an unreadable secrets file). */
  problem?: string;
  /** True when the flow types at least one value from a placeholder. */
  usesPlaceholders: boolean;
}

/** A flow file that could not be read or isn't a valid flow. */
export interface FlowFileProblem {
  file: string;
  message: string;
}

/** An open file: checked and read through the same handle, so the path can't change in between. */
export interface OpenedFile {
  stat(): Promise<{ mode: number; size: number; isFile(): boolean }>;
  readText(): Promise<string>;
  close(): Promise<void>;
}

/**
 * Opens `path` for reading without blocking on a FIFO or device (`O_NONBLOCK` where the platform
 * has it). Everything after the open goes through the handle.
 */
export async function openForReading(path: string): Promise<OpenedFile> {
  const fh = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  return {
    stat: () => fh.stat(),
    readText: () => fh.readFile('utf-8'),
    close: () => fh.close(),
  };
}

/** The text of a regular file of at most `maxBytes`, or 'too-large'. Throws when it can't be read. */
async function readSmallFile(path: string, maxBytes: number): Promise<string | 'too-large'> {
  const file = await openForReading(path);
  try {
    const info = await file.stat();
    if (!info.isFile()) throw new Error('not a file');
    if (info.size > maxBytes) return 'too-large';
    const text = await file.readText();
    return Buffer.byteLength(text, 'utf-8') > maxBytes ? 'too-large' : text;
  } finally {
    await file.close();
  }
}

/** Reads and validates flow files. Errors name the file and the field, never file contents. */
export async function loadFlowFiles(
  files: readonly string[],
  cwd: string = process.cwd(),
): Promise<{ flows: { flow: Flow; file: string }[]; problems: FlowFileProblem[] }> {
  const flows: { flow: Flow; file: string }[] = [];
  const problems: FlowFileProblem[] = [];
  const ids = new Map<string, string>();
  for (const file of [...new Set(files)]) {
    const path = resolve(cwd, file);
    let text: string;
    try {
      const read = await readSmallFile(path, FLOW_LIMITS.maxBytes);
      if (read === 'too-large') {
        problems.push({
          file,
          message: `the flow file is larger than ${FLOW_LIMITS.maxBytes / 1024} KiB`,
        });
        continue;
      }
      text = read;
    } catch {
      problems.push({ file, message: 'the flow file could not be read' });
      continue;
    }
    const parsed = parseFlow(text);
    if (!parsed.ok) {
      problems.push({ file, message: `not a valid flow:\n${formatFlowIssues(parsed.issues)}` });
      continue;
    }
    const other = ids.get(parsed.flow.id);
    if (other !== undefined) {
      problems.push({
        file,
        message: `flow id "${parsed.flow.id}" is already used by ${other}; flow ids must be unique within a run`,
      });
      continue;
    }
    ids.set(parsed.flow.id, file);
    flows.push({ flow: parsed.flow, file });
  }
  return { flows, problems };
}

/** What git says about the secrets file. */
export type GitAnswer =
  | { kind: 'repo'; tracked: boolean; ignored: boolean }
  | { kind: 'not-a-repo' }
  | { kind: 'no-git' }
  /** Git ran but couldn't answer (for example "dubious ownership"): the file is refused. */
  | { kind: 'error'; message: string };

/**
 * Why the secrets file must not be read because of git (ADR 0036, section 2), or undefined when
 * it may: refused when git tracks it, or wouldn't ignore it. Pure.
 */
export function secretsFileGitProblem(path: string, git: GitAnswer): string | undefined {
  if (git.kind === 'error') {
    return `git could not tell whether ${path} is ignored (${git.message}); fix that, or move the file outside the repository`;
  }
  if (git.kind !== 'repo') return undefined;
  if (git.tracked) {
    return `${path} is tracked by git; remove it from the repository (\`git rm --cached ${path}\`) and add it to .gitignore`;
  }
  if (!git.ignored) {
    return `${path} is not ignored by git; add it (or the .clear-a11y/ folder) to .gitignore`;
  }
  return undefined;
}

type GitRun = (
  args: string[],
  cwd: string,
) => Promise<{ code: number | 'missing'; stderr?: string }>;

const runGit: GitRun = (args, cwd) =>
  new Promise((done) => {
    // No shell: the path is one argument, after `--`.
    execFile(
      'git',
      args,
      // English messages, so "not a git repository" can be recognised.
      { cwd, timeout: 10_000, windowsHide: true, env: { ...process.env, LC_ALL: 'C' } },
      (err, _out, stderr) => {
        if (!err) return done({ code: 0 });
        const e = err as NodeJS.ErrnoException & { code?: unknown };
        if (e.code === 'ENOENT') return done({ code: 'missing' });
        return done({ code: typeof e.code === 'number' ? e.code : 1, stderr: String(stderr) });
      },
    );
  });

/** The first line of git's error output, at most 200 characters. Pure. */
const firstLine = (text: string | undefined): string =>
  (text ?? '').split('\n')[0]?.trim().slice(0, 200) || 'git failed';

/** Asks git directly whether it tracks or ignores `path` (no parsing of ignore files). */
export async function askGit(path: string, git: GitRun = runGit): Promise<GitAnswer> {
  const cwd = dirname(path);
  const name = basename(path);
  const inside = await git(['rev-parse', '--is-inside-work-tree'], cwd);
  if (inside.code === 'missing') return { kind: 'no-git' };
  if (inside.code !== 0) {
    // Only a clear "not a git repository" means no repository; anything else (such as git
    // refusing a repository with "dubious ownership") is a failure, not a pass.
    return /not a git repository/i.test(firstLine(inside.stderr))
      ? { kind: 'not-a-repo' }
      : { kind: 'error', message: firstLine(inside.stderr) };
  }
  const tracked = await git(['ls-files', '--error-unmatch', '--', name], cwd);
  const ignored = await git(['check-ignore', '-q', '--', name], cwd);
  if (tracked.code === 'missing' || ignored.code === 'missing') return { kind: 'no-git' };
  // check-ignore exits 0 (ignored), 1 (not ignored) or 128 (failed).
  if (typeof ignored.code === 'number' && ignored.code > 1) {
    return { kind: 'error', message: firstLine(ignored.stderr) };
  }
  return { kind: 'repo', tracked: tracked.code === 0, ignored: ignored.code === 0 };
}

export interface SecretsFileDeps {
  askGit: (path: string) => Promise<GitAnswer>;
  /** Opens the file once; its mode is checked and its text read through the same handle. */
  open: (path: string) => Promise<
    Pick<OpenedFile, 'readText' | 'close'> & {
      stat(): Promise<{ mode: number; isFile(): boolean }>;
    }
  >;
  platform: NodeJS.Platform;
}

const defaultSecretsDeps: SecretsFileDeps = {
  askGit: (path) => askGit(path),
  open: (path) => openForReading(path),
  platform: process.platform,
};

export type ReadSecretsResult =
  { ok: true; secrets: Record<string, string>; warning?: string } | { ok: false; error: string };

/**
 * Reads the local secrets file for `${secret:}` placeholders (ADR 0036, section 2), keeping only
 * the names in `keep`. Not read at all when no flow uses a secret. Refused when git tracks it or
 * wouldn't ignore it, or (on macOS and Linux) when other users can read it. A missing file reads
 * as empty, so each missing name is reported by `resolveFlowValues`. Errors never quote the file.
 */
export async function readFlowSecrets(
  file: string,
  keep: readonly string[],
  cwd: string = process.cwd(),
  deps: SecretsFileDeps = defaultSecretsDeps,
): Promise<ReadSecretsResult> {
  if (keep.length === 0) return { ok: true, secrets: {} };
  let gitWarning: string | undefined;
  const path = resolve(cwd, file);
  let handle: Awaited<ReturnType<SecretsFileDeps['open']>>;
  try {
    handle = await deps.open(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { ok: true, secrets: {}, warning: `the secrets file ${file} does not exist` };
    }
    return { ok: false, error: `the secrets file ${file} could not be read` };
  }
  let text: string;
  try {
    let info: { mode: number; isFile(): boolean };
    try {
      info = await handle.stat();
    } catch {
      return { ok: false, error: `the secrets file ${file} could not be read` };
    }
    if (!info.isFile()) return { ok: false, error: `the secrets file ${file} is not a file` };
    const git = await deps.askGit(path);
    const gitProblem = secretsFileGitProblem(file, git);
    if (gitProblem) return { ok: false, error: gitProblem };
    if (deps.platform !== 'win32') {
      const modeProblem = secretsFileModeProblem(info.mode, file);
      if (modeProblem) return { ok: false, error: modeProblem };
    }
    try {
      text = await handle.readText();
    } catch {
      return { ok: false, error: `the secrets file ${file} could not be read` };
    }
    gitWarning =
      git.kind === 'no-git'
        ? `git was not found, so ${file} was not checked against .gitignore`
        : undefined;
  } finally {
    await handle.close().catch(() => undefined);
  }
  const parsed = parseSecretsFile(text, keep);
  if (!parsed.ok) return { ok: false, error: `${file}: ${parsed.error}` };
  return {
    ok: true,
    secrets: parsed.secrets,
    ...(gitWarning !== undefined ? { warning: gitWarning } : {}),
  };
}

/**
 * Resolves every flow's placeholders before any step runs (ADR 0036, section 1) and builds the
 * run's redaction set from every resolved value. A flow with a missing or refused placeholder
 * gets a `problem` and doesn't start; the others are unaffected.
 */
export function prepareFlows(
  flows: readonly { flow: Flow; file?: string }[],
  sources: { env: Readonly<Record<string, string | undefined>>; secrets?: Record<string, string> },
  secretsError?: string,
): { prepared: PreparedFlow[]; redaction: RedactionSet } {
  const resolvedValues: { placeholder: string; value: string }[] = [];
  const prepared = flows.map(({ flow, file }): PreparedFlow => {
    const uses = flowPlaceholders(flow);
    const usesPlaceholders = uses.length > 0;
    const base = { flow, ...(file !== undefined ? { file } : {}), usesPlaceholders };
    if (secretsError && uses.some((u) => u.kind === 'secret')) {
      return { ...base, problem: secretsError };
    }
    const result = resolveFlowValues(flow, {
      env: sources.env,
      ...(sources.secrets ? { secrets: sources.secrets } : {}),
    });
    if (!result.ok) {
      return { ...base, problem: result.problems.map((p) => p.message).join('; ') };
    }
    resolvedValues.push(...result.resolved);
    return { ...base, values: result.values };
  });
  // Encoded copies of the values (base64, hex and the rest) are redacted too (#565).
  return { prepared, redaction: withEncodedForms(createRedactionSet(resolvedValues)) };
}

/** Secret names (`${secret:name}`) the flows use, once each. */
export function secretNames(flows: readonly { flow: Flow }[]): string[] {
  const names = new Set<string>();
  for (const { flow } of flows)
    for (const p of flowPlaceholders(flow)) if (p.kind === 'secret') names.add(p.name);
  return [...names];
}

/** Viewports a flow runs at: its own `viewports` list, by name, or every configured one. Pure. */
export function flowViewports<V extends { name: string }>(
  flow: Pick<Flow, 'viewports'>,
  viewports: readonly V[],
): V[] {
  if (!flow.viewports) return [...viewports];
  const wanted = new Set(flow.viewports.map((v) => v.toLowerCase()));
  return viewports.filter((v) => wanted.has(v.name.toLowerCase()));
}

/** The record of a flow that never started: every `scan` step not scanned. Pure. */
export function notStartedRun(
  prepared: Pick<PreparedFlow, 'flow' | 'file'>,
  viewport: string,
  reason: string,
): FlowRun {
  return {
    id: prepared.flow.id,
    name: prepared.flow.name,
    ...(prepared.file !== undefined ? { file: prepared.file } : {}),
    viewport,
    status: 'not-started',
    steps: [],
    stopped: { step: 0, reason },
    scans: scanSteps(prepared.flow).map(({ step, index }) => ({
      step: index + 1,
      state: flowState(prepared.flow, step),
      status: 'not-scanned' as const,
    })),
  };
}

/** The flow's `scan` steps with their numbers from 0. Pure. */
export function scanSteps(
  flow: Flow,
): { step: Extract<FlowStep, { do: 'scan' }>; index: number }[] {
  return flow.steps.flatMap((step, index) => (step.do === 'scan' ? [{ step, index }] : []));
}

/** `flow "checkout" stopped at step 5 (click button "Pay"): reason`. Pure. */
export function flowStopMessage(flow: Flow, stepIndex: number, reason: string): string {
  const step = flow.steps[stepIndex];
  const where =
    step === undefined
      ? 'before its first step'
      : `at step ${stepIndex + 1} (${describeFlowStep(step)})`;
  return `flow "${flow.id}" stopped ${where}: ${reason}`;
}

/**
 * A finding with every resolved value replaced by `[redacted]` (ADR 0036, section 4), also in its
 * encoded forms (`withEncodedForms`: base64, hex, percent, entities, string escapes). Its id is
 * computed again from the redacted fields when redaction changed any of them, so the id doesn't
 * change when a password does. Pure.
 */
export function redactFinding(finding: Finding, redaction: RedactionSet): Finding {
  if (redaction.fieldValues.length === 0) return finding;
  const redacted = withEncodedForms(redaction).redactDeep(finding);
  if (JSON.stringify(redacted) === JSON.stringify(finding)) return finding;
  return { ...redacted, id: findingId(redacted) };
}

/**
 * The whole result with every resolved value replaced, as typed and encoded: findings (ids
 * recomputed), errors, pages, resolved findings, flow records and the rest. Reports, run events
 * and the scan index are built from this, so none of them can hold a typed value. Pure.
 */
export function redactScanResult(result: ScanResult, redaction: RedactionSet): ScanResult {
  if (redaction.fieldValues.length === 0) return result;
  const set = withEncodedForms(redaction);
  const { findings, ...rest } = result;
  return {
    ...set.redactDeep(rest),
    findings: findings.map((f) => redactFinding(f, set)),
  };
}

/** A logger whose messages and data pass through the redaction set first, encoded forms too. */
export function redactingLogger(log: Logger, plain: RedactionSet): Logger {
  if (plain.fieldValues.length === 0) return log;
  const redaction = withEncodedForms(plain);
  const wrap =
    (fn: Logger['info']): Logger['info'] =>
    (message, data) =>
      fn(redaction.redact(message), data === undefined ? undefined : redaction.redactDeep(data));
  return {
    debug: wrap(log.debug.bind(log)),
    info: wrap(log.info.bind(log)),
    warn: wrap(log.warn.bind(log)),
    error: wrap(log.error.bind(log)),
  };
}

/** Warnings about values too short to redact in free text, naming placeholders only. Pure. */
export function shortValueWarnings(redaction: RedactionSet): string[] {
  return redaction.shortPlaceholders.map(
    (p) =>
      `${p}: the value is shorter than 4 characters, so it is masked in fields but not replaced in report text`,
  );
}

/** One line per flow run for the CLI summary. Pure. */
export function formatFlowSummary(runs: readonly FlowRun[]): string[] {
  return runs.map((run) => {
    const scanned = run.scans.filter((s) => s.status === 'scanned').length;
    const head = `Flow "${run.id}" (${run.viewport}): ${scanned} of ${run.scans.length} scan step(s) scanned`;
    if (run.status === 'completed') return `${head}.`;
    return `${head}; ${run.status === 'not-started' ? 'not started' : `stopped at step ${run.stopped?.step ?? 0}`}: ${run.stopped?.reason ?? ''}`;
  });
}
