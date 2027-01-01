import { execFile } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { resolveConfig } from '@clear-a11y/core';
import { AlreadyProposedError, GitHubPullRequests, repoSlugFromRemote } from './github.js';
import { commitMessage, pullRequestBody, pullRequestTitle } from './pr.js';
import type { FixItem } from './run.js';
import { createScratchWorktree } from './workspace.js';

const run = promisify(execFile);
const TOKEN = 'ghp_secret_token_value';
const github = (over = {}) => ({ ...resolveConfig().fix.github, ...over });

type Call = { method: string; url: string; body?: unknown };
type Route = [
  method: string,
  path: RegExp,
  reply: (call: Call) => { status?: number; json?: unknown },
];

/** A fetch that answers from routes (first match) and records every call. */
function fakeFetch(routes: Route[]) {
  const calls: Call[] = [];
  const fetch = async (url: string, init: RequestInit) => {
    const call: Call = {
      method: init.method ?? 'GET',
      url,
      ...(typeof init.body === 'string' ? { body: JSON.parse(init.body) } : {}),
    };
    calls.push(call);
    const route = routes.find(([m, p]) => m === call.method && p.test(new URL(url).pathname));
    const reply = route ? route[2](call) : { status: 404, json: { message: 'Not Found' } };
    return new Response(JSON.stringify(reply.json ?? {}), {
      status: reply.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetch, calls };
}

const ORIGINAL = 'export const A = () => <img src="/a.png" />;\n';
const PATCHED = 'export const A = () => <img src="/a.png" alt="A" />;\n';

const happyRoutes = (content = ORIGINAL): Route[] => [
  ['GET', /^\/repos\/acme\/shop$/, () => ({ json: { default_branch: 'main' } })],
  [
    'GET',
    /\/git\/ref\/heads\/clear-a11y\/fix\//,
    () => ({ status: 404, json: { message: 'Not Found' } }),
  ],
  ['GET', /\/git\/ref\/heads\/main$/, () => ({ json: { object: { sha: 'base-sha' } } })],
  [
    'GET',
    /\/contents\/web\/src\/A\.tsx$/,
    () => ({
      json: { type: 'file', encoding: 'base64', content: Buffer.from(content).toString('base64') },
    }),
  ],
  ['GET', /\/git\/commits\/base-sha$/, () => ({ json: { tree: { sha: 'base-tree' } } })],
  ['POST', /\/git\/blobs$/, () => ({ status: 201, json: { sha: 'blob-sha' } })],
  ['POST', /\/git\/trees$/, () => ({ status: 201, json: { sha: 'tree-sha' } })],
  ['POST', /\/git\/commits$/, () => ({ status: 201, json: { sha: 'commit-sha' } })],
  ['POST', /\/git\/refs$/, () => ({ status: 201, json: {} })],
  [
    'POST',
    /\/pulls$/,
    () => ({ status: 201, json: { html_url: 'https://github.com/acme/shop/pull/7', number: 7 } }),
  ],
  ['POST', /\/issues\/7\/labels$/, () => ({ json: [] })],
];

const input = {
  path: 'web/src/A.tsx',
  original: ORIGINAL,
  patched: PATCHED,
  branchName: 'a-1-0123abcd',
  title: 'fix(a11y): jsx-a11y/alt-text in src/A.tsx:1',
  body: 'body',
  commitMessage: 'fix(a11y): alt text',
};

describe('GitHubPullRequests', () => {
  it('opens a draft pull request on a new clear-a11y/fix branch and labels it', async () => {
    const { fetch, calls } = fakeFetch(happyRoutes());
    const prs = new GitHubPullRequests('acme/shop', github(), {
      env: { GITHUB_TOKEN: TOKEN },
      fetch,
    });
    const pr = await prs.open(input);
    expect(pr).toEqual({
      url: 'https://github.com/acme/shop/pull/7',
      number: 7,
      branch: 'clear-a11y/fix/a-1-0123abcd',
      base: 'main',
    });
    const by = (m: string, p: RegExp) => calls.find((c) => c.method === m && p.test(c.url));
    expect(by('POST', /\/git\/blobs$/)?.body).toEqual({ content: PATCHED, encoding: 'utf-8' });
    expect(by('POST', /\/git\/trees$/)?.body).toEqual({
      base_tree: 'base-tree',
      tree: [{ path: 'web/src/A.tsx', mode: '100644', type: 'blob', sha: 'blob-sha' }],
    });
    expect(by('POST', /\/git\/commits$/)?.body).toMatchObject({ parents: ['base-sha'] });
    expect(by('POST', /\/git\/refs$/)?.body).toEqual({
      ref: 'refs/heads/clear-a11y/fix/a-1-0123abcd',
      sha: 'commit-sha',
    });
    expect(by('POST', /\/pulls$/)?.body).toMatchObject({
      head: 'clear-a11y/fix/a-1-0123abcd',
      base: 'main',
      draft: true,
    });
    expect(by('POST', /\/labels$/)?.body).toEqual({ labels: ['ai-suggested', 'accessibility'] });
  });

  it('never merges, never moves a branch and never writes to the base or default branch', async () => {
    const { fetch, calls } = fakeFetch(happyRoutes());
    await new GitHubPullRequests('acme/shop', github(), {
      env: { GITHUB_TOKEN: TOKEN },
      fetch,
    }).open(input);
    expect(calls.some((c) => /merge/i.test(c.url))).toBe(false);
    expect(
      calls.some((c) => c.method === 'PATCH' || c.method === 'PUT' || c.method === 'DELETE'),
    ).toBe(false);
    const writes = calls.filter((c) => c.method === 'POST' && /\/git\/refs/.test(c.url));
    expect(writes.map((c) => (c.body as { ref: string }).ref)).toEqual([
      'refs/heads/clear-a11y/fix/a-1-0123abcd',
    ]);
  });

  it('skips a fix it already proposed, and refuses unsafe or base branch names', async () => {
    const exists: Route = [
      'GET',
      /\/git\/ref\/heads\/clear-a11y\/fix\//,
      () => ({ json: { object: { sha: 'x' } } }),
    ];
    const { fetch } = fakeFetch([exists, ...happyRoutes()]);
    const prs = new GitHubPullRequests('acme/shop', github(), {
      env: { GITHUB_TOKEN: TOKEN },
      fetch,
    });
    await expect(prs.open(input)).rejects.toBeInstanceOf(AlreadyProposedError);
    await expect(prs.open({ ...input, branchName: '../main' })).rejects.toThrow(
      /not a safe branch name/,
    );
    const base = new GitHubPullRequests(
      'acme/shop',
      github({ base: 'clear-a11y/fix/a-1-0123abcd' }),
      {
        env: { GITHUB_TOKEN: TOKEN },
        fetch: fakeFetch(happyRoutes()).fetch,
      },
    );
    await expect(base.open(input)).rejects.toThrow(/base or default branch/);
  });

  it('refuses when the base branch does not have the scanned version of the file', async () => {
    const { fetch, calls } = fakeFetch(happyRoutes('something else\n'));
    const prs = new GitHubPullRequests('acme/shop', github(), {
      env: { GITHUB_TOKEN: TOKEN },
      fetch,
    });
    await expect(prs.open(input)).rejects.toThrow(/not the version that was scanned/);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('reads the token only from the environment and keeps it out of errors', async () => {
    expect(() => new GitHubPullRequests('acme/shop', github(), { env: {} })).toThrow(
      /Set the GITHUB_TOKEN environment variable/,
    );
    const { fetch } = fakeFetch([
      [
        'GET',
        /^\/repos\/acme\/shop$/,
        () => ({ status: 401, json: { message: `Bad credentials ${TOKEN}` } }),
      ],
    ]);
    const prs = new GitHubPullRequests('acme/shop', github(), {
      env: { GITHUB_TOKEN: TOKEN },
      fetch,
    });
    const error = await prs.open(input).catch((e: Error) => e);
    expect(String(error)).not.toContain(TOKEN);
  });

  it('reads owner/repo from https, ssh and scp-like remotes', () => {
    expect(repoSlugFromRemote('https://github.com/acme/shop.git\n')).toBe('acme/shop');
    expect(repoSlugFromRemote('git@github.com:acme/shop.git')).toBe('acme/shop');
    expect(repoSlugFromRemote('ssh://git@github.example.com/acme/shop')).toBe('acme/shop');
    expect(repoSlugFromRemote('not a remote')).toBeUndefined();
  });
});

describe('pull request text', () => {
  const item: FixItem = {
    key: 'src/A.tsx:1',
    file: 'src/A.tsx',
    line: 1,
    tier: 'violation',
    findingIds: ['f1'],
    ruleIds: ['repo/jsx-a11y/alt-text'],
    outcome: 'kept',
    reason: 'Verified.',
    explanation: 'Adds alt text. @everyone see <img src=x onerror=alert(1)> #12',
    confidence: 0.9,
    model: 'claude-x',
    verification: {
      ok: true,
      reason: 'Verified.',
      statuses: [{ findingId: 'f1', ruleId: 'repo/jsx-a11y/alt-text', status: 'resolved' }],
      newFindings: [],
    },
  };

  it('says it is AI-suggested, shows the retest result and escapes model text', () => {
    expect(pullRequestTitle(item)).toBe('fix(a11y): jsx-a11y/alt-text in src/A.tsx:1');
    const body = pullRequestBody(item, { provider: 'anthropic', report: 'report.json' });
    expect(body).toMatch(/AI-suggested fix/);
    expect(body).toMatch(/never merges and never pushes to the default branch/);
    expect(body).toContain('`repo/jsx-a11y/alt-text`: **resolved**');
    expect(body).not.toContain('<img src=x');
    expect(body).not.toContain('@everyone');
    expect(commitMessage(item)).toMatch(/verified by clear-a11y retest/);
  });

  it('asks the author to confirm model-drafted alt text before merging (#191)', () => {
    const body = pullRequestBody(item, { provider: 'anthropic', report: 'report.json' });
    const lines = body.split('\n');
    const start = lines.indexOf('## Before merging');
    expect(start).toBeGreaterThan(-1);
    const checklist = lines.slice(start + 1, lines.indexOf('', start + 1));
    // An unticked box: the author has to tick it, the tool never does.
    expect(checklist).toContain(
      '- [ ] Any text it adds (alt text, labels) is accurate for this product.',
    );
    expect(checklist.every((line) => line.startsWith('- [ ] '))).toBe(true);
  });
});

describe('createScratchWorktree', () => {
  let repo: string;
  beforeAll(async () => {
    repo = await mkdtemp(join(tmpdir(), 'clear-a11y-ws-'));
    await mkdir(join(repo, 'src'));
    await mkdir(join(repo, 'node_modules', 'react'), { recursive: true });
    await writeFile(join(repo, 'src', 'A.tsx'), ORIGINAL);
    await writeFile(join(repo, 'src', 'new.tsx'), 'untracked');
    await writeFile(join(repo, 'ignored.log'), 'x');
    await writeFile(join(repo, '.gitignore'), '*.log\nnode_modules\n');
    await symlink('/etc/hosts', join(repo, 'src', 'hosts.tsx'));
  });
  afterAll(() => rm(repo, { recursive: true, force: true }));

  it('copies tracked and untracked files of a git repo, skips ignored files and symlinks, links node_modules', async () => {
    await run('git', ['init', '-q'], { cwd: repo });
    await run('git', ['add', 'src/A.tsx', '.gitignore'], { cwd: repo });
    const ws = await createScratchWorktree(repo);
    try {
      expect(ws.listedBy).toBe('git');
      expect(await readFile(join(ws.dir, 'src', 'A.tsx'), 'utf-8')).toBe(ORIGINAL);
      expect(await readFile(join(ws.dir, 'src', 'new.tsx'), 'utf-8')).toBe('untracked');
      await expect(lstat(join(ws.dir, 'ignored.log'))).rejects.toThrow();
      await expect(lstat(join(ws.dir, 'src', 'hosts.tsx'))).rejects.toThrow();
      expect((await lstat(join(ws.dir, 'node_modules'))).isSymbolicLink()).toBe(true);
      await expect(lstat(join(ws.dir, '.git'))).rejects.toThrow();
    } finally {
      await ws.cleanup();
    }
    await expect(lstat(ws.dir)).rejects.toThrow();
  });

  it('walks a folder that is not a git repo, skipping build output', async () => {
    const plain = await mkdtemp(join(tmpdir(), 'clear-a11y-ws-plain-'));
    try {
      await mkdir(join(plain, 'dist'));
      await writeFile(join(plain, 'dist', 'bundle.js'), 'x');
      await writeFile(join(plain, 'index.html'), '<html lang="en"></html>');
      const ws = await createScratchWorktree(plain);
      try {
        expect(ws.listedBy).toBe('walk');
        expect(ws.files).toBe(1);
      } finally {
        await ws.cleanup();
      }
    } finally {
      await rm(plain, { recursive: true, force: true });
    }
  });
});
