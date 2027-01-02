import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScanResultSchema, type Finding } from '@clear-a11y/core';
import { storyIdFromUrl, type SpawnFn } from '@clear-a11y/repo';
import { fixturesReposDir } from '@clear-a11y/test-utils';
import {
  RepoExpectedSchema,
  repoFindingMatchesIssue,
  scanRepo,
  type FullRepoScanResult,
} from '../src/index.js';

const repoDir = (name: string) => join(fixturesReposDir(), name);
const config = { output: { screenshots: false } };

/** True while any process of the group led by `pid` is alive. */
const groupAlive = (pid: number) => {
  try {
    process.kill(process.platform === 'win32' ? pid : -pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('scanRepo with a built Storybook (integration)', () => {
  let scanned: FullRepoScanResult;
  // Full engine set, every story: the same run the benchmark scores.
  beforeAll(async () => {
    scanned = await scanRepo({ path: repoDir('storybook-sample'), config });
  }, 240_000);

  it('scans every story (not docs) as its own page and merges static + runtime results', () => {
    const { result, runtime } = scanned;
    expect(() => ScanResultSchema.parse(result)).not.toThrow();
    expect(runtime).toMatchObject({
      mode: 'storybook',
      origin: 'repo:storybook-static/',
      stories: 8,
      pages: 8,
    });
    expect(result.targets).toEqual([
      `repo:${repoDir('storybook-sample')}`,
      'repo:storybook-static/',
    ]);
    const storyPages = result.pages.filter((p) => storyIdFromUrl(p.url));
    expect(storyPages.map((p) => storyIdFromUrl(p.url))).not.toContain('components-button--docs');
    expect(storyPages[0]?.url).toBe(
      'repo:storybook-static/iframe.html?id=components-button--primary&viewMode=story',
    );
    // Static lint still ran on the component files.
    expect(result.pages.some((p) => p.url === 'repo:src/components/Tabs.tsx')).toBe(true);
    expect(result.errors).toEqual([]);
    expect(scanned.notices).toEqual([]);
    // No story filter and every source file linted: nothing narrows the run.
    expect(runtime.storyFiltered).toBeUndefined();
    expect(runtime.lintTruncated).toBeUndefined();
    expect(scanned.lintTruncated).toBe(false);
  });

  it('finds every seeded barrier, nothing on correct stories, and no unexpected violation', async () => {
    const expected = RepoExpectedSchema.parse(
      JSON.parse(await readFile(join(repoDir('storybook-sample'), 'expected.json'), 'utf-8')),
    );
    const { findings } = scanned.result;
    for (const issue of expected.issues)
      expect(
        findings.some((f) => repoFindingMatchesIssue(f, issue)),
        `${issue.id} not found`,
      ).toBe(true);
    const onCorrect = findings.filter((f) =>
      expected.correctStories.includes(storyIdFromUrl(f.page.url) ?? ''),
    );
    expect(onCorrect.map((f) => `${f.ruleId} ${f.page.url}`)).toEqual([]);
    for (const f of findings.filter((x) => x.tier === 'violation'))
      expect(
        expected.issues.some((i) => repoFindingMatchesIssue(f, i)),
        `${f.ruleId} ${f.page.url}`,
      ).toBe(true);
    // Ids are stable: they don't contain the random port of the local static server.
    expect(findings.every((f) => !f.page.url.startsWith('http'))).toBe(true);
  });

  it('maps runtime findings to source: attribute, literal search, then the story file', () => {
    const on = (story: string, rule: string): Finding | undefined =>
      scanned.result.findings.find(
        (f) => storyIdFromUrl(f.page.url) === story && f.ruleId === rule,
      );
    // data-testid="icon-button" appears once in the source: literal search.
    expect(on('components-button--icon-only', 'static/button-name')?.source).toEqual({
      file: 'src/components/IconButton.tsx',
      line: 14,
    });
    // data-clear-a11y-src on an ancestor of the dialog, read from the live page.
    const modal = on('components-modal--no-focus-management', 'keyboard/overlay-focus-not-moved');
    expect(modal?.source).toEqual({ file: 'src/components/Modal.tsx', line: 11 });
    expect(modal?.evidence.data?.['sourceMatch']).toMatchObject({ strategy: 'attribute' });
    // No reliable clue: the story's own export in its CSF file.
    const card = on('components-card--low-contrast', 'static/color-contrast');
    expect(card?.source).toEqual({
      file: 'src/components/Card.stories.tsx',
      line: 12,
      component: 'Components/Card',
    });
    expect(card?.evidence.data?.['sourceMatch']).toMatchObject({ strategy: 'story-file' });
    // Its #aaaaaa text is the value of the library's --color-text-faint token (#188, #562).
    expect(card?.evidence.data?.['designTokens']).toMatchObject({
      color: '#aaaaaa',
      part: 'text',
      match: 'value',
      tokens: [{ name: '--color-text-faint', file: 'src/styles/tokens.css', line: 5 }],
      total: 1,
    });
    expect(card?.fix).toContain(
      'The text color #aaaaaa is the value of the design token `--color-text-faint` in src/styles/tokens.css:5; the suggested passing color is #',
    );
    expect(card?.tier).toBe('violation');
  });

  it('caps and filters stories, with a notice', async () => {
    const { runtime, notices, result } = await scanRepo({
      path: repoDir('storybook-sample'),
      config,
      only: ['static'],
      repo: { maxStories: 2, storyFilter: ['components-card--*', 'components-button--*'] },
    });
    expect(runtime.stories).toBe(2);
    expect(notices).toEqual([expect.stringMatching(/first 2 of 4 stories \(repo.maxStories\)/)]);
    expect(runtime.storiesCapped).toBe(true);
    // A story filter chose which stories ran: run analytics narrows the run to pages.
    expect(runtime.storyFiltered).toBe(true);
    expect(runtime.budgetExhausted).toBeUndefined();
    expect(result.pages.map((p) => storyIdFromUrl(p.url)).filter(Boolean)).toEqual([
      'components-button--primary',
      'components-button--icon-only',
    ]);
  }, 120_000);

  it('flags a runtime time budget that ran out before every story was scanned', async () => {
    const { runtime, notices } = await scanRepo({
      path: repoDir('storybook-sample'),
      config,
      only: ['static'],
      repo: { maxStories: 3, runtimeTimeoutMs: 1 },
    });
    expect(runtime.budgetExhausted).toBe(true);
    expect(runtime.stories).toBeLessThan(3);
    expect(notices.join('\n')).toMatch(/Runtime time budget used up/);
  }, 120_000);
});

describe('scanRepo lint truncation (integration)', () => {
  it('passes the lint layer truncation on to the runtime summary', async () => {
    const { runtime, lintTruncated } = await scanRepo({
      path: repoDir('storybook-sample'),
      config,
      repo: { runtime: false, maxFiles: 1 },
    });
    expect(lintTruncated).toBe(true);
    expect(runtime.lintTruncated).toBe(true);
  }, 120_000);
});

describe('scanRepo --boot (integration)', () => {
  it('never starts a dev server without the opt-in', async () => {
    let spawned = 0;
    const spawn = (() => {
      spawned++;
      throw new Error('must not spawn');
    }) as unknown as SpawnFn;
    const { runtime, result } = await scanRepo({
      path: repoDir('static-app-sample'),
      config,
      devServer: { spawn },
    });
    expect(spawned).toBe(0);
    expect(runtime.mode).toBe('none');
    expect(runtime.reason).toMatch(/--boot/);
    expect(result.targets).toEqual([`repo:${repoDir('static-app-sample')}`]);
  });

  it('boots the app, crawls it like a site, and kills the process tree afterwards', async () => {
    let pid = 0;
    const { runtime, result } = await scanRepo({
      path: repoDir('static-app-sample'),
      config,
      only: ['static'],
      repo: { boot: true },
      devServer: { onSpawn: (p) => (pid = p) },
    });
    expect(pid).toBeGreaterThan(0);
    expect(groupAlive(pid)).toBe(false);
    expect(runtime).toMatchObject({ mode: 'dev-server', pages: 3 });
    // Three pages under the default crawl.maxPages (20): the crawl was not cut short.
    expect(runtime.bootCrawlCapped).toBeUndefined();
    const origin = runtime.origin as string;
    expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    expect(result.targets).toEqual([`repo:${repoDir('static-app-sample')}`, origin]);
    const hit = (path: string, rule: string, selector: string) =>
      result.findings.some(
        (f) =>
          f.page.url === new URL(path, origin).href &&
          f.ruleId === rule &&
          f.target.selector === selector,
      );
    expect(hit('/', 'static/link-name', '#cart-link')).toBe(true);
    expect(hit('/form', 'static/label', '#contact-email')).toBe(true);
  }, 120_000);

  it('flags a boot crawl that reached crawl.maxPages', async () => {
    const { runtime } = await scanRepo({
      path: repoDir('static-app-sample'),
      config: { ...config, crawl: { maxPages: 2 } },
      only: ['static'],
      repo: { boot: true },
    });
    expect(runtime).toMatchObject({ mode: 'dev-server', pages: 2, bootCrawlCapped: true });
  }, 120_000);

  it('keeps the static results and kills the server when booting fails', async () => {
    const root = await mkdtemp(join(tmpdir(), 'clear-a11y-boot-'));
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ private: true, scripts: { dev: 'node -e "setInterval(() => {}, 1000)"' } }),
    );
    let pid = 0;
    try {
      const { runtime, result, notices } = await scanRepo({
        path: root,
        config,
        repo: { boot: true, bootTimeoutMs: 1_000 },
        devServer: { onSpawn: (p) => (pid = p) },
      });
      expect(groupAlive(pid)).toBe(false);
      expect(runtime.mode).toBe('dev-server');
      expect(notices.join('\n')).toMatch(/--boot: the dev server did not answer within 1s/);
      expect(result.errors.some((e) => e.engine === 'repo-runtime')).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 60_000);
});

describe('scanRepo PDF layer coverage (integration)', () => {
  it('marks the pdf family incomplete when the PDF layer is skipped', async () => {
    const repo = await mkdtemp(join(tmpdir(), 'clear-a11y-repo-pdf-skipped-'));
    try {
      await writeFile(join(repo, 'guide.pdf'), '%PDF-1.7');
      const { result } = await scanRepo({
        path: repo,
        config: { ...config, engines: { pdf: true } },
        pdfValidator: {
          available: async () => ({ ok: false, reason: 'veraPDF not found ("verapdf")' }),
          validate: async () => {
            throw new Error('must not validate');
          },
        },
      });
      expect(() => ScanResultSchema.parse(result)).not.toThrow();
      expect(result.incompleteFamilies).toEqual(['pdf']);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  it('leaves incompleteFamilies out when the repo has no PDF to check', async () => {
    const repo = await mkdtemp(join(tmpdir(), 'clear-a11y-repo-no-pdf-'));
    try {
      await writeFile(join(repo, 'README.md'), '# readme');
      const { result } = await scanRepo({
        path: repo,
        config: { ...config, engines: { pdf: true } },
        pdfValidator: {
          available: async () => ({ ok: false, reason: 'veraPDF not found ("verapdf")' }),
          validate: async () => [],
        },
      });
      expect(result).not.toHaveProperty('incompleteFamilies');
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });
});
