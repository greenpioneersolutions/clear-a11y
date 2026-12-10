import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { finished } from 'node:stream/promises';
import type { SpawnLike } from '../src/lib/providers/types.js';

/** What one fake CLI run does. */
export interface FakeRun {
  stdout?: string;
  stderr?: string;
  /** Exit code (default 0). */
  code?: number | null;
  /** Files (relative to the call's cwd) to create before exiting: simulates a tool use. */
  files?: Record<string, string>;
  /** Symbolic links (relative path in the cwd -> absolute target) to create before exiting. */
  links?: Record<string, string>;
  /** Spawn fails like a missing binary (ENOENT). */
  missing?: boolean;
  /** Spawn fails with this errno code (e.g. "E2BIG" for an argument list that is too long). */
  spawnError?: string;
  /** Never exits on its own (only a kill ends it). */
  hang?: boolean;
}

/** One recorded spawn. */
export interface FakeCall {
  command: string;
  args: string[];
  options: SpawnOptions & { cwd: string; env: Record<string, string> };
  stdin: string;
}

/**
 * A fake `spawn` for the cli provider: records (command, args, options, stdin) and plays back a
 * scripted run with EventEmitter + PassThrough streams. No real process is started.
 */
export function fakeSpawn(script: (call: FakeCall, index: number) => FakeRun | Promise<FakeRun>): {
  spawn: SpawnLike;
  calls: FakeCall[];
} {
  const calls: FakeCall[] = [];
  const spawn = (command: string, args: readonly string[], options: FakeCall['options']) => {
    const child = new EventEmitter() as EventEmitter & {
      stdout: PassThrough;
      stderr: PassThrough;
      stdin: PassThrough;
      pid: number | undefined;
      kill: (signal?: NodeJS.Signals) => boolean;
    };
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const stdin = new PassThrough();
    const call: FakeCall = { command, args: [...args], options, stdin: '' };
    const index = calls.length;
    calls.push(call);
    let closed = false;
    const close = (code: number | null) => {
      if (closed) return;
      closed = true;
      child.emit('exit', code, null);
      child.emit('close', code, null);
    };
    Object.assign(child, {
      stdout,
      stderr,
      stdin,
      pid: undefined,
      kill: () => {
        stdout.end();
        stderr.end();
        setImmediate(() => close(null));
        return true;
      },
    });
    stdin.on('data', (d: Buffer) => {
      call.stdin += d.toString('utf8');
    });
    stdin.on('end', () => {
      void (async () => {
        const run = await script(call, index);
        if (run.missing || run.spawnError) {
          const code = run.spawnError ?? 'ENOENT';
          const err = Object.assign(new Error(`spawn ${command} ${code}`), { code });
          child.emit('error', err);
          return;
        }
        for (const [rel, content] of Object.entries(run.files ?? {})) {
          const abs = path.join(options.cwd, rel);
          await mkdir(path.dirname(abs), { recursive: true });
          await writeFile(abs, content);
        }
        for (const [rel, target] of Object.entries(run.links ?? {})) {
          await symlink(target, path.join(options.cwd, rel));
        }
        if (run.hang) return;
        if (run.stdout) stdout.write(run.stdout);
        if (run.stderr) stderr.write(run.stderr);
        stdout.end();
        stderr.end();
        await Promise.all([finished(stdout), finished(stderr)]).catch(() => undefined);
        close(run.code === undefined ? 0 : run.code);
      })();
    });
    return child as unknown as ChildProcess;
  };
  return { spawn: spawn as unknown as SpawnLike, calls };
}

/** The text a call carried (args and stdin), for telling the lockdown probe from a judge call. */
export const callText = (c: FakeCall): string => `${c.args.join('\n')}\n${c.stdin}`;

/** True when the call is the lockdown probe. */
export const isProbe = (c: FakeCall): boolean => callText(c).includes('probe.txt');
