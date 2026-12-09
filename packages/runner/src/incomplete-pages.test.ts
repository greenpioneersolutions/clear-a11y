import type { IncompletePage } from '@clear-a11y/core';
import { incompletePagesField, orderIncompletePages } from './incomplete-pages.js';
import { collectScan, toScanResult, type Scanner } from './scan.js';

const entry = (url: string, engine: string, state = 'default'): IncompletePage => ({
  url,
  state,
  viewport: 'desktop',
  engine,
  reason: 'time-budget',
});

describe('orderIncompletePages', () => {
  it('keeps one entry per url, state, viewport and engine, sorted by them', () => {
    expect(
      orderIncompletePages([
        entry('https://a.test/b', 'engine-widgets'),
        entry('https://a.test/a', 'engine-widgets'),
        entry('https://a.test/a', 'engine-at'),
        entry('https://a.test/a', 'engine-at'),
        entry('https://a.test/a', 'engine-at', 'dialog:open#x'),
      ]),
    ).toEqual([
      entry('https://a.test/a', 'engine-at'),
      entry('https://a.test/a', 'engine-widgets'),
      entry('https://a.test/a', 'engine-at', 'dialog:open#x'),
      entry('https://a.test/b', 'engine-widgets'),
    ]);
  });
});

describe('incompletePagesField', () => {
  it('gives a field only when there is something to report', () => {
    expect(incompletePagesField(undefined)).toEqual({});
    expect(incompletePagesField([])).toEqual({});
    expect(
      incompletePagesField([
        entry('https://a.test/b', 'engine-at'),
        entry('https://a.test/a', 'engine-at'),
      ]),
    ).toEqual({
      incompletePages: [
        entry('https://a.test/a', 'engine-at'),
        entry('https://a.test/b', 'engine-at'),
      ],
    });
  });
});

describe('collectScan and toScanResult', () => {
  const scanner = (perUrl: Record<string, IncompletePage[]>): Scanner =>
    ({
      engines: [],
      scanUrl: async (url: string) => ({
        findings: [],
        pages: [{ url, viewport: 'desktop', states: ['default'] }],
        errors: [],
        passes: [],
        ...(perUrl[url] ? { incompletePages: perUrl[url] } : {}),
      }),
    }) as unknown as Scanner;

  it('collect every page view cut short, deduped and sorted, onto the result', async () => {
    const collected = await collectScan(
      scanner({
        'https://a.test/b': [entry('https://a.test/b', 'engine-at')],
        'https://a.test/a': [
          entry('https://a.test/a', 'engine-widgets'),
          entry('https://a.test/a', 'engine-widgets'),
        ],
      }),
      ['https://a.test/b', 'https://a.test/a'],
    );
    const expected = [
      entry('https://a.test/a', 'engine-widgets'),
      entry('https://a.test/b', 'engine-at'),
    ];
    expect(collected.incompletePages).toEqual(expected);
    expect(toScanResult(collected, { startedAt: 'now', targets: [] }).incompletePages).toEqual(
      expected,
    );
  });

  it('leave the field out when no engine was cut short', async () => {
    const collected = await collectScan(scanner({}), ['https://a.test/']);
    expect(collected).not.toHaveProperty('incompletePages');
    expect(toScanResult(collected, { startedAt: 'now', targets: [] })).not.toHaveProperty(
      'incompletePages',
    );
  });
});
