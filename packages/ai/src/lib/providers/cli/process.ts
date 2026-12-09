import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { SpawnLike } from '../types.js';

export interface RunCliOptions {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  stdin?: string;
  timeoutMs: number;
  signal?: AbortSignal;
  /** Cap per stream. Default 1 MiB. */
  maxOutputBytes?: number;
}

export interface ProcessResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  aborted: boolean;
  truncated: boolean;
  spawnError?: string;
}

const DEFAULT_MAX_OUTPUT = 1_048_576;

/** Kills the child and everything it started. Never throws. */
function killTree(child: ChildProcess, spawnFn: SpawnLike): void {
  const pid = child.pid;
  try {
    if (process.platform === 'win32') {
      if (pid !== undefined) {
        const killer = spawnFn('taskkill', ['/pid', String(pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
          shell: false,
        });
        killer.on('error', () => child.kill('SIGKILL'));
        return;
      }
      child.kill('SIGKILL');
      return;
    }
    if (pid !== undefined) {
      try {
        process.kill(-pid, 'SIGKILL');
        return;
      } catch {
        // fall through to killing just the child
      }
    }
    child.kill('SIGKILL');
  } catch {
    // already gone
  }
}

/**
 * Runs a CLI with no shell. The prompt travels through stdin or argv, so no shell ever parses it.
 * Process failures are reported in the result, never thrown.
 */
export function runCliProcess(o: RunCliOptions, spawnFn: SpawnLike = spawn): Promise<ProcessResult> {
  const cap = o.maxOutputBytes ?? DEFAULT_MAX_OUTPUT;

  return new Promise<ProcessResult>((resolve) => {
    const result: ProcessResult = {
      stdout: '',
      stderr: '',
      exitCode: null,
      timedOut: false,
      aborted: false,
      truncated: false,
    };
    let settled = false;
    let timer: NodeJS.Timeout | undefined;

    const finish = (): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      o.signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };

    let child: ChildProcess;
    const onAbort = (): void => {
      if (settled) return;
      result.aborted = true;
      killTree(child, spawnFn);
    };

    try {
      child = spawnFn(o.command, o.args, {
        cwd: o.cwd,
        env: o.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        windowsHide: true,
        shell: false,
      });
    } catch (err) {
      result.spawnError = err instanceof Error ? err.message : String(err);
      finish();
      return;
    }

    const bufs: Record<'stdout' | 'stderr', Buffer[]> = { stdout: [], stderr: [] };
    const sizes = { stdout: 0, stderr: 0 };
    const collect = (name: 'stdout' | 'stderr') => (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      const room = cap - sizes[name];
      if (room > 0) {
        const part = buf.length > room ? buf.subarray(0, room) : buf;
        bufs[name].push(part);
        sizes[name] += part.length;
      }
      if (buf.length > room && !result.truncated) {
        result.truncated = true;
        killTree(child, spawnFn);
      }
    };
    child.stdout?.on('data', collect('stdout'));
    child.stderr?.on('data', collect('stderr'));
    child.stdout?.on('error', () => undefined);
    child.stderr?.on('error', () => undefined);

    child.on('error', (err) => {
      result.spawnError = err.message;
      result.exitCode = null;
      finish();
    });

    child.on('close', (code) => {
      result.stdout = Buffer.concat(bufs.stdout).toString('utf8');
      result.stderr = Buffer.concat(bufs.stderr).toString('utf8');
      result.exitCode = code;
      finish();
    });

    // EPIPE is expected when the CLI exits before reading all of stdin.
    child.stdin?.on('error', () => undefined);
    try {
      if (o.stdin !== undefined) child.stdin?.write(o.stdin);
      child.stdin?.end();
    } catch {
      // ignore
    }

    timer = setTimeout(() => {
      if (settled) return;
      result.timedOut = true;
      killTree(child, spawnFn);
    }, o.timeoutMs);

    if (o.signal) {
      if (o.signal.aborted) onAbort();
      else o.signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}
