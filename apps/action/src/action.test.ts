import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createFinding,
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  type Finding,
  type ScanResult,
} from '@clear-a11y/core';
import { rangeFromEvent } from './event.js';
import {
  parseBaseUrl,
  parseBoolean,
  parseFailOn,
  parseList,
  readInputs,
  type GetInput,
} from './inputs.js';
import {
  actionNarrowing,
  browserInstallHint,
  foldersFor,
  repoRelativeDir,
  sendRunAnalytics,
} from './main.js';
import {
  COMMENT_MARKER,
  failingCount,
  failureMessage,
  tierCounts,
  upsertPrComment,
} from './outputs.js';

const fixtureEvent = (name: string) =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, '../../../fixtures/action', `${name}.json`), 'utf-8'),
  ) as unknown;

const inputsFrom =
  (values: Record<string, string>): GetInput =>
  (name) =>
    values[name] ?? '';

describe('inputs', () => {
  it('uses defaults when nothing is set', async () => {
    const inputs = await readInputs(inputsFrom({}), { cwd: '/work' });
    expect(inputs).toMatchObject({
      routes: {},
      defaultTargets: [],
      repoPath: '/work',
      config: {},
      changedOnly: true,
      failOn: 'violation',
      formats: ['sarif', 'html'],
      outDir: '/work/clear-a11y-report',
      maxPages: 25,
      comment: false,
      artifactName: 'clear-a11y-report',
    });
    expect(inputs.baseUrl).toBeUndefined();
    expect(inputs.githubToken).toBeUndefined();
  });

  it('parses every input', async () => {
    const files: Record<string, string> = {
      '/work/a11y/routes.json': '{"src/pages/checkout/**": ["/checkout"]}',
      '/work/clear-a11y.config.json': '{"viewports": [{"name":"m","width":375,"height":812}]}',
    };
    const inputs = await readInputs(
      inputsFrom({
        'base-url': 'http://localhost:3000',
        routes: 'a11y/routes.json',
        'default-targets': '/\n/about, /contact',
        'repo-path': 'web',
        config: 'clear-a11y.config.json',
        'storybook-static': 'web/storybook-static',
        'changed-only': 'false',
        'fail-on': 'likely',
        formats: 'json, sarif',
        'out-dir': '/tmp/out',
        'max-pages': '5',
        'base-sha': 'a'.repeat(40),
        'head-sha': 'b'.repeat(40),
        comment: 'true',
        'github-token': 'ghs_x',
        'artifact-name': 'a11y',
      }),
      { cwd: '/work', readText: async (p) => files[p] ?? Promise.reject(new Error('ENOENT')) },
    );
    expect(inputs).toMatchObject({
      baseUrl: 'http://localhost:3000/',
      routes: { 'src/pages/checkout/**': ['/checkout'] },
      defaultTargets: ['/', '/about', '/contact'],
      repoPath: '/work/web',
      configPath: '/work/clear-a11y.config.json',
      config: { viewports: [{ name: 'm', width: 375, height: 812 }] },
      storybookStatic: '/work/web/storybook-static',
      changedOnly: false,
      failOn: 'likely',
      formats: ['json', 'sarif'],
      outDir: '/tmp/out',
      maxPages: 5,
      baseSha: 'a'.repeat(40),
      headSha: 'b'.repeat(40),
      comment: true,
      githubToken: 'ghs_x',
      artifactName: 'a11y',
    });
  });

  it('accepts inline JSON routes', async () => {
    const inputs = await readInputs(inputsFrom({ routes: '{"src/**": "/"}' }), { cwd: '/w' });
    expect(inputs.routes).toEqual({ 'src/**': ['/'] });
  });

  it.each([
    [{ 'base-url': 'javascript:alert(1)' }, /base-url/],
    [{ 'base-url': 'not a url' }, /base-url/],
    [{ 'fail-on': 'error' }, /fail-on/],
    [{ formats: 'pdf' }, /Unknown report format/],
    [{ 'max-pages': '0' }, /max-pages/],
    [{ 'changed-only': 'maybe' }, /changed-only/],
    [{ 'base-sha': '--output=x' }, /base-sha/],
    [{ 'default-targets': 'https://evil.example/' }, /default-targets/],
    [{ routes: '{"src/**": ["https://evil.example/"]}' }, /Invalid route map/],
    [{ routes: '{not json' }, /not valid JSON/],
    [{ routes: 'missing.json' }, /Could not read the routes file/],
    [{ config: 'missing.json' }, /Could not read the config file/],
  ])('rejects %o', async (values, message) => {
    await expect(
      readInputs(inputsFrom(values), {
        cwd: '/w',
        readText: () => Promise.reject(new Error('ENOENT')),
      }),
    ).rejects.toThrow(message);
  });

  it('has small parsers with clear errors', () => {
    expect(parseList(' a,\n b ,,c ')).toEqual(['a', 'b', 'c']);
    expect(parseBoolean('x', 'YES', false)).toBe(true);
    expect(parseBoolean('x', '', true)).toBe(true);
    expect(parseFailOn('')).toBe('violation');
    expect(parseFailOn('never')).toBe('never');
    expect(parseBaseUrl('')).toBeUndefined();
  });

  it('declares exactly the inputs it reads in action.yml', async () => {
    const yml = readFileSync(join(import.meta.dirname, '..', 'action.yml'), 'utf-8');
    const block = yml.slice(yml.indexOf('\ninputs:'), yml.indexOf('\noutputs:'));
    const declared = [...block.matchAll(/^ {2}([a-z-]+):$/gm)].map((m) => m[1]).sort();
    const read = new Set<string>();
    await readInputs(
      (name) => {
        read.add(name);
        return '';
      },
      { cwd: '/w' },
    );
    expect(declared).toEqual([...read].sort());
    expect(yml).toMatch(/using: node24\n\s+main: dist\/index\.js/);
  });
});

describe('event', () => {
  it('reads base and head from a pull_request event', () => {
    expect(rangeFromEvent('pull_request', fixtureEvent('pull_request'))).toEqual({
      base: '1111111111111111111111111111111111111111',
      head: '2222222222222222222222222222222222222222',
      mode: 'merge-base',
      pullRequest: 42,
    });
  });

  it('reads before and after from a push event', () => {
    expect(rangeFromEvent('push', fixtureEvent('push'))).toEqual({
      base: '3333333333333333333333333333333333333333',
      head: '4444444444444444444444444444444444444444',
      mode: 'direct',
    });
  });

  it('explains missing SHAs and unsupported events', () => {
    expect(rangeFromEvent('pull_request', { pull_request: { base: {} } })).toEqual({
      error: expect.stringMatching(/no base and head/),
    });
    expect(rangeFromEvent('push', { before: '0'.repeat(40), after: 'a'.repeat(40) })).toEqual({
      error: expect.stringMatching(/new branch/),
    });
    expect(rangeFromEvent('pull_request', { pull_request: { base: { sha: '--x' } } })).toEqual({
      error: expect.any(String),
    });
    expect(rangeFromEvent('workflow_dispatch', {})).toEqual({
      error: expect.stringMatching(/base-sha and head-sha/),
    });
    expect(
      rangeFromEvent('merge_group', {
        merge_group: { base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40) },
      }),
    ).toMatchObject({ mode: 'merge-base' });
  });
});

describe('outputs', () => {
  const f = (tier: Finding['tier'], n: number): Finding =>
    createFinding({
      ruleId: `r/${tier}-${n}`,
      wcag: ['1.1.1'],
      tier,
      confidence: 0.9,
      engine: 'engine-static',
      page: { url: 'http://x/' },
      target: { selector: `#e${n}` },
      message: 'm',
      ...(tier === 'needs-review' ? { question: 'q?' } : {}),
      evidence: {},
    });
  const result = (findings: Finding[]): ScanResult => ({
    schemaVersion: 1,
    tool: { name: 'clear-a11y', version: '0' },
    startedAt: '',
    finishedAt: '',
    targets: [],
    pages: [],
    findings,
    errors: [],
    summary: summarize(findings),
  });

  it('counts tiers and applies fail-on', () => {
    const r = result([f('violation', 1), f('likely', 2), f('likely', 3), f('needs-review', 4)]);
    expect(tierCounts(r)).toEqual({ violation: 1, likely: 2, 'needs-review': 1 });
    expect(failingCount(r, 'violation')).toBe(1);
    expect(failingCount(r, 'likely')).toBe(3);
    expect(failingCount(r, 'needs-review')).toBe(4);
    expect(failingCount(r, 'never')).toBe(0);
    expect(failureMessage(r, 'violation')).toBe(
      'Clear A11Y found 1 violation. See the job summary and the report.',
    );
    expect(failureMessage(r, 'likely')).toBe(
      'Clear A11Y found 3 findings at or above "likely". See the job summary and the report.',
    );
    expect(failureMessage(result([f('likely', 1)]), 'violation')).toBeUndefined();
  });

  it('creates, then updates, one PR comment (fake fetch, no network)', async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    let comments: unknown[] = [{ id: 7, body: `${COMMENT_MARKER}\nold`, user: { type: 'User' } }];
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body as string | undefined });
      return new Response(init?.method ? '{}' : JSON.stringify(comments), { status: 200 });
    }) as typeof fetch;
    const opts = { token: 't', repository: 'o/r', pullRequest: 5, body: 'hello', fetch: fake };
    expect(await upsertPrComment(opts)).toBe('created');
    expect(calls[1]).toMatchObject({
      url: 'https://api.github.com/repos/o/r/issues/5/comments',
      method: 'POST',
    });
    expect(JSON.parse(calls[1]?.body ?? '{}').body).toBe(`${COMMENT_MARKER}\nhello`);
    comments = [{ id: 9, body: `${COMMENT_MARKER}\nold`, user: { type: 'Bot' } }];
    expect(await upsertPrComment(opts)).toBe('updated');
    expect(calls[3]).toMatchObject({
      url: 'https://api.github.com/repos/o/r/issues/comments/9',
      method: 'PATCH',
    });
    await expect(upsertPrComment({ ...opts, repository: 'o/r/../x' })).rejects.toThrow();
    const denied = (async () => new Response('', { status: 403 })) as typeof fetch;
    await expect(upsertPrComment({ ...opts, fetch: denied })).rejects.toThrow(/HTTP 403/);
  });
});

describe('main helpers', () => {
  it('lints the shallowest folders that hold the changed files', () => {
    expect(foldersFor(['src/a/x.tsx', 'src/a/b/y.tsx', 'src/c.tsx', 'lib/z.js'])).toEqual([
      'lib',
      'src',
    ]);
    expect(foldersFor(['a.tsx', 'src/b.tsx'])).toEqual(['.']);
  });

  it('gives the built Storybook as a repo-relative folder, or nothing outside the repo', () => {
    expect(repoRelativeDir('/work/web', '/work/web/storybook-static/')).toBe('storybook-static');
    expect(repoRelativeDir('/work/web', '/work/web/packages/ui/storybook-static')).toBe(
      'packages/ui/storybook-static',
    );
    expect(repoRelativeDir('/work/web', '/work/storybook-static')).toBeUndefined();
    expect(repoRelativeDir('/work/web', '/work/web')).toBeUndefined();
  });

  it('tells users how to install Chromium', () => {
    expect(browserInstallHint()).toMatch(/npx playwright(@[\d.]+)? install --with-deps chromium/);
  });
});

describe('actionNarrowing', () => {
  const all = {
    changedOnly: false,
    pages: { matched: 3, scanned: 3 },
    stories: { matched: 2, scanned: 2 },
  };

  it('is not narrowed when everything configured was scanned', () => {
    expect(actionNarrowing(all)).toBeUndefined();
    expect(actionNarrowing({ ...all, crawl: { pages: 4, maxPages: 25 } })).toBeUndefined();
  });

  it('is page-narrowed for changed-only runs and when max-pages cut anything short', () => {
    expect(actionNarrowing({ ...all, changedOnly: true })).toBe('pages');
    expect(actionNarrowing({ ...all, pages: { matched: 30, scanned: 25 } })).toBe('pages');
    expect(actionNarrowing({ ...all, stories: { matched: 5, scanned: 1 } })).toBe('pages');
    expect(actionNarrowing({ ...all, crawl: { pages: 25, maxPages: 25 } })).toBe('pages');
  });

  it('is not narrowed by a repo scan whose runtime layer scanned every story', () => {
    expect(actionNarrowing({ ...all, repoRuntime: { pages: 2 } })).toBeUndefined();
    expect(
      actionNarrowing({
        ...all,
        repoRuntime: {
          pages: 2,
          storiesCapped: false,
          budgetExhausted: false,
          bootCrawlCapped: false,
        },
      }),
    ).toBeUndefined();
  });

  it('is page-narrowed for a lint-only repo scan (no storybook-static, or no story matched)', () => {
    // changed-only: false without storybook-static only lints the repo.
    expect(actionNarrowing({ ...all, repoRuntime: { pages: 0 } })).toBe('pages');
  });

  it('is page-narrowed when the repo runtime layer stopped early', () => {
    expect(actionNarrowing({ ...all, repoRuntime: { pages: 2, budgetExhausted: true } })).toBe(
      'pages',
    );
    expect(actionNarrowing({ ...all, repoRuntime: { pages: 2, storiesCapped: true } })).toBe(
      'pages',
    );
    expect(actionNarrowing({ ...all, repoRuntime: { pages: 2, runtimeFailed: true } })).toBe(
      'pages',
    );
    expect(actionNarrowing({ ...all, repoRuntime: { pages: 2, bootCrawlCapped: true } })).toBe(
      'pages',
    );
  });

  it('is page-narrowed when repo.storyFilter chose the stories or the lint layer was cut', () => {
    expect(actionNarrowing({ ...all, repoRuntime: { pages: 2, storyFiltered: true } })).toBe(
      'pages',
    );
    expect(actionNarrowing({ ...all, repoRuntime: { pages: 2, lintTruncated: true } })).toBe(
      'pages',
    );
    expect(
      actionNarrowing({
        ...all,
        repoRuntime: { pages: 2, storyFiltered: false, lintTruncated: false },
      }),
    ).toBeUndefined();
  });
});

describe('sendRunAnalytics', () => {
  const finding = createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 1,
    engine: 'engine-static',
    page: { url: 'http://127.0.0.1/a.html' },
    target: { selector: '#hero' },
    message: 'Image has no text alternative.',
  });
  const result: ScanResult = {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: '0.1.0' },
    startedAt: '2026-12-04T10:00:00.000Z',
    finishedAt: '2026-12-04T10:00:01.000Z',
    targets: ['http://127.0.0.1/a.html'],
    pages: [{ url: 'http://127.0.0.1/a.html', viewport: 'desktop', states: ['default'] }],
    findings: [finding],
    errors: [],
    summary: summarize([finding]),
  };
  const sha = 'c'.repeat(40);
  const noGit = {
    GITHUB_REPOSITORY: 'acme/web',
    GITHUB_SHA: sha,
    GITHUB_WORKSPACE: '/nonexistent-clear-a11y-workspace',
  };

  function spyFetch(status = 201) {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const fetch = async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response(null, { status });
    };
    return { calls, fetch };
  }

  it('sends one action event with the repo from GITHUB_REPOSITORY', async () => {
    const { calls, fetch } = spyFetch();
    await sendRunAnalytics({
      result,
      config: { analytics: { endpoint: 'https://a.test/runs' } },
      target: 'url',
      env: noGit,
      cwd: noGit.GITHUB_WORKSPACE,
      fetch,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://a.test/runs');
    expect(calls[0]?.body).toMatchObject({
      source: 'action',
      repo: { name: 'acme/web' },
      coverage: { scope: 'partial' },
    });
  });

  it('sends separate url and repo events for a mixed run, with disjoint findings', async () => {
    const lint = createFinding({
      ruleId: 'repo/jsx-a11y/alt-text',
      wcag: ['1.1.1'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-repo',
      page: { url: 'repo:src/App.tsx', state: 'source', viewport: 'none' },
      target: { selector: 'img' },
      message: 'img needs alt text.',
    });
    const mixed: ScanResult = {
      ...result,
      pages: [...result.pages, { url: 'repo:src/App.tsx', viewport: 'none', states: ['source'] }],
      findings: [finding, lint],
      summary: summarize([finding, lint]),
    };
    const { calls, fetch } = spyFetch();
    await sendRunAnalytics({
      result: mixed,
      config: { analytics: { endpoint: 'https://a.test/runs' } },
      target: 'both',
      env: noGit,
      cwd: noGit.GITHUB_WORKSPACE,
      fetch,
    });
    expect(calls).toHaveLength(2);
    const byTarget = Object.fromEntries(
      calls.map((c) => [(c.body['target'] as { type: string }).type, c.body]),
    );
    expect(Object.keys(byTarget).sort()).toEqual(['repo', 'url']);
    const ids = (body: Record<string, unknown> | undefined) =>
      JSON.stringify(body?.['findings'] ?? body);
    expect(byTarget['url']).toMatchObject({ counts: { total: 1 } });
    expect(byTarget['repo']).toMatchObject({ counts: { total: 1 } });
    expect(ids(byTarget['url'])).toContain(finding.id);
    expect(ids(byTarget['url'])).not.toContain(lint.id);
    expect(ids(byTarget['repo'])).toContain(lint.id);
    expect(ids(byTarget['repo'])).not.toContain(finding.id);
  });

  it('narrows each side of a mixed run on its own', async () => {
    const lint = createFinding({
      ruleId: 'repo/jsx-a11y/alt-text',
      wcag: ['1.1.1'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-repo',
      page: { url: 'repo:src/App.tsx', state: 'source', viewport: 'none' },
      target: { selector: 'img' },
      message: 'img needs alt text.',
    });
    const mixed: ScanResult = {
      ...result,
      pages: [...result.pages, { url: 'repo:src/App.tsx', viewport: 'none', states: ['source'] }],
      findings: [finding, lint],
      summary: summarize([finding, lint]),
    };
    const { calls, fetch } = spyFetch();
    // A lint-only repo side narrows the combined run, but every URL was scanned.
    await sendRunAnalytics({
      result: mixed,
      config: { analytics: { endpoint: 'https://a.test/runs', scope: 'full' } },
      target: 'both',
      narrowed: 'pages',
      narrowedRepo: 'pages',
      env: noGit,
      cwd: noGit.GITHUB_WORKSPACE,
      fetch,
    });
    const scopeOf = (type: string) =>
      (
        calls.find((c) => (c.body['target'] as { type: string }).type === type)?.body[
          'coverage'
        ] as { scope: string } | undefined
      )?.scope;
    expect(calls).toHaveLength(2);
    expect(scopeOf('url')).toBe('full');
    expect(scopeOf('repo')).toBe('partial');
  });

  it('sends one event for a url-only or repo-only run, even with target both', async () => {
    const { calls, fetch } = spyFetch();
    await sendRunAnalytics({
      result,
      config: { analytics: { endpoint: 'https://a.test/runs' } },
      target: 'both',
      env: noGit,
      cwd: noGit.GITHUB_WORKSPACE,
      fetch,
    });
    expect(calls).toHaveLength(1);
  });

  it('lets analytics.scope and analytics.repo win', async () => {
    const { calls, fetch } = spyFetch();
    await sendRunAnalytics({
      result,
      config: { analytics: { endpoint: 'https://a.test/runs', scope: 'full', repo: 'o/other' } },
      target: 'repo',
      env: noGit,
      cwd: noGit.GITHUB_WORKSPACE,
      fetch,
    });
    expect(calls[0]?.body).toMatchObject({
      repo: { name: 'o/other' },
      coverage: { scope: 'full' },
    });
  });

  it('keeps a narrowed run partial even with analytics.scope full', async () => {
    const { calls, fetch } = spyFetch();
    await sendRunAnalytics({
      result,
      config: { analytics: { endpoint: 'https://a.test/runs', scope: 'full' } },
      target: 'repo',
      narrowed: 'pages',
      env: noGit,
      cwd: noGit.GITHUB_WORKSPACE,
      fetch,
    });
    expect(calls[0]?.body).toMatchObject({ coverage: { scope: 'partial' } });
  });

  it('keeps a run partial when a per-engine option switches a default check off', async () => {
    const { calls, fetch } = spyFetch();
    await sendRunAnalytics({
      result,
      config: {
        analytics: { endpoint: 'https://a.test/runs', scope: 'full' },
        visual: { contrast: false },
      },
      target: 'repo',
      env: noGit,
      cwd: noGit.GITHUB_WORKSPACE,
      fetch,
    });
    expect(calls[0]?.body).toMatchObject({ coverage: { scope: 'partial' } });
  });

  it('reports the opt-in families the config had on', async () => {
    const { calls, fetch } = spyFetch();
    const send = (config: Parameters<typeof sendRunAnalytics>[0]['config']) =>
      sendRunAnalytics({
        result,
        config,
        target: 'url',
        env: noGit,
        cwd: noGit.GITHUB_WORKSPACE,
        fetch,
      });
    const endpoint = { analytics: { endpoint: 'https://a.test/runs' } };
    await send(endpoint);
    await send({ ...endpoint, ai: { provider: 'ollama' } });
    await send({ ...endpoint, ai: { provider: 'ollama' }, engines: { pdf: true } });
    expect(calls.map((c) => (c.body['coverage'] as { optIn?: string[] }).optIn)).toEqual([
      [],
      ['ai'],
      ['ai', 'pdf'],
    ]);
  });

  it('narrows every event to engines when the config switches off a default engine', async () => {
    const lint = createFinding({
      ruleId: 'repo/jsx-a11y/alt-text',
      wcag: ['1.1.1'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-repo',
      page: { url: 'repo:src/App.tsx', state: 'source', viewport: 'none' },
      target: { selector: 'img' },
      message: 'img needs alt text.',
    });
    const mixed: ScanResult = {
      ...result,
      pages: [...result.pages, { url: 'repo:src/App.tsx', viewport: 'none', states: ['source'] }],
      findings: [finding, lint],
      summary: summarize([finding, lint]),
    };
    const { calls, fetch } = spyFetch();
    await sendRunAnalytics({
      result: mixed,
      config: {
        analytics: {
          endpoint: 'https://a.test/runs',
          scope: 'full',
          pageHashes: true,
          pageHashSaltEnv: 'SALT',
        },
        engines: { visual: false },
      },
      target: 'both',
      narrowedUrl: 'pages',
      env: { ...noGit, SALT: 'org-salt' },
      cwd: noGit.GITHUB_WORKSPACE,
      fetch,
    });
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      // Engine-narrowed: partial whatever analytics.scope says, and no page hashes.
      expect(call.body['coverage']).toEqual({ scope: 'partial', optIn: [] });
    }
  });

  it('sends nothing without analytics.endpoint', async () => {
    const { calls, fetch } = spyFetch();
    await sendRunAnalytics({
      result,
      config: {},
      target: 'url',
      env: noGit,
      cwd: noGit.GITHUB_WORKSPACE,
      fetch,
    });
    expect(calls).toHaveLength(0);
  });

  it('turns a send failure into a warning and does not throw', async () => {
    const out: string[] = [];
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      out.push(String(chunk));
      return true;
    });
    try {
      const { fetch } = spyFetch(500);
      await expect(
        sendRunAnalytics({
          result,
          config: { analytics: { endpoint: 'https://a.test/runs' } },
          target: 'url',
          env: noGit,
          cwd: noGit.GITHUB_WORKSPACE,
          fetch,
        }),
      ).resolves.toBeUndefined();
    } finally {
      write.mockRestore();
    }
    expect(out.join('')).toMatch(/::warning::.*analytics event not sent/);
  });
});
