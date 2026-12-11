import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { silentLogger } from '@clear-a11y/browser';
import { resolveConfig, type ClearA11yConfigInput } from '@clear-a11y/core';
import { readIndex } from '@clear-a11y/reporter';
import type { LivePageScanResult } from '@clear-a11y/runner';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { indexTabScan } from './scan-index.js';
import { liveToScanResult } from './scan-tab.js';

const live: LivePageScanResult = {
  url: 'https://example.com/',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 800 },
  findings: [],
  pages: [{ url: 'https://example.com/', viewport: 'desktop', states: ['default'], title: 'Ex' }],
  errors: [],
  passes: [],
  resolved: [],
};
const result = liveToScanResult(live, '2026-01-01T00:00:00.000Z');
const config = (input: ClearA11yConfigInput = {}) => resolveConfig(input);

let dir: string;
let savedTo: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'clear-a11y-bridge-index-'));
  savedTo = join(dir, '.clear-a11y', 'extension', '20260101-000000-s1');
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('indexTabScan', () => {
  it("appends an extension entry named after the scan's report folder", async () => {
    const added = await indexTabScan(
      { result, interactive: true, savedTo },
      { config: config(), cwd: dir, log: silentLogger },
    );
    expect(added).toBe(true);
    const { entries, skipped } = await readIndex(join(dir, '.clear-a11y', 'index.jsonl'));
    expect(skipped).toBe(0);
    expect(entries).toEqual([
      {
        v: 1,
        scanId: '20260101-000000-s1',
        finishedAt: new Date(result.finishedAt).toISOString(),
        source: 'extension',
        target: 'url',
        report: 'extension/20260101-000000-s1/report.json',
        pages: [{ url: 'https://example.com/', state: 'default', viewport: 'desktop' }],
        optIn: [],
        counts: { violation: 0, likely: 0, needsReview: 0 },
      },
    ]);
  });

  it('narrows like the run event: no interactive engines means engines', async () => {
    await indexTabScan(
      { result, interactive: false, savedTo },
      { config: config(), cwd: dir, log: silentLogger },
    );
    const { entries } = await readIndex(join(dir, '.clear-a11y', 'index.jsonl'));
    expect(entries[0]?.narrowed).toBe('engines');
  });

  it('resolves index.path against the project folder', async () => {
    await indexTabScan(
      { result, interactive: true, savedTo },
      { config: config({ index: { path: 'audit/scans.jsonl' } }), cwd: dir, log: silentLogger },
    );
    const { entries } = await readIndex(join(dir, 'audit', 'scans.jsonl'));
    expect(entries[0]?.report).toBe('../.clear-a11y/extension/20260101-000000-s1/report.json');
  });

  it('writes nothing when index.enabled is false or the report was not saved', async () => {
    const off = config({ index: { enabled: false } });
    expect(
      await indexTabScan(
        { result, interactive: true, savedTo },
        { config: off, cwd: dir, log: silentLogger },
      ),
    ).toBe(false);
    expect(
      await indexTabScan(
        { result, interactive: true },
        { config: config(), cwd: dir, log: silentLogger },
      ),
    ).toBe(false);
    expect((await readIndex(join(dir, '.clear-a11y', 'index.jsonl'))).entries).toEqual([]);
  });

  it('warns instead of throwing when the index cannot be written', async () => {
    await writeFile(join(dir, '.clear-a11y'), 'a file, not a folder');
    const warnings: string[] = [];
    const added = await indexTabScan(
      { result, interactive: true, savedTo },
      {
        config: config(),
        cwd: dir,
        log: { ...silentLogger, warn: (message: string) => warnings.push(message) },
      },
    );
    expect(added).toBe(false);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/Not added to the scan index/);
  });
});
