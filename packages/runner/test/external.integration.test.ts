import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BlockedRequest } from '@clear-a11y/browser';
import { fixturesExternalDir, fixturesExternalExpectedDir } from '@clear-a11y/test-utils';
import { runAuditBenchmark, runExternalBenchmark } from '../src/index.js';

describe('external benchmark (integration)', () => {
  it('scans vendored pages from every source offline and scores each source apart', async () => {
    const blocked: BlockedRequest[] = [];
    const pages: string[] = [];
    // One page per source keeps this fast; bench:run --suite=external runs them all.
    const filters = [
      'alphagov/tests/multimedia-embedded-video-file-is-missing-text-alternative.html',
      'w3c-bad/WAI/demos/bad/after/home.html',
      'act-rules/WAI/content-assets/wcag-act-rules/testcases/23a2a8/',
    ];
    const results = [];
    for (const filter of filters)
      results.push(
        await runExternalBenchmark({
          externalDir: fixturesExternalDir(),
          expectedDir: fixturesExternalExpectedDir(),
          filter,
          concurrency: 2,
          onPage: (page) => pages.push(page),
          onBlockedRequest: (b) => blocked.push(b),
        }),
      );
    expect(results.map((r) => r.sources.map((s) => s.source.id))).toEqual([
      ['alphagov'],
      ['w3c-bad'],
      ['act-rules'],
    ]);
    for (const r of results) {
      expect(r.suite).toBe('external');
      expect(r.overall.pages).toBeGreaterThan(0);
      expect(r.overall.pages).toBe(r.sources[0]?.result.pages);
    }
    expect(pages.every((p) => filters.some((f) => p.startsWith(f)))).toBe(true);
    // The GDS page embeds a video from introducinghtml5.com: the guard refused it, nothing left.
    // A blocked target is a full URL for plain HTTP, `host:port` otherwise.
    const hostOf = (target: string) =>
      /^[a-z]+:\/\//i.test(target) ? new URL(target).hostname : target.replace(/:\d+$/, '');
    expect(blocked.some((b) => hostOf(b.target) === 'introducinghtml5.com')).toBe(true);
    expect(blocked.every((b) => hostOf(b.target) !== '127.0.0.1')).toBe(true);
  }, 240_000);
});

describe('audit import (integration)', () => {
  it('scans a saved page next to the audit file and matches on page + SC + selector', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-audit-int-'));
    await writeFile(
      join(dir, 'home.html'),
      `<!doctype html><html lang="en"><head><title>Home</title></head><body><main>
        <h1>Shop</h1><img id="logo" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
        <label>Coupon <input id="coupon"></label></main></body></html>`,
    );
    await writeFile(
      join(dir, 'audit.csv'),
      'page,sc,description,selector,severity\nhome.html,1.1.1,Logo has no text alternative,#logo,high\n',
    );
    const r = await runAuditBenchmark({
      auditFile: join(dir, 'audit.csv'),
      only: ['static'],
    });
    expect(r.score).toMatchObject({ issues: 1, matched: 1, pending: 0, foundBy: { static: 1 } });
    expect(r.mapping.issues).toEqual([]);
  }, 120_000);
});
