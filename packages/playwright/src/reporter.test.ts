import { createFinding } from '@clear-a11y/core';
import { emptyPayload, mergePayloads } from './merge.js';
import { readPayload, toScanResult } from './reporter.js';

describe('readPayload', () => {
  it('reads clear-a11y-scan attachments and ignores everything else', async () => {
    const body = Buffer.from(JSON.stringify(emptyPayload()));
    expect(
      await readPayload({ name: 'clear-a11y-scan', contentType: 'application/json', body }),
    ).toEqual(emptyPayload());
    expect(
      await readPayload({ name: 'screenshot', contentType: 'image/png', body }),
    ).toBeUndefined();
  });

  it('skips payloads from another version of the fixture', async () => {
    const body = Buffer.from(JSON.stringify({ ...emptyPayload(), version: 99 }));
    expect(
      await readPayload({ name: 'clear-a11y-scan', contentType: 'application/json', body }),
    ).toBeUndefined();
  });
});

describe('toScanResult', () => {
  it('builds a canonical ScanResult with targets and a summary', () => {
    const f = createFinding({
      ruleId: 'static/button-name',
      wcag: ['4.1.2'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-static',
      page: { url: 'http://a/x', state: 'default', viewport: 'd' },
      target: { selector: '#b' },
      message: 'Button has no name.',
    });
    const merged = mergePayloads([
      {
        ...emptyPayload(),
        findings: [f],
        pages: [{ url: 'http://a/x', viewport: 'd', states: ['default'] }],
      },
    ]);
    const result = toScanResult(merged, { startedAt: '2026-12-05T00:00:00.000Z' });
    expect(result).toMatchObject({
      schemaVersion: 1,
      tool: { name: 'clear-a11y' },
      targets: ['http://a/x'],
      summary: { total: 1, byTier: { violation: 1, likely: 0, 'needs-review': 0 } },
      resolved: [],
    });
    expect(result.checked).toBeUndefined();
  });
});
