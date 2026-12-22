import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  launchBrowser,
  startStaticServer,
  type BrowserSession,
  type StaticServer,
} from '@clear-a11y/browser';
import type { ScanIndexEntry } from '@clear-a11y/core';
import { appendIndexEntry } from '@clear-a11y/reporter';
import { scan } from '@clear-a11y/runner';
import { run } from '../src/index.js';

const DAY = 86_400_000;
const SITE = 'https://shop.example.com';
const LONG = `${SITE}/products/trail-running-shoes-with-a-very-long-product-name/reviews?page=2`;
const view = (path: string, state = 'default', viewport = 'desktop') => ({
  url: path.startsWith('http') ? path : `${SITE}${path}`,
  state,
  viewport,
});

let n = 0;
const entry = (daysAgo: number, patch: Partial<ScanIndexEntry>): ScanIndexEntry => ({
  v: 1,
  scanId: `scan-${++n}`,
  finishedAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
  source: 'cli',
  target: 'url',
  report: `reports/2026-12-0${n}T10-00-00/report.json`,
  pages: [],
  optIn: [],
  counts: { violation: 0, likely: 0, needsReview: 0 },
  ...patch,
});

/** A busy index: every status, two viewports, extra states, several entry points. */
const ENTRIES: ScanIndexEntry[] = [
  entry(60, { pages: [view('/about'), view('/about', 'default', 'mobile')] }),
  entry(3, {
    pages: [
      view('/'),
      view('/', 'default', 'mobile'),
      view('/products'),
      view('/products', 'menu-open'),
      view(LONG),
    ],
    incomplete: [view('/products', 'default', 'mobile')],
    optIn: ['ai'],
  }),
  entry(2, { source: 'extension', pages: [view('/cart'), view('/cart', 'promo-dialog')] }),
  entry(1, { source: 'mcp', narrowed: 'engines', pages: [view('/checkout')] }),
  entry(1, { source: 'playwright', target: 'repo', pages: [view('/ignored-repo-entry')] }),
];

const URLS = [
  '/',
  '/about',
  '/products',
  '/products/blue-shoes',
  LONG,
  '/cart',
  '/checkout',
  '/contact',
  '/help/returns',
]
  .map((p) => (p.startsWith('http') ? p : `${SITE}${p}`))
  .join('\n');

/** A page sample (`clear-a11y sample`) in which /products stands for /products/blue-shoes. */
const SAMPLE = {
  v: 1,
  site: `${SITE}/`,
  seed: 'dogfood',
  perTemplate: 1,
  randomShare: 0,
  pages: 3,
  templates: [
    { id: 't1', patterns: ['/'], members: [{ url: `${SITE}/` }] },
    {
      id: 't2',
      patterns: ['/products/:slug'],
      members: [{ url: `${SITE}/products` }, { url: `${SITE}/products/blue-shoes` }],
    },
  ],
  sample: [
    { url: `${SITE}/`, template: 't1', reasons: ['common'], kind: 'home' },
    { url: `${SITE}/products`, template: 't2', reasons: ['template'] },
  ],
  coveredBy: { [`${SITE}/products/blue-shoes`]: `${SITE}/products` },
};

/**
 * Practice what we test: the coverage map `clear-a11y coverage` writes must itself pass Clear A11Y.
 * Writes a busy and an empty map from a sample index (no network: `--urls`), serves them and scans
 * both with every engine at desktop width and at 320 px.
 */
describe('coverage map dogfood (integration)', () => {
  let reports: StaticServer;
  let session: BrowserSession;
  let out: string;
  let urls: string[];

  beforeAll(async () => {
    out = await mkdtemp(join(tmpdir(), 'clear-a11y-dogfood-coverage-'));
    const index = join(out, 'index.jsonl');
    for (const e of ENTRIES) await appendIndexEntry(index, e);
    const config = join(out, 'config.json');
    await writeFile(
      config,
      JSON.stringify({
        viewports: [
          { name: 'desktop', width: 1280, height: 800 },
          { name: 'mobile', width: 375, height: 812 },
        ],
      }),
    );
    await writeFile(join(out, 'urls.txt'), URLS);
    await writeFile(join(out, 'sample.json'), JSON.stringify(SAMPLE));
    await writeFile(join(out, 'none.txt'), '');
    const quiet = { out: () => undefined, err: () => undefined, setExitCode: () => undefined };
    const common = ['--index', index, '--config', config];
    expect(
      await run(
        [
          'coverage',
          `${SITE}/`,
          '--urls',
          join(out, 'urls.txt'),
          '--sample',
          join(out, 'sample.json'),
          ...common,
          '-o',
          join(out, 'full'),
        ],
        quiet,
      ),
    ).toBe(0);
    expect(
      await run(
        [
          'coverage',
          `${SITE}/`,
          '--urls',
          join(out, 'none.txt'),
          ...common,
          '-o',
          join(out, 'empty'),
        ],
        quiet,
      ),
    ).toBe(0);
    reports = await startStaticServer({ root: out });
    urls = [reports.url('full/coverage.html'), reports.url('empty/coverage.html')];
    session = await launchBrowser();
  }, 240_000);

  afterAll(async () => {
    await session?.close();
    await reports?.close();
  });

  it('writes both maps with every status, and the represented state, as text', async () => {
    const full = await readFile(join(out, 'full', 'coverage.html'), 'utf-8');
    for (const status of ['Covered', 'Partial', 'Stale', 'Not scanned'])
      expect(full).toContain(`<td><strong>${status}</strong></td>`);
    expect(full).toContain(
      '<td><strong>Repre&shy;sented, not scanned</strong><br>By the sampled page',
    );
    expect(full).toContain('<code>menu-open</code> state');
    expect(full).not.toContain('ignored-repo-entry');
    const empty = await readFile(join(out, 'empty', 'coverage.html'), 'utf-8');
    expect(empty).toContain('No pages found.');
  });

  it('passes a full Clear A11Y scan at desktop and 320 px: zero findings', async () => {
    // Each map is its own deliverable, opened on its own: one scan each, so the scan never
    // compares them as pages of one site (the full and the empty map share a title).
    for (const url of urls) {
      const result = await scan({
        targets: [url],
        session,
        config: {
          viewports: [
            { name: 'desktop', width: 1280, height: 800 },
            { name: 'reflow', width: 320, height: 256 },
          ],
        },
      });
      const summary = result.findings.map(
        (f) =>
          `${f.tier} ${f.ruleId} ${f.target.selector} [${f.page.url} ${f.page.viewport}]: ${f.message}`,
      );
      expect(result.errors).toEqual([]);
      expect(result.pages.map((p) => p.error)).toEqual(result.pages.map(() => undefined));
      expect(result.pages.length).toBeGreaterThan(0);
      expect(summary).toEqual([]);
    }
  }, 600_000);

  it('does not overflow the page sideways at 320 px', async () => {
    for (const url of urls) {
      const opened = await session.newPage({ name: 'reflow', width: 320, height: 640 });
      try {
        await opened.page.goto(url);
        const { width, overflowing } = await opened.page.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          // Name what sticks out, so a failure on another platform's fonts says what to fix.
          overflowing: Array.from(document.querySelectorAll('body *'))
            .map((el) => ({ el, right: el.getBoundingClientRect().right }))
            .filter(({ right }) => right > 320.5)
            .map(
              ({ el, right }) =>
                `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).trim().split(/\s+/).join('.')}` : ''} right=${right.toFixed(1)} "${(el.textContent ?? '').trim().slice(0, 40)}"`,
            )
            .slice(0, 10),
        }));
        if (width > 320) expect(overflowing).toEqual([]);
        expect(width).toBeLessThanOrEqual(320);
      } finally {
        await opened.close();
      }
    }
  });

  it('makes no network requests besides the map itself', async () => {
    const opened = await session.newPage({ name: 'desktop', width: 1280, height: 800 });
    try {
      const requests: string[] = [];
      opened.page.on('request', (r) => requests.push(r.url()));
      await opened.page.goto(urls[0] as string, { waitUntil: 'networkidle' });
      expect(requests).toEqual([urls[0]]);
    } finally {
      await opened.close();
    }
  });
});
