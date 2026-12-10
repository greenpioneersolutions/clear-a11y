import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ScanIndexEntry } from '@clear-a11y/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  appendIndexEntry,
  entryUrls,
  filterHistory,
  formatWhen,
  historyToText,
  indexReportPath,
  pruneIndex,
  pruneReason,
  readIndex,
} from './index.js';

const view = (url: string, state = 'default', viewport = 'desktop') => ({ url, state, viewport });

const entry = (over: Partial<ScanIndexEntry> = {}): ScanIndexEntry => ({
  v: 1,
  scanId: 's-1',
  finishedAt: '2026-12-01T10:00:00.000Z',
  source: 'cli',
  target: 'url',
  report: 'report.json',
  pages: [view('https://a.test/')],
  optIn: [],
  counts: { violation: 1, likely: 2, needsReview: 3 },
  ...over,
});

describe('filterHistory', () => {
  const old = entry({ scanId: 'old', finishedAt: '2026-11-01T08:00:00.000Z' });
  const retest = entry({
    scanId: 'retest',
    source: 'retest',
    finishedAt: '2026-12-02T08:00:00.000Z',
    pages: [view('https://b.test/shop/cart')],
  });
  const repo = entry({
    scanId: 'repo',
    target: 'repo',
    finishedAt: '2026-12-03T08:00:00+02:00',
    pages: [],
    incomplete: [view('repo:/work/app', 'default', 'none')],
  });
  const all = [old, retest, repo];

  it('lists newest first by finish time, whatever the file order or time zone', () => {
    expect(filterHistory(all).map((e) => e.scanId)).toEqual(['repo', 'retest', 'old']);
  });

  it('puts the later line first when two scans finished at the same time', () => {
    const a = entry({ scanId: 'a' });
    const b = entry({ scanId: 'b' });
    expect(filterHistory([a, b]).map((e) => e.scanId)).toEqual(['b', 'a']);
  });

  it('filters by source, target, URL prefix and since', () => {
    const ids = (filter: Parameters<typeof filterHistory>[1]) =>
      filterHistory(all, filter).map((e) => e.scanId);
    expect(ids({ source: 'retest' })).toEqual(['retest']);
    expect(ids({ target: 'repo' })).toEqual(['repo']);
    expect(ids({ urlPrefix: 'https://b.test/shop' })).toEqual(['retest']);
    // Incomplete page views count for the URL filter too.
    expect(ids({ urlPrefix: 'repo:' })).toEqual(['repo']);
    expect(ids({ since: new Date('2026-12-01T00:00:00Z') })).toEqual(['repo', 'retest']);
    expect(ids({ since: new Date('2026-12-02T08:00:00Z') })).toEqual(['repo', 'retest']);
    expect(ids({ source: 'cli', since: new Date('2026-12-01T00:00:00Z') })).toEqual(['repo']);
    expect(ids({ source: 'mcp' })).toEqual([]);
  });

  it('does not change the input', () => {
    const input = [...all];
    filterHistory(input, { source: 'cli' });
    expect(input).toEqual(all);
  });
});

describe('entryUrls', () => {
  it('lists each URL once, covered page views first', () => {
    expect(
      entryUrls(
        entry({
          pages: [view('https://a.test/'), view('https://a.test/', 'menu-open')],
          incomplete: [view('https://a.test/b'), view('https://a.test/', 'x', 'mobile')],
        }),
      ),
    ).toEqual(['https://a.test/', 'https://a.test/b']);
  });
});

describe('historyToText', () => {
  const cwd = join(tmpdir(), 'project');
  const indexPath = join(cwd, '.clear-a11y', 'index.jsonl');

  it('prints when, source, target, first URL, counts and the report path', () => {
    const text = historyToText(
      [
        entry({
          finishedAt: '2026-12-10T14:03:59.000Z',
          narrowed: 'pages',
          pages: [view('https://a.test/'), view('https://a.test/b')],
          incomplete: [view('https://a.test/c')],
          report: 'retest/report.json',
        }),
        entry({ source: 'watch', report: '../elsewhere/report.json' }),
      ],
      { indexPath, cwd },
    );
    expect(text).toBe(
      [
        `2 scans in ${join('.clear-a11y', 'index.jsonl')}, newest first.`,
        '',
        '2026-12-10 14:03 UTC  cli  url  narrowed to pages',
        '  https://a.test/ and 2 more',
        '  1 violation, 2 likely, 3 needs review',
        `  Report: ${join('.clear-a11y', 'retest', 'report.json')}`,
        '',
        '2026-12-01 10:00 UTC  watch  url',
        '  https://a.test/',
        '  1 violation, 2 likely, 3 needs review',
        `  Report: ${join('elsewhere', 'report.json')}`,
        '',
      ].join('\n'),
    );
  });

  it('shows paths outside the working folder as absolute', () => {
    const outside = join(tmpdir(), 'other', 'index.jsonl');
    const text = historyToText([entry()], { indexPath: outside, cwd });
    expect(text).toContain(`1 scan in ${outside}`);
    expect(text).toContain(`Report: ${join(tmpdir(), 'other', 'report.json')}`);
  });

  it('says when the list is filtered, empty or truncated', () => {
    expect(historyToText([], { indexPath, cwd })).toBe(
      `No scans in ${join('.clear-a11y', 'index.jsonl')}.\n`,
    );
    expect(historyToText([], { indexPath, cwd, total: 3 })).toBe(
      `No scans match (3 scans in ${join('.clear-a11y', 'index.jsonl')}).\n`,
    );
    const text = historyToText([entry({ pages: [], pagesTruncated: true })], {
      indexPath,
      cwd,
      total: 4,
    });
    expect(text.split('\n')[0]).toBe(
      `1 scan of 4 in ${join('.clear-a11y', 'index.jsonl')}, newest first.`,
    );
    expect(text).toContain('  (no page views) (list truncated: see the report)');
  });

  it('replaces terminal control characters from scanned URLs', () => {
    const text = historyToText([entry({ pages: [view('https://a.test/\u001b[2Jx')] })], {
      indexPath,
      cwd,
    });
    expect(text).toContain('https://a.test/?[2Jx');
    expect(text).not.toContain('\u001b');
  });

  it('formats the finish time in UTC', () => {
    expect(formatWhen('2026-12-10T09:30:00+02:00')).toBe('2026-12-10 07:30 UTC');
  });
});

describe('pruneReason', () => {
  const indexPath = join(tmpdir(), 'p', '.clear-a11y', 'index.jsonl');

  it('resolves the report against the index folder', () => {
    expect(indexReportPath(indexPath, { report: 'retest/report.json' })).toBe(
      join(tmpdir(), 'p', '.clear-a11y', 'retest', 'report.json'),
    );
  });

  it('removes entries whose report is gone, and with before also older ones', () => {
    const seen: string[] = [];
    const exists = (path: string) => {
      seen.push(path);
      return !path.endsWith(join('gone', 'report.json'));
    };
    expect(pruneReason(indexPath, entry(), { reportExists: exists })).toBeUndefined();
    expect(seen).toEqual([join(tmpdir(), 'p', '.clear-a11y', 'report.json')]);
    expect(
      pruneReason(indexPath, entry({ report: 'gone/report.json' }), { reportExists: exists }),
    ).toBe('missing-report');
    const before = new Date('2026-12-01T10:00:00.001Z');
    expect(pruneReason(indexPath, entry(), { reportExists: exists, before })).toBe('older');
    expect(
      pruneReason(indexPath, entry({ finishedAt: '2026-12-01T10:00:00.001Z' }), {
        reportExists: exists,
        before,
      }),
    ).toBeUndefined();
  });
});

describe('pruneIndex', () => {
  let dir: string;
  let indexPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'clear-a11y-prune-'));
    indexPath = join(dir, '.clear-a11y', 'index.jsonl');
    await mkdir(join(dir, '.clear-a11y', 'kept'), { recursive: true });
    await writeFile(join(dir, '.clear-a11y', 'kept', 'report.json'), '{}');
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('drops entries whose report is missing and, with before, older ones; keeps the rest', async () => {
    await appendIndexEntry(indexPath, entry({ scanId: 'gone', report: 'gone/report.json' }));
    await appendIndexEntry(
      indexPath,
      entry({ scanId: 'old', report: 'kept/report.json', finishedAt: '2026-01-01T00:00:00Z' }),
    );
    await appendIndexEntry(indexPath, entry({ scanId: 'keep', report: 'kept/report.json' }));
    // A line from a newer schema stays; a torn line is dropped.
    await appendFile(indexPath, '{"v":2,"scanId":"future"}\n{"v":1,"scan');

    expect(await pruneIndex(indexPath)).toEqual({
      kept: 3,
      removed: 1,
      missingReport: 1,
      older: 0,
      skipped: 1,
    });
    expect((await readIndex(indexPath)).entries.map((e) => e.scanId)).toEqual(['old', 'keep']);

    expect(await pruneIndex(indexPath, { before: new Date('2026-06-01T00:00:00Z') })).toEqual({
      kept: 2,
      removed: 1,
      missingReport: 0,
      older: 1,
      skipped: 0,
    });
    const lines = (await readFile(indexPath, 'utf8')).trim().split('\n');
    expect(lines.map((l) => (JSON.parse(l) as { scanId: string }).scanId)).toEqual([
      'keep',
      'future',
    ]);
  });

  it('leaves a missing index missing', async () => {
    expect(await pruneIndex(join(dir, 'none.jsonl'))).toEqual({
      kept: 0,
      removed: 0,
      missingReport: 0,
      older: 0,
      skipped: 0,
    });
    await expect(readFile(join(dir, 'none.jsonl'))).rejects.toThrow();
    // No folder or lock file is made for a missing index.
    expect(await pruneIndex(join(dir, 'none', 'index.jsonl'))).toMatchObject({ kept: 0 });
    await expect(readdir(join(dir, 'none'))).rejects.toThrow();
  });
});
