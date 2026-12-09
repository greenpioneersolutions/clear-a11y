import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BASE_ENV, jailEnv, unexpectedFiles, withJail } from './jail.js';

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

  it('keeps allowlisted vars and points temp dirs at the jail', () => {
    const env = jailEnv(parent, ['GITHUB_TOKEN'], '/jail');
    expect(env['GITHUB_TOKEN']).toBe('gh');
    expect(env['TMPDIR']).toBe('/jail');
    expect(env['TEMP']).toBe('/jail');
    expect(env['TMP']).toBe('/jail');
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
});
