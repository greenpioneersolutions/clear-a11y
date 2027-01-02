import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { importIndex, importReportFolder } from './import.js';
import { openAtlasStore, type AtlasStore } from './store.js';
import { entry, finding, result } from './test/factories.js';

let dir: string;
let store: AtlasStore;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-import-'));
  store = await openAtlasStore(':memory:');
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function writeScan(name: string, findings = [finding({ id: 'a' })], minute = 1) {
  const r = {
    ...result(findings),
    finishedAt: `2027-01-01T10:0${minute}:00.000Z`,
  };
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, name, 'report.json'), JSON.stringify(r, null, 2));
  return entry(r, { scanId: name, report: `${name}/report.json` });
}

describe('importIndex', () => {
  it('imports every entry of the index, once', async () => {
    const lines = [writeScan('s1', [finding({ id: 'a' })], 1), writeScan('s2', [], 2)];
    const index = join(dir, 'index.jsonl');
    writeFileSync(index, lines.map((l) => JSON.stringify(l)).join('\n') + '\n{torn');
    const first = await importIndex(store, index);
    expect(first).toEqual({ imported: 2, unchanged: 0, skippedLines: 1, problems: [] });
    expect(store.findingStatuses()[0]?.status).toBe('fixed');
    expect(store.listScans()[0]?.reportPath).toBe(join(dir, 's2', 'report.json'));
    const again = await importIndex(store, index);
    expect(again).toMatchObject({ imported: 0, unchanged: 2 });
  });

  it('lists a missing or invalid report as a problem and imports the rest', async () => {
    const good = writeScan('s1');
    const missing = { ...good, scanId: 'gone', report: 'gone/report.json' };
    mkdirSync(join(dir, 'bad'));
    writeFileSync(join(dir, 'bad', 'report.json'), '{"schemaVersion":1}');
    const bad = { ...good, scanId: 'bad', report: 'bad/report.json' };
    const index = join(dir, 'index.jsonl');
    writeFileSync(index, [good, missing, bad].map((l) => JSON.stringify(l)).join('\n'));
    const out = await importIndex(store, index);
    expect(out.imported).toBe(1);
    expect(out.problems.map((p) => p.where)).toEqual(['gone/report.json', 'bad/report.json']);
  });

  it('reads a missing index as empty', async () => {
    expect(await importIndex(store, join(dir, 'nope.jsonl'))).toMatchObject({ imported: 0 });
  });
});

describe('importReportFolder', () => {
  it('finds report.json files in subfolders, skipping dot folders and node_modules', async () => {
    writeScan('2026-12-01/run');
    writeScan('.cache/hidden', [], 2);
    writeScan('node_modules/pkg', [], 3);
    const out = await importReportFolder(store, dir);
    expect(out).toMatchObject({ imported: 1, problems: [] });
    expect(store.listScans()[0]?.lifecycle).toBe(false);
  });
});
