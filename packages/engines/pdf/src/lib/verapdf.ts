import { execFile } from 'node:child_process';
import { parseVeraPdfReport, type PdfValidation } from './report.js';

/** Validates PDF files. The engine and repo scans take one; tests pass a fake. */
export interface PdfValidator {
  /** Whether the validator can run here; when not, a one-line reason for the user. */
  available(): Promise<{ ok: true; version: string } | { ok: false; reason: string }>;
  /** Validates local files, one result per file (same order is not guaranteed: match by `file`). */
  validate(files: readonly string[]): Promise<PdfValidation[]>;
}

export interface VeraPdfOptions {
  /** The veraPDF command. Default `verapdf` on the PATH. */
  command?: string;
  /** A validation profile file instead of the built-in PDF/UA-1 profile. */
  profile?: string;
  /** Time limit for one run, in milliseconds. */
  timeoutMs?: number;
}

/** Failed checks veraPDF lists per rule (it counts all of them). */
const MAX_FAILURES_DISPLAYED = 20;
const MAX_OUTPUT = 64 * 1024 * 1024;

/** How a veraPDF process ended. */
export interface RunResult {
  /** Exit code; null when the process could not start or was killed. */
  code: number | null;
  stdout: string;
  stderr: string;
  /** The command does not exist. */
  notFound?: boolean;
  /** Killed at the time limit. */
  timedOut?: boolean;
}

function run(command: string, args: readonly string[], timeoutMs: number): Promise<RunResult> {
  // Windows ships veraPDF as verapdf.bat, which Node only starts through a shell. Arguments are
  // our temp file paths and the configured profile path, quoted.
  const batch = process.platform === 'win32' && /\.(bat|cmd)$/i.test(command);
  const argv = batch ? args.map((a) => `"${a.replace(/"/g, '')}"`) : [...args];
  return new Promise((resolve) => {
    execFile(
      batch ? `"${command}"` : command,
      argv,
      {
        timeout: timeoutMs,
        maxBuffer: MAX_OUTPUT,
        windowsHide: true,
        shell: batch,
        encoding: 'utf-8',
      },
      (error, stdout, stderr) => {
        const code = !error ? 0 : typeof error.code === 'number' ? error.code : null;
        resolve({
          code,
          stdout,
          stderr,
          ...(error?.code === 'ENOENT' ? { notFound: true } : {}),
          ...(error?.killed ? { timedOut: true } : {}),
        });
      },
    );
  });
}

/** The arguments for one validation run (exported for tests). */
export function veraPdfArgs(files: readonly string[], profile?: string): string[] {
  return [
    ...(profile ? ['--profile', profile] : ['--flavour', 'ua1']),
    '--format',
    'json',
    '--maxfailuresdisplayed',
    String(MAX_FAILURES_DISPLAYED),
    '--',
    ...files,
  ];
}

/** A one-line reason veraPDF could not start, for the "PDF checks skipped" message. */
export function startFailure(result: RunResult, command: string): string {
  if (result.notFound)
    return `veraPDF not found ("${command}"). Install it from https://verapdf.org/software/ (it needs Java 11 or later) or set pdf.verapdf to its path`;
  const output = `${result.stderr}\n${result.stdout}`;
  if (/java/i.test(output) && /not found|no java|unable to locate|JAVA_HOME/i.test(output))
    return 'veraPDF needs Java 11 or later, and Java was not found';
  const first = output.trim().split('\n')[0]?.slice(0, 200);
  if (result.code === 0)
    return `"${command}" does not look like veraPDF (--version printed: ${first || 'nothing'})`;
  return `veraPDF did not start ("${command}" exited with ${result.code ?? 'a signal'}${first ? `: ${first}` : ''})`;
}

/** Runs the veraPDF command line (https://verapdf.org), opt-in, needs Java. */
export function createVeraPdfValidator(options: VeraPdfOptions = {}): PdfValidator {
  const command = options.command ?? 'verapdf';
  const timeoutMs = options.timeoutMs ?? 120_000;
  let availability: ReturnType<PdfValidator['available']> | undefined;
  return {
    available() {
      availability ??= run(command, ['--version'], 60_000).then((r) => {
        const version = /veraPDF\s+([\d.]+)/i.exec(r.stdout)?.[1];
        return r.code === 0 && version
          ? { ok: true as const, version }
          : { ok: false as const, reason: startFailure(r, command) };
      });
      return availability;
    },
    async validate(files) {
      if (!files.length) return [];
      const result = await run(command, veraPdfArgs(files, options.profile), timeoutMs);
      // Exit codes: 0 compliant, 1 not compliant, 7 a file could not be parsed, 8 encrypted. All
      // of them still print a report; anything without one is an error.
      if (result.timedOut) throw new Error(`veraPDF took longer than ${timeoutMs} ms`);
      if (!result.stdout.trim()) throw new Error(startFailure(result, command));
      return parseVeraPdfReport(result.stdout);
    },
  };
}
