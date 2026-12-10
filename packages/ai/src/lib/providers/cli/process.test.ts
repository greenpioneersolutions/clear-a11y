import { EventEmitter } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import type { SpawnLike } from '../types.js';
import { withJail } from './jail.js';
import { killTree, resolveCommand, runCliProcess } from './process.js';

const node = process.execPath;
const isWin = process.platform === 'win32';
const base = { cwd: os.tmpdir(), env: { PATH: process.env['PATH'] ?? '' }, timeoutMs: 10_000 };
const run = (script: string, extra: Partial<Parameters<typeof runCliProcess>[0]> = {}) =>
  runCliProcess({ ...base, command: node, args: ['-e', script], ...extra });

async function waitDead(pid: number, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

async function waitForPidFile(file: string, ms = 3000): Promise<number> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const pid = Number(await readFile(file, 'utf8'));
      if (pid > 0) return pid;
    } catch {
      // not written yet
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`pid file never appeared: ${file}`);
}

/** Above any real pid_max, so a group kill of -FAKE_PID can only fail with ESRCH and never hits a real process. */
const FAKE_PID = 2_000_000_000;

class FakeChild extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  kill = vi.fn((_signal?: NodeJS.Signals | number) => true);
  constructor(public pid: number | undefined) {
    super();
  }
}

interface SpawnCall {
  command: string;
  args: string[];
  options: Record<string, unknown>;
}

/** pid null = the process never started (as after ENOENT). */
function fakeSpawn(
  setup: (child: FakeChild) => void = () => undefined,
  pid: number | null = FAKE_PID,
) {
  const calls: SpawnCall[] = [];
  const children: FakeChild[] = [];
  const fn = vi.fn((command: string, args: string[], options: Record<string, unknown>) => {
    calls.push({ command, args, options });
    const child = new FakeChild(pid ?? undefined);
    children.push(child);
    setup(child);
    return child;
  });
  return { fn: fn as unknown as SpawnLike, spy: fn, calls, children };
}

function nth<T>(items: readonly T[], i: number): T {
  const item = items[i];
  if (item === undefined) throw new Error(`expected an item at index ${i}`);
  return item;
}

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

describe('runCliProcess', () => {
  it('passes stdin through to stdout', async () => {
    const r = await run('process.stdin.pipe(process.stdout)', { stdin: 'hello <script>' });
    expect(r.stdout).toBe('hello <script>');
    expect(r.exitCode).toBe(0);
    expect(r.timedOut).toBe(false);
  });

  it('passes the exit code through', async () => {
    const r = await run('process.exit(3)');
    expect(r.exitCode).toBe(3);
  });

  it('kills on timeout', async () => {
    const t0 = Date.now();
    const r = await run('setTimeout(() => {}, 10000)', { timeoutMs: 200 });
    expect(r.timedOut).toBe(true);
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it.skipIf(isWin)(
    'kills the whole process tree',
    async () => {
      await withJail(async (dir) => {
        const pidFile = path.join(dir, 'child.pid');
        const script = `
          const { spawn } = require('node:child_process');
          const fs = require('node:fs');
          const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
          fs.writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));
          process.stdout.write('ready');
          setTimeout(() => {}, 30000);
        `;
        const r = await run(script, { timeoutMs: 2000 });
        expect(r.timedOut).toBe(true);
        expect(r.stdout).toBe('ready');
        const pid = await waitForPidFile(pidFile);
        expect(await waitDead(pid, 3000)).toBe(true);
      });
    },
    15_000,
  );

  it.skipIf(isWin)(
    'kills leftovers in the process group after a normal exit',
    async () => {
      await withJail(async (dir) => {
        const pidFile = path.join(dir, 'daemon.pid');
        const script = `
          const { spawn } = require('node:child_process');
          const fs = require('node:fs');
          const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
          c.unref();
          fs.writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));
          process.stdout.write('ready');
        `;
        const r = await run(script, { timeoutMs: 5000 });
        expect(r.timedOut).toBe(false);
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toBe('ready');
        const pid = await waitForPidFile(pidFile);
        expect(await waitDead(pid, 3000)).toBe(true);
      });
    },
    15_000,
  );

  it.skipIf(isWin)(
    'returns promptly when a leftover that inherited stdout outlives a normal exit',
    async () => {
      await withJail(async (dir) => {
        const pidFile = path.join(dir, 'leftover.pid');
        // The leftover shares our stdout and stderr pipes, so 'close' can't fire while it lives.
        const script = `
          const { spawn } = require('node:child_process');
          const fs = require('node:fs');
          const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: ['ignore', 'inherit', 'inherit'] });
          c.unref();
          fs.writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));
          process.stdout.write('answer');
        `;
        const t0 = Date.now();
        const r = await run(script, { timeoutMs: 8000, killGraceMs: 5000 });
        expect(Date.now() - t0).toBeLessThan(2500);
        expect(r.timedOut).toBe(false);
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toBe('answer');
        const pid = await waitForPidFile(pidFile);
        expect(await waitDead(pid, 3000)).toBe(true);
      });
    },
    20_000,
  );

  it('reports an abort', async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 150);
    const r = await run('setTimeout(() => {}, 10000)', { signal: ac.signal });
    expect(r.aborted).toBe(true);
    expect(r.timedOut).toBe(false);
  });

  it('does not spawn when the signal is already aborted', async () => {
    const s = fakeSpawn();
    const ac = new AbortController();
    ac.abort();
    const r = await runCliProcess(
      { ...base, command: 'fake-cli', args: [], signal: ac.signal },
      s.fn,
    );
    expect(r.aborted).toBe(true);
    expect(r.exitCode).toBeNull();
    expect(s.spy).not.toHaveBeenCalled();
  });

  it('caps output and flags truncation', async () => {
    const r = await run(
      "const b = Buffer.alloc(65536, 'a'); let n = 0; const w = () => { while (n++ < 32) if (!process.stdout.write(b)) return void process.stdout.once('drain', w); }; w();",
      { maxOutputBytes: 1024 },
    );
    expect(r.truncated).toBe(true);
    expect(r.stdout.length).toBeLessThanOrEqual(1024);
  });

  it('reports a missing binary as spawnError', async () => {
    const r = await runCliProcess({ ...base, command: 'clear-a11y-no-such-binary', args: [] });
    expect(r.spawnError).toMatch(/ENOENT/);
    expect(r.exitCode).toBeNull();
  });

  it('does not use a shell', async () => {
    const marker = path.join(os.tmpdir(), `clear-a11y-noshell-${process.pid}`);
    const r = await run('console.log(process.argv[1])', {
      args: ['-e', 'console.log(process.argv[1])', `; touch ${marker}`],
    });
    expect(r.stdout).toContain('; touch');
    await expect(readFile(marker, 'utf8')).rejects.toThrow();
  });
});

describe('runCliProcess with a fake spawn', () => {
  it('spawns with no shell, its own process group on POSIX, piped stdio, and env/cwd unchanged', async () => {
    const s = fakeSpawn((c) => setImmediate(() => c.emit('close', 0)));
    const env = { PATH: '/only/this', FOO: 'bar' };
    const cwd = path.join(os.tmpdir(), 'clear-a11y-cli-fake-jail');
    const r = await runCliProcess(
      { command: node, args: ['a', 'b c'], cwd, env, timeoutMs: 5000 },
      s.fn,
    );
    expect(r.exitCode).toBe(0);
    expect(s.calls).toHaveLength(1);
    const call = nth(s.calls, 0);
    expect(call.command).toBe(node);
    expect(call.args).toEqual(['a', 'b c']);
    expect(call.options).toEqual({
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
      shell: false,
    });
    expect(call.options['env']).toBe(env);
  });

  it('returns after a kill even when the pipes never close', async () => {
    // The child "exits" when killed, but its pipes stay open forever (a grandchild holding them).
    const s = fakeSpawn((c) => {
      c.kill.mockImplementation(() => {
        setImmediate(() => c.emit('exit', null, 'SIGKILL'));
        return true;
      });
    });
    const t0 = Date.now();
    const r = await runCliProcess(
      {
        ...base,
        command: 'fake-cli',
        args: [],
        timeoutMs: 20,
        killGraceMs: 100,
        platform: 'linux',
      },
      s.fn,
    );
    expect(r.timedOut).toBe(true);
    expect(r.exitCode).toBeNull();
    expect(Date.now() - t0).toBeLessThan(2000);
    const child = nth(s.children, 0);
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    expect(child.stdout.destroyed).toBe(true);
    expect(child.stderr.destroyed).toBe(true);
    expect(child.stdin.destroyed).toBe(true);
  });

  it('keeps the exit code and is not a timeout when the CLI exits but its pipes never close', async () => {
    const s = fakeSpawn((c) => setImmediate(() => c.emit('exit', 0, null)));
    const t0 = Date.now();
    const r = await runCliProcess(
      {
        ...base,
        command: 'fake-cli',
        args: [],
        timeoutMs: 300,
        killGraceMs: 100,
        platform: 'linux',
      },
      s.fn,
    );
    expect(r.timedOut).toBe(false);
    expect(r.exitCode).toBe(0);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(nth(s.children, 0).stdout.destroyed).toBe(true);
  });

  it('returns after an abort even when nothing ever closes', async () => {
    const s = fakeSpawn();
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 20);
    const r = await runCliProcess(
      {
        ...base,
        command: 'fake-cli',
        args: [],
        signal: ac.signal,
        killGraceMs: 100,
        platform: 'linux',
      },
      s.fn,
    );
    expect(r.aborted).toBe(true);
    expect(r.exitCode).toBeNull();
  });

  it('kills instead of returning on an error after a successful spawn', async () => {
    const s = fakeSpawn();
    let settled = false;
    const p = runCliProcess(
      { ...base, command: 'fake-cli', args: [], platform: 'linux' },
      s.fn,
    ).then((r) => {
      settled = true;
      return r;
    });
    await tick();
    const child = nth(s.children, 0);
    child.emit('error', new Error('kill EPERM'));
    await tick();
    expect(settled).toBe(false);
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    child.emit('close', null);
    const r = await p;
    expect(r.spawnError).toBeUndefined();
    expect(r.stderr).toContain('kill EPERM');
    expect(r.exitCode).toBeNull();
  });

  it('signals only once when kill itself emits an error (no recursion)', async () => {
    const s = fakeSpawn((c) => {
      // ChildProcess.kill emits 'error' synchronously on EPERM.
      c.kill.mockImplementation(() => {
        c.emit('error', new Error('kill EPERM'));
        return false;
      });
    });
    const p = runCliProcess(
      {
        ...base,
        command: 'fake-cli',
        args: [],
        timeoutMs: 20,
        killGraceMs: 100,
        platform: 'linux',
      },
      s.fn,
    );
    const r = await p;
    expect(r.timedOut).toBe(true);
    expect(nth(s.children, 0).kill).toHaveBeenCalledTimes(1);
    expect(r.stderr).toContain('kill EPERM');
  });

  it('treats an error before the process started as a spawn error', async () => {
    const s = fakeSpawn(
      (c) =>
        setImmediate(() =>
          c.emit('error', Object.assign(new Error('spawn fake-cli ENOENT'), { code: 'ENOENT' })),
        ),
      null,
    );
    const r = await runCliProcess(
      { ...base, command: 'fake-cli', args: [], platform: 'linux' },
      s.fn,
    );
    expect(r.spawnError).toMatch(/ENOENT/);
    expect(r.exitCode).toBeNull();
  });

  it('uses taskkill for the tree on Windows', async () => {
    const s = fakeSpawn();
    const r = await runCliProcess(
      {
        ...base,
        command: 'fake-cli',
        args: [],
        env: { PATH: '', SystemRoot: 'D:\\Win' },
        timeoutMs: 20,
        killGraceMs: 100,
        platform: 'win32',
      },
      s.fn,
    );
    expect(r.timedOut).toBe(true);
    expect(nth(s.calls, 0).options['detached']).toBe(false);
    const killer = nth(s.calls, 1);
    expect(killer.command).toBe('D:\\Win\\System32\\taskkill.exe');
    expect(killer.args).toEqual(['/pid', String(FAKE_PID), '/T', '/F']);
    expect(killer.options).toMatchObject({ shell: false, windowsHide: true });
  });

  it('on Windows skips taskkill once the child has exited (its pid may be reused) and relies on the grace timer', async () => {
    const s = fakeSpawn((c) => setImmediate(() => c.emit('exit', 0, null)));
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 30);
    const r = await runCliProcess(
      {
        ...base,
        command: 'fake-cli',
        args: [],
        env: { PATH: '' },
        signal: ac.signal,
        killGraceMs: 500,
        platform: 'win32',
      },
      s.fn,
    );
    expect(r.aborted).toBe(true);
    expect(r.exitCode).toBe(0);
    expect(s.calls).toHaveLength(1);
    expect(nth(s.children, 0).kill).not.toHaveBeenCalled();
  });
});

describe('killTree', () => {
  it('runs taskkill /pid <pid> /T /F on Windows and falls back to child.kill if taskkill fails', () => {
    const s = fakeSpawn();
    const child = { pid: 4321, kill: vi.fn(() => true) };
    killTree(child, s.fn, 'win32', { systemroot: 'E:\\WINNT' });
    expect(s.calls).toEqual([
      {
        command: 'E:\\WINNT\\System32\\taskkill.exe',
        args: ['/pid', '4321', '/T', '/F'],
        options: expect.objectContaining({ shell: false }),
      },
    ]);
    expect(child.kill).not.toHaveBeenCalled();
    nth(s.children, 0).emit('error', new Error('spawn taskkill ENOENT'));
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
  });

  it('kills the child directly when there is no pid (POSIX)', () => {
    const s = fakeSpawn();
    const child = { pid: undefined, kill: vi.fn(() => true) };
    killTree(child, s.fn, 'linux');
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    expect(s.spy).not.toHaveBeenCalled();
  });
});

const NPM_SHIM = String.raw`@ECHO off
GOTO start
:find_dp0
SET dp0=%~dp0
EXIT /b
:start
SETLOCAL
CALL :find_dp0

IF EXIST "%dp0%\node.exe" (
  SET "_prog=%dp0%\node.exe"
) ELSE (
  SET "_prog=node"
  SET PATHEXT=%PATHEXT:;.JS;=;%
)

endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\node_modules\@github\copilot\npm-loader.js" %*
`;

const OLD_NPM_SHIM = String.raw`@IF EXIST "%~dp0\node.exe" (
  "%~dp0\node.exe"  "%~dp0\..\lib\cli.js" %*
) ELSE (
  @SETLOCAL
  @SET PATHEXT=%PATHEXT:;.JS;=;%
  node  "%~dp0\..\lib\cli.js" %*
)
`;

// Default PATHEXT is upper case (.CMD); fixture names match it so these pass on case-sensitive file systems too.
describe('resolveCommand', () => {
  it('returns the command unchanged off Windows', async () => {
    expect(await resolveCommand('copilot', { PATH: '/usr/bin' }, 'linux')).toEqual({
      command: 'copilot',
      prefixArgs: [],
    });
    expect(await resolveCommand('copilot.cmd', { PATH: '/usr/bin' }, 'darwin')).toEqual({
      command: 'copilot.cmd',
      prefixArgs: [],
    });
  });

  it('on Windows finds an .exe on Path (any case) and spawns it directly', async () => {
    await withJail(async (dir) => {
      await writeFile(path.join(dir, 'codex.exe'), '');
      await writeFile(path.join(dir, 'codex.cmd'), NPM_SHIM);
      const r = await resolveCommand(
        'codex',
        { Path: dir, PathExt: '.com;.exe;.bat;.cmd' },
        'win32',
      );
      expect(r).toEqual({ command: path.join(dir, 'codex.exe'), prefixArgs: [] });
    });
  });

  it('on Windows runs an npm .cmd shim as node + its JS entry', async () => {
    await withJail(async (dir) => {
      const entryDir = path.join(dir, 'node_modules', '@github', 'copilot');
      await mkdir(entryDir, { recursive: true });
      await writeFile(path.join(entryDir, 'npm-loader.js'), '');
      await writeFile(path.join(dir, 'copilot.CMD'), NPM_SHIM);
      const expected = {
        command: process.execPath,
        prefixArgs: [path.join(entryDir, 'npm-loader.js')],
      };
      // Default PATHEXT when the env has none.
      expect(await resolveCommand('copilot', { Path: dir }, 'win32')).toEqual(expected);
      // An explicit path to the shim works too.
      expect(await resolveCommand(path.join(dir, 'copilot.CMD'), {}, 'win32')).toEqual(expected);
    });
  });

  it('on Windows understands older "%~dp0\\" shims with relative entries', async () => {
    await withJail(async (dir) => {
      await mkdir(path.join(dir, 'bin'));
      await mkdir(path.join(dir, 'lib'));
      await writeFile(path.join(dir, 'lib', 'cli.js'), '');
      await writeFile(path.join(dir, 'bin', 'old.CMD'), OLD_NPM_SHIM);
      const r = await resolveCommand('old', { PATH: path.join(dir, 'bin') }, 'win32');
      expect(r).toEqual({
        command: process.execPath,
        prefixArgs: [path.join(dir, 'lib', 'cli.js')],
      });
    });
  });

  it('on Windows refuses a .cmd that is not an npm shim, and runCliProcess reports it without spawning', async () => {
    await withJail(async (dir) => {
      await writeFile(path.join(dir, 'weird.CMD'), '@echo off\r\n"C:\\Tools\\weird.exe" %*\r\n');
      const env = { PATH: dir };
      await expect(resolveCommand('weird', env, 'win32')).rejects.toThrow(
        /weird is a \.cmd script that can't be started without a shell; set ai\.cliCommand/,
      );
      const s = fakeSpawn();
      const r = await runCliProcess(
        { ...base, command: 'weird', args: [], env, platform: 'win32' },
        s.fn,
      );
      expect(r.spawnError).toMatch(/can't be started without a shell/);
      expect(s.spy).not.toHaveBeenCalled();
    });
  });

  it('on Windows leaves an unknown command alone so spawn reports ENOENT', async () => {
    await withJail(async (dir) => {
      expect(await resolveCommand('nope', { PATH: dir }, 'win32')).toEqual({
        command: 'nope',
        prefixArgs: [],
      });
    });
  });

  /** A shim in `dir`/bin whose entry exists, so the only open question is which node runs it. */
  async function shimFixture(dir: string): Promise<{ bin: string; entry: string }> {
    const bin = path.join(dir, 'bin');
    const entryDir = path.join(bin, 'node_modules', '@github', 'copilot');
    await mkdir(entryDir, { recursive: true });
    const entry = path.join(entryDir, 'npm-loader.js');
    await writeFile(entry, '');
    await writeFile(path.join(bin, 'copilot.CMD'), NPM_SHIM);
    return { bin, entry };
  }
  const electron = { execPath: '/fake/Electron', versions: { electron: '33.0.0' } };
  const plainNode = { execPath: '/fake/node', versions: {} };

  it('on Windows runs a shim with the node.exe next to it first, as the shim does', async () => {
    await withJail(async (dir) => {
      const { bin, entry } = await shimFixture(dir);
      await writeFile(path.join(bin, 'node.exe'), '');
      const other = path.join(dir, 'other');
      await mkdir(other);
      await writeFile(path.join(other, 'node.exe'), '');
      const r = await resolveCommand('copilot', { Path: `${bin};${other}` }, 'win32', electron);
      expect(r).toEqual({ command: path.join(bin, 'node.exe'), prefixArgs: [entry] });
      expect(r.env).toBeUndefined();
    });
  });

  it('on Windows runs a shim with node.exe from PATH when there is none next to it', async () => {
    await withJail(async (dir) => {
      const { bin, entry } = await shimFixture(dir);
      const other = path.join(dir, 'other');
      await mkdir(other);
      // A node.cmd earlier on PATH is skipped: it would need a shell.
      await writeFile(path.join(bin, 'node.CMD'), NPM_SHIM);
      await writeFile(path.join(other, 'node.exe'), '');
      const r = await resolveCommand('copilot', { Path: `${bin};${other}` }, 'win32', electron);
      expect(r).toEqual({ command: path.join(other, 'node.exe'), prefixArgs: [entry] });
      expect(r.env).toBeUndefined();
    });
  });

  it('on Windows falls back to our own executable, with ELECTRON_RUN_AS_NODE=1 under Electron', async () => {
    await withJail(async (dir) => {
      const { bin, entry } = await shimFixture(dir);
      expect(await resolveCommand('copilot', { Path: bin }, 'win32', electron)).toEqual({
        command: '/fake/Electron',
        prefixArgs: [entry],
        env: { ELECTRON_RUN_AS_NODE: '1' },
      });
      const r = await resolveCommand('copilot', { Path: bin }, 'win32', plainNode);
      expect(r).toEqual({ command: '/fake/node', prefixArgs: [entry] });
      expect(r.env).toBeUndefined();
    });
  });

  it('on Windows runs a .js command with node from PATH, else our executable', async () => {
    await withJail(async (dir) => {
      const js = path.join(dir, 'cli.js');
      await writeFile(js, '');
      expect(await resolveCommand(js, { Path: '' }, 'win32', electron)).toEqual({
        command: '/fake/Electron',
        prefixArgs: [js],
        env: { ELECTRON_RUN_AS_NODE: '1' },
      });
      await writeFile(path.join(dir, 'node.exe'), '');
      expect(await resolveCommand(js, { Path: dir }, 'win32', electron)).toEqual({
        command: path.join(dir, 'node.exe'),
        prefixArgs: [js],
      });
    });
  });

  it("runCliProcess adds ELECTRON_RUN_AS_NODE to a copy of the env, never to the caller's", async () => {
    await withJail(async (dir) => {
      const { bin, entry } = await shimFixture(dir);
      const env = { Path: bin };
      const s = fakeSpawn((c) => setImmediate(() => c.emit('close', 0)));
      const r = await runCliProcess(
        { ...base, command: 'copilot', args: ['-p'], env, platform: 'win32', runtime: electron },
        s.fn,
      );
      expect(r.exitCode).toBe(0);
      const call = nth(s.calls, 0);
      expect(call.command).toBe('/fake/Electron');
      expect(call.args).toEqual([entry, '-p']);
      expect(call.options['env']).toEqual({ Path: bin, ELECTRON_RUN_AS_NODE: '1' });
      expect(env).toEqual({ Path: bin });
    });
  });

  it('runCliProcess spawns node with the shim entry in front of the args', async () => {
    await withJail(async (dir) => {
      const entryDir = path.join(dir, 'node_modules', '@github', 'copilot');
      await mkdir(entryDir, { recursive: true });
      await writeFile(path.join(entryDir, 'npm-loader.js'), '');
      await writeFile(path.join(dir, 'copilot.CMD'), NPM_SHIM);
      const s = fakeSpawn((c) => setImmediate(() => c.emit('close', 0)));
      const r = await runCliProcess(
        { ...base, command: 'copilot', args: ['-p', 'x'], env: { Path: dir }, platform: 'win32' },
        s.fn,
      );
      expect(r.exitCode).toBe(0);
      expect(nth(s.calls, 0).command).toBe(process.execPath);
      expect(nth(s.calls, 0).args).toEqual([path.join(entryDir, 'npm-loader.js'), '-p', 'x']);
      expect(nth(s.calls, 0).options['shell']).toBe(false);
    });
  });
});
