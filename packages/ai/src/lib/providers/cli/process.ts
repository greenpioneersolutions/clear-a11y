import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { SpawnLike } from '../types.js';

export interface RunCliOptions {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  stdin?: string;
  timeoutMs: number;
  signal?: AbortSignal;
  /** Cap per stream: stdout and stderr are each kept to at most this many bytes. Default 1 MiB. */
  maxOutputBytes?: number;
  /** Test hook: the OS to behave as (command resolution, tree kill). Default `process.platform`. */
  platform?: NodeJS.Platform;
  /** Test hook: how long to wait for 'close' after a kill before giving up. Default `KILL_GRACE_MS`. */
  killGraceMs?: number;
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

/**
 * After a kill, how long to wait for the child's 'close' before destroying its pipes and returning anyway.
 * A grandchild that inherited the pipes can hold them open forever; this guarantees we never hang.
 */
export const KILL_GRACE_MS = 3_000;

/** Kills the child and everything it started. Never throws. */
export function killTree(
  child: Pick<ChildProcess, 'pid' | 'kill'>,
  spawnFn: SpawnLike = spawn,
  platform: NodeJS.Platform = process.platform,
): void {
  const pid = child.pid;
  try {
    if (platform === 'win32') {
      if (pid !== undefined) {
        const killer = spawnFn('taskkill', ['/pid', String(pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
          shell: false,
        });
        killer.on('error', () => {
          try {
            child.kill('SIGKILL');
          } catch {
            // already gone
          }
        });
        return;
      }
      child.kill('SIGKILL');
      return;
    }
    if (pid !== undefined) {
      try {
        // The child was started detached, so it leads its own process group: kill the whole group.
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

const isFile = async (p: string): Promise<boolean> => {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
};

/** Env lookup that ignores case, as Windows does (`{...process.env}` keeps `Path`). */
const envValueIgnoreCase = (env: Record<string, string>, name: string): string | undefined => {
  if (env[name] !== undefined) return env[name];
  const upper = name.toUpperCase();
  const key = Object.keys(env).find((k) => k.toUpperCase() === upper);
  return key === undefined ? undefined : env[key];
};

/** Finds `command` the way Windows does: each PATH dir in order, each PATHEXT extension in order. */
async function searchWindowsPath(command: string, env: Record<string, string>): Promise<string | undefined> {
  const dirs = (envValueIgnoreCase(env, 'PATH') ?? '')
    .split(';')
    .map((d) => d.trim().replace(/^"(.*)"$/, '$1'))
    .filter(Boolean);
  const exts = (envValueIgnoreCase(env, 'PATHEXT') || '.COM;.EXE;.BAT;.CMD')
    .split(';')
    .map((e) => e.trim())
    .filter(Boolean);
  const lower = command.toLowerCase();
  const names = exts.some((e) => lower.endsWith(e.toLowerCase())) ? [command] : exts.map((e) => command + e);
  for (const dir of dirs) {
    for (const name of names) {
      // Native join: win32 on Windows; elsewhere (tests that pretend to be win32) it matches the real fs.
      const candidate = path.join(dir, name);
      if (await isFile(candidate)) return candidate;
    }
  }
  return undefined;
}

/**
 * The JS entry of an npm cmd-shim, e.g. `"%dp0%\node_modules\@github\copilot\npm-loader.js"` or (older shims)
 * `"%~dp0\..\pkg\bin\cli.js"`, resolved against the shim's folder. Undefined when it is not a node shim.
 */
async function npmShimEntry(shimFile: string): Promise<string | undefined> {
  let text: string;
  try {
    text = await readFile(shimFile, 'utf8');
  } catch {
    return undefined;
  }
  // Only shims that run node: running another interpreter's script with node would be wrong.
  if (!/\bnode(?:\.exe)?\b/i.test(text)) return undefined;
  let entry: string | undefined;
  for (const m of text.matchAll(/"%(?:dp0%|~dp0)\\([^"\r\n%]+)"/gi)) {
    const rel = m[1] ?? '';
    // Skip the interpreter itself (`"%dp0%\node.exe"`) and any other binary.
    if (/\.(?:exe|com)$/i.test(rel) || /(?:^|\\)node$/i.test(rel)) continue;
    entry = rel; // the script comes last, right before %*
  }
  if (entry === undefined) return undefined;
  const parts = entry.split(/[\\/]+/).filter(Boolean);
  const full = path.join(path.win32.dirname(shimFile), ...parts);
  return (await isFile(full)) ? full : undefined;
}

/**
 * Turns a command into something `spawn` can start with `shell: false`.
 *
 * Off Windows the command is returned unchanged. On Windows, npm installs CLIs as `.cmd` shims, and Node
 * (since 18.20.2, CVE-2024-27980) refuses to spawn `.cmd`/`.bat` without a shell. We never use a shell,
 * because the prompt holds untrusted page text, so we find the shim's JS entry and run it with node instead.
 * Throws when the command is a `.cmd`/`.bat` that is not a recognisable npm shim.
 */
export async function resolveCommand(
  command: string,
  env: Record<string, string>,
  platform: NodeJS.Platform = process.platform,
): Promise<{ command: string; prefixArgs: string[] }> {
  if (platform !== 'win32') return { command, prefixArgs: [] };
  const file = /[\\/]/.test(command) ? command : await searchWindowsPath(command, env);
  // Not found: let spawn report ENOENT as usual.
  if (file === undefined) return { command, prefixArgs: [] };
  const ext = path.win32.extname(file).toLowerCase();
  if (ext === '.exe' || ext === '.com') return { command: file, prefixArgs: [] };
  if (ext === '.js' || ext === '.cjs' || ext === '.mjs') return { command: process.execPath, prefixArgs: [file] };
  if (ext === '.cmd' || ext === '.bat') {
    const entry = await npmShimEntry(file);
    if (entry !== undefined) return { command: process.execPath, prefixArgs: [entry] };
    throw new Error(
      `${command} is a ${ext} script that can't be started without a shell; set ai.cliCommand to the program's .exe or .js file`,
    );
  }
  return { command: file, prefixArgs: [] };
}

const blankResult = (): ProcessResult => ({
  stdout: '',
  stderr: '',
  exitCode: null,
  timedOut: false,
  aborted: false,
  truncated: false,
});

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * Runs a CLI with no shell. The prompt travels through stdin or argv, so no shell ever parses it.
 * Process failures are reported in the result, never thrown, and the promise always settles: after any
 * kill, a grace timer returns the result even if the child's pipes never close.
 */
export async function runCliProcess(o: RunCliOptions, spawnFn: SpawnLike = spawn): Promise<ProcessResult> {
  // The output cap applies per stream: stdout and stderr are each kept to at most `cap` bytes.
  const cap = o.maxOutputBytes ?? DEFAULT_MAX_OUTPUT;
  const platform = o.platform ?? process.platform;
  const graceMs = o.killGraceMs ?? KILL_GRACE_MS;

  const early = blankResult();
  if (o.signal?.aborted) {
    early.aborted = true;
    return early;
  }
  let resolved: { command: string; prefixArgs: string[] };
  try {
    resolved = await resolveCommand(o.command, o.env, platform);
  } catch (err) {
    early.spawnError = errorMessage(err);
    return early;
  }
  // The signal may have fired while we looked the command up.
  if (o.signal?.aborted) {
    early.aborted = true;
    return early;
  }

  return new Promise<ProcessResult>((resolve) => {
    const result = blankResult();
    const bufs: Record<'stdout' | 'stderr', Buffer[]> = { stdout: [], stderr: [] };
    const sizes = { stdout: 0, stderr: 0 };
    let settled = false;
    const timers: { main?: NodeJS.Timeout; grace?: NodeJS.Timeout } = {};
    // Exit code from 'exit', used when the grace timer has to finish without 'close'.
    let exitSeen = false;
    let exitCodeFromExit: number | null = null;
    let child: ChildProcess;

    const finish = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timers.main);
      clearTimeout(timers.grace);
      o.signal?.removeEventListener('abort', onAbort);
      result.stdout = Buffer.concat(bufs.stdout).toString('utf8');
      result.stderr = Buffer.concat(bufs.stderr).toString('utf8');
      resolve(result);
    };

    const onGrace = (): void => {
      for (const stream of [child.stdout, child.stderr, child.stdin]) {
        try {
          stream?.destroy();
        } catch {
          // ignore
        }
      }
      if (exitSeen) result.exitCode = exitCodeFromExit;
      finish();
    };

    /** Every kill path goes through here, so every kill arms the grace timer. */
    const kill = (): void => {
      if (settled) return;
      killTree(child, spawnFn, platform);
      timers.grace ??= setTimeout(onGrace, graceMs);
    };

    const onAbort = (): void => {
      if (settled) return;
      result.aborted = true;
      kill();
    };

    try {
      child = spawnFn(resolved.command, [...resolved.prefixArgs, ...o.args], {
        cwd: o.cwd,
        env: o.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: platform !== 'win32',
        windowsHide: true,
        shell: false,
      });
    } catch (err) {
      result.spawnError = errorMessage(err);
      finish();
      return;
    }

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
        kill();
      }
    };
    child.stdout?.on('data', collect('stdout'));
    child.stderr?.on('data', collect('stderr'));
    child.stdout?.on('error', () => undefined);
    child.stderr?.on('error', () => undefined);

    child.on('error', (err) => {
      if (child.pid === undefined) {
        // It never started (ENOENT, EACCES, ...): nothing to kill and nothing more will come.
        result.spawnError = err.message;
        result.exitCode = null;
        finish();
        return;
      }
      // It did start (e.g. a failed signal or pipe error): don't return while it may still be running.
      // Kill it and let 'close' or the grace timer finish.
      kill();
    });

    child.on('exit', (code) => {
      exitSeen = true;
      exitCodeFromExit = code;
    });

    child.on('close', (code) => {
      result.exitCode = code;
      if (platform !== 'win32' && child.pid !== undefined) {
        // Kill anything the CLI left running in its process group (daemons) before the caller checks the jail.
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          // group already empty
        }
      }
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

    timers.main = setTimeout(() => {
      if (settled) return;
      result.timedOut = true;
      kill();
    }, o.timeoutMs);

    o.signal?.addEventListener('abort', onAbort, { once: true });
  });
}
