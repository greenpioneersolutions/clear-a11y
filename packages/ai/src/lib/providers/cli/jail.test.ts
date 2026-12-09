import { chmod, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BASE_ENV, JAIL_TMP, jailEnv, makeJailTmp, unexpectedFiles, withJail } from './jail.js';

describe('withJail', () => {
  it('gives an existing empty dir and removes it afterwards', async () => {
    let seen = '';
    await withJail(async (dir) => {
      seen = dir;
      expect(path.basename(dir)).toMatch(/^clear-a11y-cli-/);
      expect((await stat(dir)).isDirectory()).toBe(true);
      expect(await unexpectedFiles(dir, [])).toEqual([]);
    });
    await expect(stat(seen)).rejects.toThrow();
  });

  it('removes the dir when fn throws', async () => {
    let seen = '';
    await expect(
      withJail(async (dir) => {
        seen = dir;
        await writeFile(path.join(dir, 'x.txt'), 'x');
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    await expect(stat(seen)).rejects.toThrow();
  });

  // Simulates a failed removal: a read-only subfolder makes rm fail with EACCES (not for root, and not on Windows).
  const cannotLock = process.platform === 'win32' || process.getuid?.() === 0;
  async function withLockedJail<T>(
    body: (lock: (dir: string) => Promise<void>, parent: string) => Promise<T>,
  ): Promise<T> {
    const parent = await mkdtemp(path.join(os.tmpdir(), 'clear-a11y-jailtest-'));
    const locked: string[] = [];
    try {
      return await body(async (dir) => {
        const sub = path.join(dir, 'locked');
        await mkdir(sub);
        await writeFile(path.join(sub, 'f.txt'), 'x');
        await chmod(sub, 0o500);
        locked.push(sub);
      }, parent);
    } finally {
      for (const sub of locked) await chmod(sub, 0o700).catch(() => undefined);
      await rm(parent, { recursive: true, force: true });
    }
  }

  it.skipIf(cannotLock)(
    "keeps fn's error when the removal fails, and reports the cleanup error",
    async () => {
      await withLockedJail(async (lock, parent) => {
        const cleanupErrors: unknown[] = [];
        await expect(
          withJail(
            async (dir) => {
              await lock(dir);
              throw new Error('fn failed');
            },
            () => parent,
            (err) => cleanupErrors.push(err),
          ),
        ).rejects.toThrow('fn failed');
        expect(cleanupErrors).toHaveLength(1);
      });
    },
  );

  it.skipIf(cannotLock)(
    "keeps fn's result when the removal fails, even if the reporter throws",
    async () => {
      await withLockedJail(async (lock, parent) => {
        const result = await withJail(
          async (dir) => {
            await lock(dir);
            return 42;
          },
          () => parent,
          () => {
            throw new Error('reporter broke');
          },
        );
        expect(result).toBe(42);
      });
    },
  );
});

describe('jailEnv', () => {
  const parent = {
    PATH: '/usr/bin',
    AWS_SECRET_ACCESS_KEY: 'secret',
    NPM_TOKEN: 'npm',
    GITHUB_TOKEN: 'gh',
    COPILOT_TOKEN: 'allowed',
    TMPDIR: '/elsewhere',
  };

  it('drops secrets that are not allowlisted and keeps PATH', () => {
    const env = jailEnv(parent, [], '/jail');
    expect(env['PATH']).toBe('/usr/bin');
    expect(env).not.toHaveProperty('AWS_SECRET_ACCESS_KEY');
    expect(env).not.toHaveProperty('NPM_TOKEN');
    expect(env).not.toHaveProperty('GITHUB_TOKEN');
    expect(env).not.toHaveProperty('COPILOT_TOKEN');
  });

  it("keeps allowlisted vars and points temp dirs at the jail's own tmp folder", () => {
    const env = jailEnv(parent, ['GITHUB_TOKEN'], '/jail', 'linux');
    expect(JAIL_TMP).toBe('tmp');
    expect(env['GITHUB_TOKEN']).toBe('gh');
    expect(env['TMPDIR']).toBe('/jail/tmp');
    expect(env['TEMP']).toBe('/jail/tmp');
    expect(env['TMP']).toBe('/jail/tmp');
  });

  it('on Windows matches names ignoring case and writes the listed spelling once', () => {
    const env = jailEnv(
      {
        Path: 'C:\\Windows\\system32',
        SystemRoot: 'C:\\Windows',
        github_token: 'gh',
        Temp: 'C:\\Users\\me\\Temp',
        aws_secret_access_key: 'secret',
      },
      ['GITHUB_TOKEN', 'TEMP'],
      'C:\\jail',
      'win32',
    );
    expect(env['PATH']).toBe('C:\\Windows\\system32');
    expect(env).not.toHaveProperty('Path');
    expect(env['GITHUB_TOKEN']).toBe('gh');
    expect(env).not.toHaveProperty('github_token');
    expect(Object.keys(env).filter((k) => k.toUpperCase() === 'SYSTEMROOT')).toEqual([
      'SystemRoot',
    ]);
    expect(env['TEMP']).toBe('C:\\jail\\tmp');
    expect(env['TMP']).toBe('C:\\jail\\tmp');
    expect(env).not.toHaveProperty('Temp');
    expect(Object.keys(env).some((k) => k.toUpperCase() === 'AWS_SECRET_ACCESS_KEY')).toBe(false);
  });

  it('off Windows matches names exactly', () => {
    const env = jailEnv(
      { Path: '/usr/bin', github_token: 'gh' },
      ['GITHUB_TOKEN'],
      '/jail',
      'linux',
    );
    expect(env).not.toHaveProperty('PATH');
    expect(env).not.toHaveProperty('Path');
    expect(env).not.toHaveProperty('GITHUB_TOKEN');
    expect(env).not.toHaveProperty('github_token');
    expect(env['TMPDIR']).toBe('/jail/tmp');
  });

  it('makeJailTmp creates the empty tmp folder the temp vars point at', async () => {
    await withJail(async (dir) => {
      const tmp = await makeJailTmp(dir);
      expect(tmp).toBe(path.join(dir, 'tmp'));
      expect(await readdir(tmp)).toEqual([]);
      expect(jailEnv({}, [], dir)['TMPDIR']).toBe(tmp);
    });
  });

  it('exposes the base list', () => {
    expect(BASE_ENV).toContain('PATH');
    expect(BASE_ENV).not.toContain('GITHUB_TOKEN');
  });
});

describe('unexpectedFiles', () => {
  it('ignores expected names and reports new nested files', async () => {
    await withJail(async (dir) => {
      await writeFile(path.join(dir, 'schema.json'), '{}');
      await mkdir(path.join(dir, 'sub'));
      await writeFile(path.join(dir, 'sub', 'evil.sh'), 'x');
      expect(await unexpectedFiles(dir, ['schema.json'])).toEqual(['sub/evil.sh']);
    });
  });

  it('reports empty folders with a trailing slash, but not folders holding expected files', async () => {
    await withJail(async (dir) => {
      await mkdir(path.join(dir, 'home'));
      await writeFile(path.join(dir, 'home', '.keep'), '');
      await mkdir(path.join(dir, 'pwned'));
      await mkdir(path.join(dir, 'a', 'b'), { recursive: true });
      expect(await unexpectedFiles(dir, ['home/.keep'])).toEqual(['a/b/', 'pwned/']);
    });
  });

  const canLockFolders = process.platform !== 'win32' && process.getuid?.() !== 0;

  it.skipIf(!canLockFolders)('reports a folder it cannot list instead of throwing', async () => {
    await withJail(async (dir) => {
      const locked = path.join(dir, 'locked');
      await mkdir(locked);
      await writeFile(path.join(dir, 'ok.txt'), 'x');
      await chmod(locked, 0o000);
      try {
        expect(await unexpectedFiles(dir, [])).toEqual(['<unreadable: locked>', 'ok.txt']);
      } finally {
        await chmod(locked, 0o700);
      }
    });
  });

  it('reports a missing jail as unreadable', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'clear-a11y-jail-test-'));
    await rm(dir, { recursive: true, force: true });
    expect(await unexpectedFiles(dir, [])).toEqual(['<unreadable: .>']);
  });
});
