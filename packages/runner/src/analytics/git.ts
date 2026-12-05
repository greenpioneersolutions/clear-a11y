import { execFile } from 'node:child_process';
import { isValidRepoName } from '@clear-a11y/core';

export interface GitInfo {
  /** `owner/name` from the `origin` remote, without host, user or credentials. */
  name?: string;
  commit?: string;
}

/**
 * The repo name from a remote URL: the last two path segments, `.git` stripped. Hosts, ports,
 * user names and tokens (`https://user:token@host/...`) are never kept.
 * `git@github.com:acme/web.git` -> `acme/web`.
 */
export function repoNameFromRemote(remote: string): string | undefined {
  let path = remote.trim();
  if (!path) return undefined;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname;
    } catch {
      return undefined;
    }
  } else {
    // scp-like syntax: [user@]host:path
    const m = /^(?:[^@/\s]+@)?[^:/\s]+:(.+)$/.exec(path);
    if (m) path = m[1] as string;
  }
  const parts = path
    .replace(/\.git\/?$/, '')
    .split('/')
    .filter((p) => p && p !== '.' && p !== '..');
  const name = parts.slice(-2).join('/');
  return name && isValidRepoName(name) ? name : undefined;
}

export type GitRunner = (args: readonly string[], cwd: string) => Promise<string | undefined>;

/** Runs a read-only git command with a short timeout. Never prompts; failures give undefined. */
export const runGit: GitRunner = (args, cwd) =>
  new Promise((resolve) => {
    execFile(
      'git',
      // Never start an fsmonitor helper configured by the (possibly untrusted) scanned repo.
      ['-c', 'core.fsmonitor=false', ...args],
      {
        cwd,
        timeout: 2000,
        windowsHide: true,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
      },
      (err, stdout) => resolve(err ? undefined : String(stdout).trim() || undefined),
    );
  });

/** Repo name and commit of the git checkout at `dir`, when there is one. Never throws. */
export async function detectGitInfo(dir: string, git: GitRunner = runGit): Promise<GitInfo> {
  const [commit, remote] = await Promise.all([
    git(['rev-parse', 'HEAD'], dir),
    git(['config', '--get', 'remote.origin.url'], dir),
  ]);
  const name = remote ? repoNameFromRemote(remote) : undefined;
  return {
    ...(name ? { name } : {}),
    ...(commit && /^[0-9a-f]{7,64}$/.test(commit) ? { commit } : {}),
  };
}
