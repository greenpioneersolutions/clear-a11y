import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ScanIndexEntryDraft } from '@clear-a11y/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendReportToIndex, readIndex } from './index.js';

let dir: string;
let indexPath: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'clear-a11y-index-report-'));
  indexPath = join(dir, '.clear-a11y', 'index.jsonl');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const draft: ScanIndexEntryDraft = {
  v: 1,
  scanId: '20261201-100000-abc',
  finishedAt: '2026-12-01T10:00:00.000Z',
  source: 'extension',
  target: 'url',
  pages: [{ url: 'https://a.test/', state: 'default', viewport: 'desktop' }],
  optIn: [],
  counts: { violation: 1, likely: 0, needsReview: 0 },
};

describe('appendReportToIndex', () => {
  it('appends the entry with report relative to the index folder', async () => {
    const report = join(dir, '.clear-a11y', 'extension', '20261201-100000-abc', 'report.json');
    const warnings: string[] = [];
    const added = await appendReportToIndex(report, {
      path: indexPath,
      entry: draft,
      onWarning: (m) => warnings.push(m),
    });
    expect(added).toBe(true);
    expect(warnings).toEqual([]);
    const { entries } = await readIndex(indexPath);
    expect(entries).toEqual([{ ...draft, report: 'extension/20261201-100000-abc/report.json' }]);
  });

  it('never throws: a failed write becomes one warning', async () => {
    // A file where the index folder should be: mkdir fails.
    await writeFile(join(dir, '.clear-a11y'), 'not a folder');
    const warnings: string[] = [];
    const added = await appendReportToIndex(join(dir, 'r', 'report.json'), {
      path: indexPath,
      entry: draft,
      onWarning: (m) => warnings.push(m),
    });
    expect(added).toBe(false);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/Not added to the scan index .*the report was still written/);
  });
});
