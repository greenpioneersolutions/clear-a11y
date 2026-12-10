import { appendFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  summarize,
  type ScanIndexEntry,
  type ScanIndexEntryDraft,
  type ScanResult,
} from '@clear-a11y/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendIndexEntry, readIndex, writeReports } from './index.js';

let dir: string;
let indexPath: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'clear-a11y-scan-index-'));
  indexPath = join(dir, '.clear-a11y', 'index.jsonl');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const draft: ScanIndexEntryDraft = {
  v: 1,
  scanId: 's-1',
  finishedAt: '2026-12-01T10:00:00.000Z',
  source: 'cli',
  target: 'url',
  pages: [{ url: 'https://a.test/', state: 'default', viewport: 'desktop' }],
  optIn: [],
  counts: { violation: 0, likely: 1, needsReview: 2 },
};
const entry = (scanId: string): ScanIndexEntry => ({ ...draft, scanId, report: 'r/report.json' });

const result: ScanResult = {
  schemaVersion: 1,
  tool: { name: 'clear-a11y', version: '0.0.0' },
  startedAt: '2026-12-01T09:59:00.000Z',
  finishedAt: '2026-12-01T10:00:00.000Z',
  targets: ['https://a.test/'],
  pages: [{ url: 'https://a.test/', viewport: 'desktop', states: ['default'] }],
  findings: [],
  errors: [],
  summary: summarize([]),
};

describe('appendIndexEntry and readIndex', () => {
  it('round-trips entries in file order, creating the folder', async () => {
    await appendIndexEntry(indexPath, entry('a'));
    await appendIndexEntry(indexPath, entry('b'));
    expect(await readIndex(indexPath)).toEqual({ entries: [entry('a'), entry('b')], skipped: 0 });
  });

  it('reads a missing index as empty', async () => {
    expect(await readIndex(join(dir, 'none.jsonl'))).toEqual({ entries: [], skipped: 0 });
  });

  it('refuses an invalid entry and writes nothing', async () => {
    const bad = { ...entry('a'), source: 'browser' } as unknown as ScanIndexEntry;
    await expect(appendIndexEntry(indexPath, bad)).rejects.toThrow(
      /Invalid scan index entry \(source: /,
    );
    await expect(stat(indexPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('skips and counts a torn last line', async () => {
    await appendIndexEntry(indexPath, entry('a'));
    await appendFile(indexPath, JSON.stringify(entry('b')).slice(0, 40));
    expect(await readIndex(indexPath)).toEqual({ entries: [entry('a')], skipped: 1 });
    // The next append starts on a line of its own.
    await appendIndexEntry(indexPath, entry('c'));
    expect(await readIndex(indexPath)).toEqual({ entries: [entry('a'), entry('c')], skipped: 1 });
  });

  it('skips and counts lines that parse but are not valid entries', async () => {
    await mkdir(join(dir, '.clear-a11y'), { recursive: true });
    await writeFile(
      indexPath,
      [
        JSON.stringify(entry('a')),
        JSON.stringify({ ...entry('b'), v: 2 }),
        JSON.stringify({ hello: 'world' }),
        '42',
        JSON.stringify(entry('c')),
      ].join('\n') + '\n',
    );
    expect(await readIndex(indexPath)).toEqual({ entries: [entry('a'), entry('c')], skipped: 3 });
  });
});

describe('writeReports with index', () => {
  it('appends the entry with report.json relative to the index folder', async () => {
    const out = join(dir, '.clear-a11y', 'scans', 'run-1');
    const warnings: string[] = [];
    const written = await writeReports(result, out, ['json', 'html'], {
      index: { path: indexPath, entry: draft, onWarning: (m) => warnings.push(m) },
    });
    expect(written.map((w) => w.format)).toEqual(['json', 'html']);
    expect(warnings).toEqual([]);
    const { entries } = await readIndex(indexPath);
    expect(entries).toEqual([{ ...draft, report: 'scans/run-1/report.json' }]);
  });

  it('uses ../ when the report is outside the index folder', async () => {
    await writeReports(result, join(dir, 'reports'), ['json'], {
      index: { path: indexPath, entry: draft, onWarning: () => undefined },
    });
    const { entries } = await readIndex(indexPath);
    expect(entries[0]?.report).toBe('../reports/report.json');
  });

  it('warns and adds nothing without the json format', async () => {
    const warnings: string[] = [];
    const written = await writeReports(result, join(dir, 'out'), ['html'], {
      index: { path: indexPath, entry: draft, onWarning: (m) => warnings.push(m) },
    });
    expect(written.map((w) => w.format)).toEqual(['html']);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/json format/);
    expect(await readIndex(indexPath)).toEqual({ entries: [], skipped: 0 });
  });

  it('warns when the lock times out, and still writes the report', async () => {
    await mkdir(join(dir, '.clear-a11y'), { recursive: true });
    await writeFile(`${indexPath}.lock`, JSON.stringify({ token: 'other', pid: 1, time: 0 }));
    const warnings: string[] = [];
    const out = join(dir, 'out');
    const written = await writeReports(result, out, ['json'], {
      index: {
        path: indexPath,
        entry: draft,
        onWarning: (m) => warnings.push(m),
        lock: { timeoutMs: 30, retryMs: 1 },
      },
    });
    expect(written).toEqual([{ format: 'json', path: join(out, 'report.json') }]);
    expect(JSON.parse(await readFile(join(out, 'report.json'), 'utf8'))).toMatchObject({
      finishedAt: result.finishedAt,
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/report was still written\. Timed out after 30 ms/);
    expect(await readIndex(indexPath)).toEqual({ entries: [], skipped: 0 });
  });

  it('warns instead of throwing when the entry is invalid', async () => {
    const warnings: string[] = [];
    await writeReports(result, join(dir, 'out'), ['json'], {
      index: {
        path: indexPath,
        entry: { ...draft, counts: { ...draft.counts, likely: -1 } },
        onWarning: (m) => warnings.push(m),
      },
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/counts\.likely/);
  });

  it('leaves the index alone when no index option is given', async () => {
    await writeReports(result, join(dir, '.clear-a11y', 'plain'), ['json']);
    await expect(stat(indexPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
