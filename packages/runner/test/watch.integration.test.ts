import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startStaticServer, type StaticServer } from '@clear-a11y/browser';
import { fixturesSiteDir } from '@clear-a11y/test-utils';
import { watchRepo, type WatchEvent, type WatchHandle } from '../src/index.js';

/**
 * Watch mode end to end: a "repo" whose public/ folder is served on 127.0.0.1 (standing in for a
 * dev server), real fs.watch, real browser, the static engine on fixture pages. Editing the page
 * file re-scans only its route and reports the fix, then the regression.
 */
let root: string;
let server: StaticServer;
let handle: WatchHandle | undefined;
const events: WatchEvent[] = [];

const scanned = () => events.filter((e) => e.type === 'scanned');
async function until(predicate: () => boolean, timeoutMs = 45_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline)
      throw new Error(`timed out; events: ${JSON.stringify(events.map((e) => e.type))}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'clear-a11y-watch-it-'));
  await mkdir(join(root, 'public'), { recursive: true });
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'watch-it', private: true }));
  const page = (name: string) => readFile(join(fixturesSiteDir(), name), 'utf-8');
  await writeFile(join(root, 'public', 'index.html'), await page('static/ok.html'));
  await writeFile(join(root, 'public', 'product.html'), await page('static/img-missing-alt.html'));
  server = await startStaticServer({ root: join(root, 'public') });
});

afterAll(async () => {
  await handle?.stop();
  await server?.close();
  if (root) await rm(root, { recursive: true, force: true });
});

describe('watchRepo (integration)', () => {
  it('re-scans the changed route on a localhost server and reports fixed, then new', async () => {
    handle = await watchRepo({
      root,
      url: server.url('/'),
      routes: { 'public/product.html': ['/product.html'] },
      watchDirs: ['public'],
      only: ['static'],
      config: { output: { screenshots: false } },
      debounceMs: 150,
      onEvent: (e) => events.push(e),
    });
    await until(() => scanned().length === 1);
    const first = scanned()[0];
    if (first?.type !== 'scanned') throw new Error('no first scan');
    expect(first.urls.sort()).toEqual([server.url('/'), server.url('/product.html')].sort());
    expect(first.result.findings.map((f) => f.ruleId)).toContain('static/image-alt');

    // Fix: give the image a text alternative.
    const product = join(root, 'public', 'product.html');
    const broken = await readFile(product, 'utf-8');
    await writeFile(
      product,
      broken.replace('<img id="hero"', '<img id="hero" alt="Blue trail shoe"'),
    );
    await until(() => scanned().length === 2);
    const fixed = scanned()[1];
    if (fixed?.type !== 'scanned') throw new Error('no second scan');
    expect(fixed.files).toEqual(['public/product.html']);
    expect(fixed.urls).toEqual([server.url('/product.html')]);
    expect(fixed.diff.fixed.map((f) => `${f.ruleId} ${f.target.selector}`)).toEqual([
      'static/image-alt #hero',
    ]);
    expect(fixed.diff.new).toEqual([]);
    expect(fixed.diff.unverified).toEqual([]);

    // Regression: the image loses its alt again.
    await writeFile(product, broken);
    await until(() => scanned().length === 3);
    const again = scanned()[2];
    if (again?.type !== 'scanned') throw new Error('no third scan');
    expect(again.diff.new.map((f) => `${f.ruleId} ${f.target.selector}`)).toEqual([
      'static/image-alt #hero',
    ]);
    expect(again.diff.fixed).toEqual([]);
  });

  it('refuses to watch a site that is not on this machine', async () => {
    await expect(
      watchRepo({ root, url: 'https://example.com/', only: ['static'] }),
    ).rejects.toThrow(/this machine/);
  });
});
