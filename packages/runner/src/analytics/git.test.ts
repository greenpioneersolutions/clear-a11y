import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectGitInfo, repoNameFromRemote } from './git.js';

describe('repoNameFromRemote', () => {
  it.each([
    ['git@github.com:acme/checkout-web.git', 'acme/checkout-web'],
    ['https://github.com/acme/checkout-web.git', 'acme/checkout-web'],
    ['https://jane:ghp_SECRET@github.com/acme/checkout-web', 'acme/checkout-web'],
    ['ssh://git@git.internal:2222/team/sub/web.git', 'sub/web'],
    ['/srv/git/web.git', 'git/web'],
    ['web', 'web'],
  ])('%s -> %s', (remote, name) => {
    expect(repoNameFromRemote(remote)).toBe(name);
  });

  it('never keeps hosts, users or tokens', () => {
    for (const remote of [
      'https://jane:ghp_SECRET@github.com/acme/web.git',
      'jane@host:acme/web',
    ]) {
      expect(repoNameFromRemote(remote)).not.toMatch(/jane|SECRET|github|host/);
    }
    expect(repoNameFromRemote('')).toBeUndefined();
    expect(repoNameFromRemote('https://github.com/')).toBeUndefined();
  });
});

describe('detectGitInfo', () => {
  it('reads the commit and origin name of a real repo', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-git-'));
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: dir,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 't',
          GIT_AUTHOR_EMAIL: 't@t.test',
          GIT_COMMITTER_NAME: 't',
          GIT_COMMITTER_EMAIL: 't@t.test',
        },
      })
        .toString()
        .trim();
    git('init', '-q');
    git('remote', 'add', 'origin', 'https://user:token@git.example.test/acme/web.git');
    git('commit', '-q', '--allow-empty', '--no-gpg-sign', '-m', 'init');
    const head = git('rev-parse', 'HEAD');
    expect(await detectGitInfo(dir)).toEqual({ name: 'acme/web', commit: head });
  });

  it('returns nothing outside a repo', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-nogit-'));
    expect(await detectGitInfo(dir, async () => undefined)).toEqual({});
  });
});
