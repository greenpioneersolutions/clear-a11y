import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFinding, summarize, type Finding, type ScanResult } from '@clear-a11y/core';
import { readBaseline } from './baseline.js';

const finding = (selector: string): Finding =>
  createFinding({
    ruleId: 'native/missing-label',
    wcag: ['4.1.2'],
    tier: 'violation',
    confidence: 1,
    engine: 'engine-native',
    page: {
      url: 'app://org.cleara11y.fixture/missing-label',
      state: 'default',
      viewport: 'device',
    },
    target: { selector },
    message: 'The button has no accessibility label.',
  });

const report = (findings: Finding[]): ScanResult => ({
  schemaVersion: 1,
  tool: { name: 'clear-a11y', version: '0.1.0' },
  startedAt: '2026-12-06T00:00:00.000Z',
  finishedAt: '2026-12-06T00:00:01.000Z',
  targets: ['org.cleara11y.fixture'],
  pages: [],
  findings,
  errors: [],
  summary: summarize(findings),
});

const tempDir = () => mkdtempSync(join(tmpdir(), 'clear-a11y-native-baseline-'));

describe('readBaseline', () => {
  it('returns the finding ids of a previous clear-a11y JSON report', () => {
    const a = finding('id=cart_button');
    const b = finding('id=close_small');
    const file = join(tempDir(), 'report.json');
    writeFileSync(file, JSON.stringify(report([a, b])));
    expect(readBaseline(file)).toEqual(new Set([a.id, b.id]));
  });

  it('returns an empty set for a report with no findings', () => {
    const file = join(tempDir(), 'report.json');
    writeFileSync(file, JSON.stringify(report([])));
    expect(readBaseline(file).size).toBe(0);
  });

  it('treats a missing file as an empty baseline, so the first run works', () => {
    expect(readBaseline(join(tempDir(), 'nope', 'report.json'))).toEqual(new Set());
  });

  it('throws when the file is not a clear-a11y JSON report', () => {
    const notJson = join(tempDir(), 'report.json');
    writeFileSync(notJson, 'not json');
    expect(() => readBaseline(notJson)).toThrow(
      `Clear A11Y baseline is not a clear-a11y JSON report: ${notJson}`,
    );

    const wrongShape = join(tempDir(), 'report.json');
    writeFileSync(wrongShape, JSON.stringify({ findings: 'none' }));
    expect(() => readBaseline(wrongShape)).toThrow(/is not a clear-a11y JSON report/);
  });

  it('rethrows read errors other than a missing file', () => {
    // Reading a directory fails with EISDIR, which must not pass as "no baseline".
    expect(() => readBaseline(tempDir())).toThrow();
  });
});
