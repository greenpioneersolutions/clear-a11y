import {
  createFinding,
  diffScans,
  summarize,
  type Finding,
  type ScanResult,
} from '@clear-a11y/core';
import { renderWatchEvent } from './watch-output.js';

const BASE = 'http://localhost:3000/';
const now = () => new Date(2026, 11, 4, 9, 15, 30);
const f = (selector: string): Finding =>
  createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 1,
    engine: 'engine-static',
    page: { url: `${BASE}product` },
    target: { selector },
    message: 'Image has no text alternative.',
  });
const result = (findings: Finding[], error?: string): ScanResult => ({
  schemaVersion: 1,
  tool: { name: 'clear-a11y', version: '0' },
  startedAt: '2026-12-04T09:15:00.000Z',
  finishedAt: '2026-12-04T09:15:02.000Z',
  targets: [`${BASE}product`],
  pages: [
    {
      url: `${BASE}product`,
      viewport: 'desktop',
      states: ['default'],
      ...(error ? { error } : {}),
    },
  ],
  findings,
  errors: [],
  summary: summarize(findings),
});

describe('renderWatchEvent', () => {
  it('prints the change, the routes and a short diff with paths, not full URLs', () => {
    expect(
      renderWatchEvent(
        {
          type: 'scanning',
          files: ['src/Product.tsx'],
          urls: [`${BASE}product`],
          notes: [],
          unmapped: [],
        },
        BASE,
        { now },
      ),
    ).toBe('[09:15:30] src/Product.tsx changed -> scanning /product\n');

    const before = result([f('#hero'), f('#thumb')]);
    const after = result([f('#thumb'), f('#logo')]);
    const text = renderWatchEvent(
      {
        type: 'scanned',
        files: ['src/Product.tsx'],
        urls: [`${BASE}product`],
        firstScan: [],
        result: after,
        diff: diffScans(before, after),
        state: after,
        durationMs: 2140,
      },
      BASE,
      { now },
    );
    expect(text).toContain('[09:15:30] Scanned /product in 2.1s\n1 new, 1 fixed, 1 recurring');
    expect(text).toContain('+ violation    static/image-alt  #logo');
    expect(text).toContain('- violation    static/image-alt  #hero');
  });

  it('says when a page did not load', () => {
    const r = result([], 'net::ERR_CONNECTION_REFUSED');
    const text = renderWatchEvent(
      {
        type: 'scanned',
        files: ['src/Product.tsx'],
        urls: [`${BASE}product`],
        firstScan: [],
        result: r,
        diff: diffScans(result([f('#hero')]), r),
        state: r,
        durationMs: 300,
      },
      BASE,
      { now },
    );
    expect(text).toContain('! /product did not load: net::ERR_CONNECTION_REFUSED');
    expect(text).toContain('1 earlier finding(s) not re-checked');
  });
});
