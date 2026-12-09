import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { withJail } from './jail.js';
import { runCliProcess } from './process.js';

const node = process.execPath;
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

  it.skipIf(process.platform === 'win32')('kills the whole process tree', async () => {
    await withJail(async (dir) => {
      const pidFile = path.join(dir, 'child.pid');
      const script = `
        const { spawn } = require('node:child_process');
        const fs = require('node:fs');
        const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
        fs.writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));
        setTimeout(() => {}, 30000);
      `;
      const r = await run(script, { timeoutMs: 700 });
      expect(r.timedOut).toBe(true);
      const pid = Number(await readFile(pidFile, 'utf8'));
      expect(pid).toBeGreaterThan(0);
      expect(await waitDead(pid)).toBe(true);
    });
  });

  it('reports an abort', async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 150);
    const r = await run('setTimeout(() => {}, 10000)', { signal: ac.signal });
    expect(r.aborted).toBe(true);
    expect(r.timedOut).toBe(false);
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
    const r = await run('console.log(process.argv[1])', { args: ['-e', 'console.log(process.argv[1])', `; touch ${marker}`] });
    expect(r.stdout).toContain('; touch');
    await expect(readFile(marker, 'utf8')).rejects.toThrow();
  });
});
