import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFinding, summarize, type ScanResult } from '@clear-a11y/core';
import type { PageLink } from '@clear-a11y/crawler';
import type { PageControlNames, PageLinksView } from '@clear-a11y/runner';
import {
  payloadArtifactSink,
  readBaseline,
  recordControlNames,
  recordPageLinks,
} from './session.js';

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

describe('recordPageLinks (2.4.2, #203 lead 2)', () => {
  const links: PageLink[] = [{ href: 'http://a/returns', text: 'Returns and refunds' }];
  const at = (url: string) => ({ url: () => url });

  it('reads the links of each page once, whatever its query or fragment', async () => {
    const log = new Map<string, PageLinksView>();
    const read = vi.fn(async () => links);
    await recordPageLinks(log, at('http://a/help/'), 'http://a/help/', () => true, read);
    await recordPageLinks(log, at('http://a/help#faq'), 'http://a/help#faq', () => true, read);
    await recordPageLinks(log, at('http://a/help?x=1'), 'http://a/help?x=1', () => true, read);
    expect(read).toHaveBeenCalledTimes(1);
    expect([...log.values()]).toEqual([{ url: 'http://a/help/', links }]);
  });

  it('drops a read the test overtook: a navigation, a route change or a failed read', async () => {
    const log = new Map<string, PageLinksView>();
    const read = async () => links;
    await recordPageLinks(log, at('http://a/help'), 'http://a/help', () => false, read);
    await recordPageLinks(log, at('http://a/settings'), 'http://a/help', () => true, read);
    await recordPageLinks(
      log,
      at('http://a/help'),
      'http://a/help',
      () => true,
      async () => {
        throw new Error('Execution context was destroyed');
      },
    );
    expect(log.size).toBe(0);
  });
});

describe('recordControlNames (2.4.1, #206)', () => {
  it('keeps the first names read for each page, whatever its query or fragment', () => {
    const log = new Map<string, PageControlNames>();
    const first = { url: 'http://a/help/', names: ['shoes', 'clothing', 'sale'] };
    recordControlNames(log, [first]);
    recordControlNames(log, [{ url: 'http://a/help#faq', names: ['other'] }]);
    recordControlNames(log, [{ url: 'http://a/help?x=1', names: ['other'] }]);
    recordControlNames(log, [{ url: 'http://a/blog', names: ['blog'] }]);
    expect([...log.values()]).toEqual([first, { url: 'http://a/blog', names: ['blog'] }]);
  });

  it('records nothing for a scan that read no names (no interactive keyboard scan)', () => {
    const log = new Map<string, PageControlNames>();
    recordControlNames(log, undefined);
    recordControlNames(log, []);
    expect(log.size).toBe(0);
  });
});
