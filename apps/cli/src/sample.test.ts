import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SampleSiteOptions, SiteSample } from '@clear-a11y/runner';
import { Command } from 'commander';
import { addSampleCommand, type SampleDeps } from './sample.js';

const NOW = new Date('2026-12-19T12:00:00.000Z');

const RESULT = (site: string, seed: string): SiteSample => ({
  site,
  seed,
  perTemplate: 1,
  randomShare: 0.1,
  pages: 4,
  templates: [
    { id: 't1', patterns: ['/'], members: [{ url: site, similarity: 1 }] },
    {
      id: 't2',
      patterns: ['/products/:n'],
      members: [
        { url: `${site}products/1`, similarity: 1 },
        { url: `${site}products/2`, similarity: 1 },
        { url: `${site}products/3`, similarity: 0.9 },
      ],
    },
  ],
  sample: [
    { url: site, template: 't1', reasons: ['common'], kind: 'home' },
    { url: `${site}products/1`, template: 't2', reasons: ['template'] },
    { url: `${site}products/3`, template: 't2', reasons: ['random'] },
  ],
  coveredBy: { [`${site}products/2`]: `${site}products/1` },
  discovery: { method: 'crawl', capped: false },
  unreadable: [],
});

async function runSample(argv: string[], deps: SampleDeps = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-sample-'));
  const out: string[] = [];
  const err: string[] = [];
  let code = 0;
  const calls: { site: string; options: SampleSiteOptions }[] = [];
  const io = {
    out: (t: string) => out.push(t),
    err: (t: string) => err.push(t),
    setExitCode: (c: number) => {
      code = c;
    },
    cwd: dir,
  };
  const program = new Command()
    .exitOverride()
    .configureOutput({ writeOut: io.out, writeErr: io.err });
  addSampleCommand(program, io, {
    now: () => NOW,
    seed: () => 'cafe1234',
    sample: async (site, _config, options) => {
      calls.push({ site, options });
      return RESULT(site, options.seed);
    },
    ...deps,
  });
  return {
    dir,
    run: async () => {
      await program.parseAsync(['sample', ...argv], { from: 'user' });
      return { out: out.join(''), err: err.join(''), code, calls };
    },
  };
}

describe('clear-a11y sample', () => {
  it('proposes a sample and writes sample.json and sample.txt', async () => {
    const t = await runSample(['https://a.test/']);
    const r = await t.run();
    expect(r.code).toBe(0);
    expect(r.calls).toEqual([
      {
        site: 'https://a.test/',
        options: { seed: 'cafe1234', perTemplate: 1, randomShare: 0.1 },
      },
    ]);
    expect(r.out).toContain(
      'Sample of https://a.test/: 3 pages of 4 pages, 2 templates. Seed: cafe1234.',
    );
    expect(r.out).toContain('https://a.test/  [t1] common (home)');
    expect(r.out).toContain('1 other page is covered by a sampled page of the same template');
    expect(r.out).toContain('--seed cafe1234');
    const outDir = join(t.dir, '.clear-a11y', 'sample');
    const json = JSON.parse(await readFile(join(outDir, 'sample.json'), 'utf-8'));
    expect(json).toMatchObject({ v: 1, generatedAt: NOW.toISOString(), seed: 'cafe1234' });
    expect(json.coveredBy).toEqual({ 'https://a.test/products/2': 'https://a.test/products/1' });
    expect(await readFile(join(outDir, 'sample.txt'), 'utf-8')).toBe(
      'https://a.test/\nhttps://a.test/products/1\nhttps://a.test/products/3\n',
    );
  });

  it('passes the seed, essential pages, per-template count and random share through', async () => {
    const t = await runSample([
      'https://a.test/',
      '--seed',
      'audit-2026',
      '--essential',
      '/cart,/checkout',
      '--per-template',
      '2',
      '--random',
      '25',
    ]);
    const r = await t.run();
    expect(r.calls[0]?.options).toEqual({
      seed: 'audit-2026',
      perTemplate: 2,
      randomShare: 0.25,
      essential: ['/cart', '/checkout'],
    });
  });

  it('reads pages from --urls, keeping only the site’s own', async () => {
    // --urls is read from the project folder.
    const t = await runSample(['https://a.test/', '--urls', 'pages.txt']);
    await writeFile(
      join(t.dir, 'pages.txt'),
      '# pages\nhttps://a.test/x\nhttps://b.test/y\nnot a url\n',
    );
    const r = await t.run();
    expect(r.calls[0]?.options.urls).toEqual(['https://a.test/x']);
    expect(r.err).toContain('left out 1 URL not on https://a.test.');
    expect(r.err).toContain('skipped 1 line that are not http(s) URLs.');
  });

  it('rejects bad input with a readable message', async () => {
    const notUrl = await (await runSample(['example.com'])).run();
    expect(notUrl.code).toBe(1);
    expect(notUrl.err).toContain('is not a URL');

    const failing = await (
      await runSample(['https://a.test/'], {
        sample: async () => Promise.reject(new Error('The essential page /x is not on a.test.')),
      })
    ).run();
    expect(failing.code).toBe(1);
    expect(failing.err).toContain('clear-a11y sample: The essential page /x is not on a.test.');

    for (const argv of [
      ['--per-template', '3'],
      ['--random', '150'],
      ['--seed', 'has spaces'],
    ]) {
      const t = await runSample(['https://a.test/', ...argv]);
      await expect(t.run()).rejects.toThrow();
    }
  });
});
