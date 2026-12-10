import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  appendJsonLine,
  FileLockTimeoutError,
  readJsonLines,
  rewriteJsonLines,
  withFileLock,
} from './index-file.js';

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'clear-a11y-index-'));
  file = join(dir, '.clear-a11y', 'index.jsonl');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A clock that moves forward a fixed step every time it is read, and a sleep that doesn't wait. */
function fakeTiming(start = Date.now(), step = 100) {
  let t = start;
  return {
    now: () => (t += step),
    sleep: async () => undefined,
  };
}

describe('appendJsonLine and readJsonLines', () => {
  it('round-trips values, one per line, creating the parent directory', async () => {
    await appendJsonLine(file, { a: 1, text: 'line one\nline two' });
    await appendJsonLine(file, [1, 2, 3]);
    await appendJsonLine(file, 'plain');

    const raw = await readFile(file, 'utf8');
    expect(raw.split('\n')).toHaveLength(4); // three lines plus the trailing newline
    expect(raw.endsWith('\n')).toBe(true);

    expect(await readJsonLines(file)).toEqual({
      values: [{ a: 1, text: 'line one\nline two' }, [1, 2, 3], 'plain'],
      skipped: 0,
    });
  });

  it('reads a missing file as empty', async () => {
    expect(await readJsonLines(join(dir, 'nope.jsonl'))).toEqual({ values: [], skipped: 0 });
  });

  it('ignores blank lines and CRLF endings', async () => {
    const path = join(dir, 'blank.jsonl');
    await writeFile(path, '{"a":1}\r\n\n   \n{"a":2}\n\n');
    expect(await readJsonLines(path)).toEqual({
      values: [{ a: 1 }, { a: 2 }],
      skipped: 0,
    });
  });

  it('skips and counts a torn last line', async () => {
    const path = join(dir, 'torn.jsonl');
    await writeFile(path, '{"a":1}\n{"a":2}\n{"a":3,"b":"unfini');
    expect(await readJsonLines(path)).toEqual({ values: [{ a: 1 }, { a: 2 }], skipped: 1 });
  });

  it('starts a new line after a torn last line so the next entry survives', async () => {
    const path = join(dir, 'torn.jsonl');
    await writeFile(path, '{"a":1}\n{"a":2,"b":"unfini');
    await appendJsonLine(path, { a: 3 });
    expect(await readJsonLines(path)).toEqual({ values: [{ a: 1 }, { a: 3 }], skipped: 1 });
  });

  it('rejects values that JSON cannot represent', async () => {
    await expect(appendJsonLine(file, undefined)).rejects.toThrow(TypeError);
    await expect(readJsonLines(file)).resolves.toEqual({ values: [], skipped: 0 });
  });

  it('releases the lock after appending', async () => {
    await appendJsonLine(file, { a: 1 });
    expect(await readdir(join(dir, '.clear-a11y'))).toEqual(['index.jsonl']);
  });
});

describe('withFileLock', () => {
  it('returns the callback result, holds the lock while it runs and releases it after', async () => {
    const lock = `${file}.lock`;
    const result = await withFileLock(file, async () => {
      const held = JSON.parse(await readFile(lock, 'utf8')) as Record<string, unknown>;
      expect(typeof held['token']).toBe('string');
      expect(held['pid']).toBe(process.pid);
      expect(typeof held['time']).toBe('number');
      return 42;
    });
    expect(result).toBe(42);
    expect(await readdir(join(dir, '.clear-a11y'))).toEqual([]);
  });

  it('releases the lock when the callback throws', async () => {
    await expect(
      withFileLock(file, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await readdir(join(dir, '.clear-a11y'))).toEqual([]);
  });

  it('takes over a stale lock', async () => {
    await appendJsonLine(file, { a: 1 }); // creates the directory
    const lock = `${file}.lock`;
    await writeFile(lock, JSON.stringify({ token: 'dead', pid: 999999, time: 0 }));
    const old = new Date(Date.now() - 60_000);
    await utimes(lock, old, old);

    const ran = await withFileLock(file, async () => 'ran', { timeoutMs: 1_000 });
    expect(ran).toBe('ran');
    expect(await readdir(join(dir, '.clear-a11y'))).toEqual(['index.jsonl']);
  });

  it('treats a lock as stale using the injected clock', async () => {
    await appendJsonLine(file, { a: 1 });
    const lock = `${file}.lock`;
    await writeFile(lock, JSON.stringify({ token: 'dead', pid: 999999, time: Date.now() }));

    const ran = await withFileLock(file, async () => 'ran', {
      staleMs: 1_000,
      now: () => Date.now() + 5_000,
      sleep: async () => undefined,
    });
    expect(ran).toBe('ran');
  });

  it('times out with FileLockTimeoutError when someone else holds a fresh lock', async () => {
    await appendJsonLine(file, { a: 1 });
    const lock = `${file}.lock`;
    const theirs = JSON.stringify({ token: 'theirs', pid: 999999, time: Date.now() });
    await writeFile(lock, theirs);

    const timing = fakeTiming();
    let ran = false;
    const error = await withFileLock(
      file,
      async () => {
        ran = true;
      },
      { timeoutMs: 2_000, ...timing },
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(FileLockTimeoutError);
    expect((error as FileLockTimeoutError).lockPath).toBe(lock);
    expect((error as FileLockTimeoutError).code).toBe('ELOCKTIMEOUT');
    expect(ran).toBe(false);
    expect(await readFile(lock, 'utf8')).toBe(theirs); // their lock is untouched
  });

  it('appendJsonLine surfaces the timeout and writes nothing', async () => {
    await appendJsonLine(file, { a: 1 });
    await writeFile(`${file}.lock`, 'held');
    await expect(
      appendJsonLine(file, { a: 2 }, { timeoutMs: 500, ...fakeTiming() }),
    ).rejects.toBeInstanceOf(FileLockTimeoutError);
    expect((await readJsonLines(file)).values).toEqual([{ a: 1 }]);
  });

  it('does not remove the lock on release if its token changed', async () => {
    const lock = `${file}.lock`;
    const replacement = JSON.stringify({ token: 'someone-else', pid: 1, time: Date.now() });
    await withFileLock(file, async () => {
      // Simulates another process that judged our lock stale and took it over.
      await writeFile(lock, replacement);
    });
    expect(await readFile(lock, 'utf8')).toBe(replacement);
  });

  it('waits for a lock released by another holder in the same process', async () => {
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const first = withFileLock(file, async () => {
      order.push('first:start');
      await gate;
      order.push('first:end');
    });
    // Let the first holder take the lock before the second asks for it.
    await new Promise((r) => setTimeout(r, 5));
    const second = withFileLock(file, async () => {
      order.push('second');
    });
    await new Promise((r) => setTimeout(r, 5));
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['first:start', 'first:end', 'second']);
  });
});

describe('concurrent appends', () => {
  it('loses and tears no lines with many appends in one process', async () => {
    const n = 100;
    await Promise.all(
      Array.from({ length: n }, (_, i) =>
        appendJsonLine(file, { i, pad: 'x'.repeat(i * 37) }, { retryMs: 1 }),
      ),
    );
    const { values, skipped } = await readJsonLines(file);
    expect(skipped).toBe(0);
    expect(values).toHaveLength(n);
    const seen = (values as { i: number }[]).map((v) => v.i).sort((a, b) => a - b);
    expect(seen).toEqual(Array.from({ length: n }, (_, i) => i));
  });

  it('loses and tears no lines with two Node processes appending at once', async () => {
    const n = 150;
    const modulePath = fileURLToPath(new URL('./index-file.ts', import.meta.url));
    const results = await Promise.all([
      runAppender(modulePath, file, n, 'a'),
      runAppender(modulePath, file, n, 'b'),
    ]);
    for (const r of results) expect(r, r.stderr).toMatchObject({ code: 0 });

    const { values, skipped } = await readJsonLines(file);
    expect(skipped).toBe(0);
    expect(values).toHaveLength(2 * n);
    for (const writer of ['a', 'b']) {
      const mine = (values as { w: string; i: number }[]).filter((v) => v.w === writer);
      expect(mine.map((v) => v.i).sort((x, y) => x - y)).toEqual(
        Array.from({ length: n }, (_, i) => i),
      );
    }
    expect(await readdir(join(dir, '.clear-a11y'))).toEqual(['index.jsonl']);
  }, 30_000);
});

describe('rewriteJsonLines', () => {
  it('keeps matching values, drops the rest and unparseable lines, and leaves no temp file', async () => {
    const path = join(dir, 'index.jsonl');
    await writeFile(path, '{"i":1}\n{"i":2}\nnot json\n\n{"i":3}\n{"i":4}\n');
    const counts = await rewriteJsonLines(path, (v) => (v as { i: number }).i % 2 === 0);
    expect(counts).toEqual({ kept: 2, removed: 2, skipped: 1 });
    expect(await readFile(path, 'utf8')).toBe('{"i":2}\n{"i":4}\n');
    expect(await readdir(dir)).toEqual(['index.jsonl']);
  });

  it('writes an empty file when nothing is kept', async () => {
    const path = join(dir, 'index.jsonl');
    await writeFile(path, '{"i":1}\n');
    expect(await rewriteJsonLines(path, () => false)).toEqual({ kept: 0, removed: 1, skipped: 0 });
    expect(await readFile(path, 'utf8')).toBe('');
    expect(await readdir(dir)).toEqual(['index.jsonl']);
  });

  it('does nothing for a missing file', async () => {
    expect(await rewriteJsonLines(file, () => true)).toEqual({ kept: 0, removed: 0, skipped: 0 });
    expect(await readdir(dir)).toEqual(['.clear-a11y']);
    expect(await readdir(join(dir, '.clear-a11y'))).toEqual([]);
  });

  it('leaves the original untouched and cleans up when keep throws', async () => {
    const path = join(dir, 'index.jsonl');
    const original = '{"i":1}\n{"i":2}\n';
    await writeFile(path, original);
    await expect(
      rewriteJsonLines(path, () => {
        throw new Error('bad predicate');
      }),
    ).rejects.toThrow('bad predicate');
    expect(await readFile(path, 'utf8')).toBe(original);
    expect(await readdir(dir)).toEqual(['index.jsonl']);
  });

  it('appends after a rewrite still work', async () => {
    await appendJsonLine(file, { i: 1 });
    await appendJsonLine(file, { i: 2 });
    await rewriteJsonLines(file, (v) => (v as { i: number }).i === 2);
    await appendJsonLine(file, { i: 3 });
    expect(await readJsonLines(file)).toEqual({ values: [{ i: 2 }, { i: 3 }], skipped: 0 });
  });
});

interface ChildResult {
  code: number | null;
  stderr: string;
}

/** Runs a separate Node process that imports the module and appends `n` lines tagged `tag`. */
function runAppender(
  modulePath: string,
  file: string,
  n: number,
  tag: string,
): Promise<ChildResult> {
  const script = `
    import { pathToFileURL } from 'node:url';
    const [modulePath, file, n, tag] = process.argv.slice(1);
    const { appendJsonLine } = await import(pathToFileURL(modulePath).href);
    for (let i = 0; i < Number(n); i++) {
      await appendJsonLine(file, { w: tag, i, pad: 'y'.repeat((i % 7) * 500) }, { retryMs: 1 });
    }
  `;
  // Node 22.18+ strips TypeScript types by default; older 22.x needs the flag.
  const flags = process.features.typescript ? [] : ['--experimental-strip-types'];
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        ...flags,
        '--no-warnings',
        '--input-type=module',
        '-e',
        script,
        modulePath,
        file,
        String(n),
        tag,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stderr }));
  });
}
