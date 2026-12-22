import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CoverageReportSchema, type ScanIndexEntry } from '@clear-a11y/core';
import { appendIndexEntry } from '@clear-a11y/reporter';
import { Command } from 'commander';
import { addCoverageCommand, parseUrlList, type CoverageDeps } from './coverage.js';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const view = (url: string, state = 'default', viewport = 'desktop') => ({ url, state, viewport });
const entry = (patch: Partial<ScanIndexEntry>): ScanIndexEntry => ({
  v: 1,
  scanId: 's-1',
  finishedAt: '2026-12-09T12:00:00.000Z',
  source: 'cli',
  target: 'url',
  report: 'scan-1/report.json',
  pages: [],
  optIn: [],
  counts: { violation: 0, likely: 0, needsReview: 0 },
  ...patch,
});

async function setup(entries: ScanIndexEntry[] = []) {
  const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-coverage-'));
  const index = join(dir, 'index.jsonl');
  for (const e of entries) await appendIndexEntry(index, e);
  return { dir, index, out: join(dir, 'out') };
}

async function runCoverage(argv: string[], deps: CoverageDeps = {}) {
  const out: string[] = [];
  const err: string[] = [];
  let code = 0;
  const discovered: string[] = [];
  const io = {
    out: (t: string) => out.push(t),
    err: (t: string) => err.push(t),
    setExitCode: (c: number) => {
      code = c;
    },
  };
  const program = new Command()
    .exitOverride()
    .configureOutput({ writeOut: io.out, writeErr: io.err });
  addCoverageCommand(program, io, {
    now: () => NOW,
    discover: async (site) => {
      discovered.push(site);
      return { pages: [site, `${site}about`, `${site}contact`], capped: false };
    },
    ...deps,
  });
  await program.parseAsync(['coverage', ...argv], { from: 'user' });
  return { out: out.join(''), err: err.join(''), code, discovered };
}

const readReport = async (out: string) =>
  CoverageReportSchema.parse(JSON.parse(await readFile(join(out, 'coverage.json'), 'utf-8')));

describe('clear-a11y coverage', () => {
  it('discovers pages, compares them with the index and writes coverage.json and coverage.html', async () => {
    const t = await setup([
      entry({ pages: [view('https://a.test/'), view('https://a.test/about?ref=nav')] }),
      entry({ target: 'repo', pages: [view('https://a.test/contact')] }),
    ]);
    const r = await runCoverage(['https://a.test/', '--index', t.index, '--out', t.out]);
    expect(r.code).toBe(0);
    expect(r.discovered).toEqual(['https://a.test/']);
    expect(r.out).toContain(
      'Coverage of https://a.test/: 3 pages, 3 page views. 2 covered, 0 partial, 0 stale, 1 not scanned.',
    );
    expect(r.out).toContain(`Wrote json: ${join(t.out, 'coverage.json')}`);
    expect(r.out).toContain(`Wrote html: ${join(t.out, 'coverage.html')}`);
    const report = await readReport(t.out);
    expect(report).toMatchObject({
      v: 1,
      generatedAt: NOW.toISOString(),
      site: 'https://a.test/',
      index: t.index,
      maxAgeDays: 30,
      viewports: ['desktop'],
      discovery: { method: 'crawl', capped: false },
    });
    expect(report.pages.map((p) => [p.url, p.views[0]?.status])).toEqual([
      ['https://a.test/', 'covered'],
      ['https://a.test/about', 'covered'],
      ['https://a.test/contact', 'not-scanned'],
    ]);
    const html = await readFile(join(t.out, 'coverage.html'), 'utf-8');
    expect(html).toContain('<h1>Coverage map</h1>');
  });

  it('--no-discover uses the pages already in the index and fetches nothing', async () => {
    const t = await setup([
      entry({ pages: [view('https://a.test/b')], incomplete: [view('https://other.test/')] }),
    ]);
    const r = await runCoverage([
      'https://a.test/',
      '--no-discover',
      '--index',
      t.index,
      '--out',
      t.out,
      '--format',
      'json',
    ]);
    expect(r.discovered).toEqual([]);
    const report = await readReport(t.out);
    expect(report.discovery.method).toBe('index');
    expect(report.pages.map((p) => p.url)).toEqual(['https://a.test/b']);
    await expect(readFile(join(t.out, 'coverage.html'), 'utf-8')).rejects.toThrow();
  });

  it('--urls reads a list, keeps only URLs on the site and fetches nothing', async () => {
    const t = await setup();
    const list = join(t.dir, 'urls.txt');
    await writeFile(
      list,
      '# pages\nhttps://a.test/one\n\nhttps://evil.test/x\nnot a url\njavascript:alert(1)\nhttps://a.test/two\r\n',
    );
    const r = await runCoverage([
      'https://a.test/',
      '--urls',
      list,
      '--index',
      t.index,
      '-o',
      t.out,
    ]);
    expect(r.discovered).toEqual([]);
    expect(r.err).toContain('skipped 2 lines that are not http(s) URLs');
    expect(r.err).toContain('left out 1 URL not on https://a.test');
    expect(r.out).toContain('The scan index');
    const report = await readReport(t.out);
    expect(report.discovery.method).toBe('urls');
    expect(report.pages.map((p) => p.url)).toEqual(['https://a.test/one', 'https://a.test/two']);
    expect(report.summary['not-scanned']).toBe(2);
  });

  it('--max-age and config viewports change the map', async () => {
    const t = await setup([
      entry({
        finishedAt: '2026-12-01T12:00:00.000Z',
        pages: [view('https://a.test/'), view('https://a.test/', 'default', 'mobile')],
      }),
    ]);
    const config = join(t.dir, 'config.json');
    await writeFile(
      config,
      JSON.stringify({
        viewports: [
          { name: 'desktop', width: 1280, height: 800 },
          { name: 'mobile', width: 375, height: 812 },
        ],
        index: { path: t.index },
      }),
    );
    const r = await runCoverage([
      'https://a.test/',
      '--no-discover',
      '--max-age',
      '7',
      '--config',
      config,
      '-o',
      t.out,
    ]);
    expect(r.out).toContain('0 covered, 0 partial, 2 stale, 0 not scanned');
    const report = await readReport(t.out);
    expect(report.maxAgeDays).toBe(7);
    expect(report.viewports).toEqual(['desktop', 'mobile']);
    expect(report.index).toBe(t.index);
  });

  it('says when discovery stopped at crawl.maxPages', async () => {
    const t = await setup();
    const r = await runCoverage(['https://a.test/', '--index', t.index, '-o', t.out], {
      discover: async (site) => ({ pages: [site], capped: true }),
    });
    expect(r.out).toContain('Discovery stopped at crawl.maxPages (20)');
    expect((await readReport(t.out)).discovery.capped).toBe(true);
  });

  it('rejects a site that is not an http(s) URL, and --urls with --no-discover', async () => {
    const t = await setup();
    const bad = await runCoverage(['file:///etc/', '--index', t.index, '-o', t.out]);
    expect(bad.code).toBe(1);
    expect(bad.err).toContain('is not an http(s) URL');
    const both = await runCoverage([
      'https://a.test/',
      '--urls',
      'x.txt',
      '--no-discover',
      '-o',
      t.out,
    ]);
    expect(both.code).toBe(1);
    expect(both.err).toContain('use --urls or --no-discover, not both');
    expect(bad.discovered).toEqual([]);
  });

  it('--sample lists the sample pages, fetches nothing and marks pages it left out as represented', async () => {
    const t = await setup([entry({ pages: [view('https://a.test/products/1')] })]);
    const file = join(t.dir, 'sample.json');
    await writeFile(
      file,
      JSON.stringify({
        v: 1,
        site: 'https://a.test/',
        seed: 'abc123',
        perTemplate: 1,
        randomShare: 0,
        pages: 4,
        templates: [
          { id: 't1', patterns: ['/'], members: [{ url: 'https://a.test/' }] },
          {
            id: 't2',
            patterns: ['/products/:n'],
            members: [
              { url: 'https://a.test/products/1' },
              { url: 'https://a.test/products/2' },
              { url: 'https://a.test/products/3' },
            ],
          },
        ],
        sample: [
          { url: 'https://a.test/', template: 't1', reasons: ['common'], kind: 'home' },
          { url: 'https://a.test/products/1', template: 't2', reasons: ['template'] },
        ],
        coveredBy: {
          'https://a.test/products/2': 'https://a.test/products/1',
          'https://a.test/products/3': 'https://a.test/products/1',
        },
        discovery: { method: 'crawl', capped: false },
        unreadable: [],
      }),
    );
    const r = await runCoverage([
      'https://a.test/',
      '--sample',
      file,
      '--index',
      t.index,
      '-o',
      t.out,
    ]);
    expect(r.code).toBe(0);
    expect(r.discovered).toEqual([]);
    expect(r.out).toContain(
      '1 covered, 0 partial, 0 stale, 3 not scanned (2 of them represented by a scanned sampled page of the same template).',
    );
    const report = await readReport(t.out);
    expect(report.discovery.method).toBe('urls');
    expect(report.sample).toEqual({ file, seed: 'abc123' });
    expect(report.summary.represented).toBe(2);
    expect(report.pages.map((p) => [p.url, p.views[0]?.status, p.views[0]?.representedBy])).toEqual(
      [
        ['https://a.test/', 'not-scanned', undefined],
        ['https://a.test/products/1', 'covered', undefined],
        ['https://a.test/products/2', 'not-scanned', 'https://a.test/products/1'],
        ['https://a.test/products/3', 'not-scanned', 'https://a.test/products/1'],
      ],
    );
    const html = await readFile(join(t.out, 'coverage.html'), 'utf-8');
    expect(html).toContain(
      '<td><strong>Repre&shy;sented, not scanned</strong><br>By the sampled page',
    );
  });

  it('--sample with --urls takes the pages from the list and only representatives from the sample', async () => {
    const t = await setup([entry({ pages: [view('https://a.test/p/1')] })]);
    const file = join(t.dir, 'sample.json');
    await writeFile(
      file,
      JSON.stringify({
        site: 'https://a.test/',
        seed: 's',
        templates: [{ members: [{ url: 'https://a.test/p/1' }, { url: 'https://a.test/p/2' }] }],
        sample: [{ url: 'https://a.test/p/1' }],
        coveredBy: { 'https://a.test/p/2': 'https://a.test/p/1' },
      }),
    );
    const list = join(t.dir, 'urls.txt');
    await writeFile(list, 'https://a.test/p/2\n');
    const r = await runCoverage([
      'https://a.test/',
      '--urls',
      list,
      '--sample',
      file,
      '--index',
      t.index,
      '-o',
      t.out,
    ]);
    expect(r.code).toBe(0);
    const report = await readReport(t.out);
    expect(report.pages.map((p) => [p.url, p.views[0]?.representedBy])).toEqual([
      ['https://a.test/p/2', 'https://a.test/p/1'],
    ]);
  });

  it('rejects a sample file that is not a sample, or is a sample of another site', async () => {
    const t = await setup();
    const bad = join(t.dir, 'bad.json');
    await writeFile(bad, JSON.stringify({ hello: 'world' }));
    const r = await runCoverage([
      'https://a.test/',
      '--sample',
      bad,
      '--index',
      t.index,
      '-o',
      t.out,
    ]);
    expect(r.code).toBe(1);
    expect(r.err).toContain('is not a sample.json from clear-a11y sample');
    const other = join(t.dir, 'other.json');
    await writeFile(
      other,
      JSON.stringify({
        site: 'https://b.test/',
        seed: 's',
        templates: [],
        sample: [{ url: 'https://b.test/' }],
        coveredBy: {},
      }),
    );
    const o = await runCoverage([
      'https://a.test/',
      '--sample',
      other,
      '--index',
      t.index,
      '-o',
      t.out,
    ]);
    expect(o.code).toBe(1);
    expect(o.err).toContain('is a sample of https://b.test/, not https://a.test.');
    expect(o.discovered).toEqual([]);
  });

  it('rejects unknown formats and a non-positive --max-age', async () => {
    await expect(runCoverage(['https://a.test/', '--format', 'sarif'])).rejects.toThrow(
      /Unknown coverage format "sarif"/,
    );
    await expect(runCoverage(['https://a.test/', '--max-age', '0'])).rejects.toThrow(
      /number of days/,
    );
  });
});

describe('parseUrlList', () => {
  it('keeps http(s) URLs on the site origin in file order', () => {
    expect(
      parseUrlList(
        'https://a.test/x\n#c\nhttp://a.test/y\nftp://a.test/\nhttps://a.test/z#f',
        new URL('https://a.test/'),
      ),
    ).toEqual({ urls: ['https://a.test/x', 'https://a.test/z#f'], invalid: 1, otherOrigin: 1 });
  });
});
