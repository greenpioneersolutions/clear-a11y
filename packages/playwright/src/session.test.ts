import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFinding, summarize, type ScanResult } from '@clear-a11y/core';
import { payloadArtifactSink, readBaseline } from './session.js';

describe('readBaseline', () => {
  it('returns the finding ids of a previous report.json', () => {
    const f = createFinding({
      ruleId: 'static/image-alt',
      wcag: ['1.1.1'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-static',
      page: { url: 'http://a/', state: 'default', viewport: 'd' },
      target: { selector: '#hero' },
      message: 'No alt.',
    });
    const report: ScanResult = {
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0.1.0' },
      startedAt: 'a',
      finishedAt: 'b',
      targets: [],
      pages: [],
      findings: [f],
      errors: [],
      summary: summarize([f]),
    };
    const file = join(mkdtempSync(join(tmpdir(), 'a11y-baseline-')), 'report.json');
    writeFileSync(file, JSON.stringify(report));
    expect(readBaseline(file)).toEqual(new Set([f.id]));
  });

  it('says which baseline file is missing', () => {
    expect(() => readBaseline('/nonexistent/a11y-baseline.json')).toThrow(
      'Clear A11Y baseline not found: /nonexistent/a11y-baseline.json',
    );
  });
});

describe('payloadArtifactSink', () => {
  it('keeps crops under report-relative paths with a content hash', async () => {
    const files: Record<string, string> = {};
    const path = await payloadArtifactSink(files).save('static/image alt', new Uint8Array([1, 2]));
    expect(path).toMatch(/^artifacts\/static-image-alt-[0-9a-f]{8}\.png$/);
    expect(files[path]).toBe('AQI=');
  });
});
