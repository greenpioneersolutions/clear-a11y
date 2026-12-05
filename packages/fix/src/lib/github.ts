import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { FixConfig } from '@clear-a11y/core';
import { HttpClient, readSecret, TrackerError, type FetchLike } from '@clear-a11y/tickets';

const run = promisify(execFile);

/** Every branch Clear A11Y creates starts with this. */
export const FIX_BRANCH_PREFIX = 'clear-a11y/fix/';
const REPO_SLUG = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** `owner/repo` from a git remote URL (https, ssh or scp-like), or undefined. */
export function repoSlugFromRemote(remote: string): string | undefined {
  const m = /[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(remote.trim());
  const slug = m ? `${m[1]}/${m[2]}` : undefined;
  return slug && REPO_SLUG.test(slug) ? slug : undefined;
}

/** `owner/repo` of the `origin` remote of the repo, when it has one. */
export async function originRepo(repoRoot: string): Promise<string | undefined> {
  try {
    const { stdout } = await run('git', ['-C', repoRoot, 'remote', 'get-url', 'origin']);
    return repoSlugFromRemote(stdout);
  } catch {
    return undefined;
  }
}

/** Repo-relative path of the repo root inside its git work tree ("" at the top). */
export async function gitPrefix(repoRoot: string): Promise<string> {
  try {
    const { stdout } = await run('git', ['-C', repoRoot, 'rev-parse', '--show-prefix']);
    return stdout.trim();
  } catch {
    return '';
  }
}

export interface PullRequestInput {
  /** Path inside the GitHub repository (the scanned folder's prefix plus the file). */
  path: string;
  /** The file as scanned: the base branch must have exactly this content. */
  original: string;
  patched: string;
  /** Branch name after `clear-a11y/fix/`. */
  branchName: string;
  title: string;
  body: string;
  commitMessage: string;
}

export interface PullRequestResult {
  url: string;
  number: number;
  branch: string;
  base: string;
}

/** Returned instead of a result when the fix was already proposed (the branch exists). */
export class AlreadyProposedError extends Error {
  constructor(readonly branch: string) {
    super(`Already proposed: branch ${branch} exists (an earlier run opened it).`);
    this.name = 'AlreadyProposedError';
  }
}

interface GitRef {
  object: { sha: string };
}

/**
 * Opens draft pull requests through the GitHub REST API (Git Data API: blob, tree, commit, then a
 * new branch). It only ever creates `clear-a11y/fix/…` branches and draft pull requests: it never
 * updates an existing branch, never writes to the base or default branch and has no merge call.
 */
export class GitHubPullRequests {
  private readonly http: HttpClient;
  private readonly apiUrl: string;
  private defaultBranch?: string;

  constructor(
    private readonly repo: string,
    private readonly config: FixConfig['github'],
    deps: { env: NodeJS.ProcessEnv; fetch?: FetchLike; sleep?: (ms: number) => Promise<void> },
  ) {
    if (!REPO_SLUG.test(repo))
      throw new Error(`"${repo}" is not a GitHub repository like owner/repo.`);
    const token = readSecret(
      deps.env,
      config.tokenEnv,
      'a GitHub token that can open pull requests',
    );
    let end = config.apiUrl.length;
    while (end > 0 && config.apiUrl[end - 1] === '/') end--;
    this.apiUrl = config.apiUrl.slice(0, end);
    this.http = new HttpClient({
      tracker: 'GitHub',
      fetch: deps.fetch ?? ((url, init) => fetch(url, init)),
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'clear-a11y',
      },
      secrets: [token],
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
    });
  }

  private url(path: string): string {
    return `${this.apiUrl}/repos/${this.repo}${path}`;
  }

  private async getDefaultBranch(): Promise<string> {
    if (!this.defaultBranch) {
      const repo = await this.http.request<{ default_branch: string }>('GET', this.url(''));
      this.defaultBranch = repo.default_branch;
    }
    return this.defaultBranch;
  }

  /** Whether a branch exists. */
  private async branchExists(branch: string): Promise<boolean> {
    try {
      await this.http.request('GET', this.url(`/git/ref/heads/${encodePath(branch)}`));
      return true;
    } catch (e) {
      if (e instanceof TrackerError && e.status === 404) return false;
      throw e;
    }
  }

  async open(input: PullRequestInput): Promise<PullRequestResult> {
    const defaultBranch = await this.getDefaultBranch();
    const base = this.config.base ?? defaultBranch;
    const branch = `${FIX_BRANCH_PREFIX}${input.branchName}`;
    if (!/^[a-z0-9][a-z0-9._/-]*$/.test(input.branchName) || input.branchName.includes('..'))
      throw new Error(`"${input.branchName}" is not a safe branch name.`);
    // Defense in depth: the branch is always new and never the base or default branch.
    if (branch === base || branch === defaultBranch)
      throw new Error('Refusing to write to the base or default branch.');
    if (await this.branchExists(branch)) throw new AlreadyProposedError(branch);

    const baseRef = await this.http.request<GitRef>(
      'GET',
      this.url(`/git/ref/heads/${encodePath(base)}`),
    );
    const baseSha = baseRef.object.sha;
    const current = await this.http.request<{ content?: string; encoding?: string; type?: string }>(
      'GET',
      `${this.url(`/contents/${encodePath(input.path)}`)}?ref=${encodeURIComponent(base)}`,
    );
    const onBase =
      current.type === 'file' && current.encoding === 'base64' && current.content !== undefined
        ? Buffer.from(current.content, 'base64').toString('utf-8')
        : undefined;
    if (onBase !== input.original)
      throw new Error(
        `${input.path} on ${base} is not the version that was scanned. Push your branch and pass it with --base, or rescan ${base}.`,
      );
    const commit = await this.http.request<{ tree: { sha: string } }>(
      'GET',
      this.url(`/git/commits/${baseSha}`),
    );
    const blob = await this.http.request<{ sha: string }>('POST', this.url('/git/blobs'), {
      json: { content: input.patched, encoding: 'utf-8' },
    });
    const tree = await this.http.request<{ sha: string }>('POST', this.url('/git/trees'), {
      json: {
        base_tree: commit.tree.sha,
        tree: [{ path: input.path, mode: '100644', type: 'blob', sha: blob.sha }],
      },
    });
    const created = await this.http.request<{ sha: string }>('POST', this.url('/git/commits'), {
      json: { message: input.commitMessage, tree: tree.sha, parents: [baseSha] },
    });
    // Creates the branch; there is no call that moves an existing branch.
    await this.http.request('POST', this.url('/git/refs'), {
      json: { ref: `refs/heads/${branch}`, sha: created.sha },
    });
    const pr = await this.http.request<{ html_url: string; number: number }>(
      'POST',
      this.url('/pulls'),
      {
        json: {
          title: input.title,
          head: branch,
          base,
          body: input.body,
          draft: true,
          maintainer_can_modify: true,
        },
      },
    );
    if (this.config.labels.length)
      await this.http.request('POST', this.url(`/issues/${pr.number}/labels`), {
        json: { labels: this.config.labels },
      });
    return { url: pr.html_url, number: pr.number, branch, base };
  }
}

/** Encodes each path segment, keeping the slashes. */
const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');
