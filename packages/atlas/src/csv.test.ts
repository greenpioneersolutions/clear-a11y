import { describe, expect, it } from 'vitest';
import { findingHitsToCsv, pageHitsToCsv, toCsv } from './csv.js';
import type { FindingHit, PageHit } from './search.js';

describe('CSV export', () => {
  it('writes a header row and CRLF line ends', () => {
    expect(toCsv(['a', 'b'], [['1', 2]])).toBe('a,b\r\n1,2\r\n');
    expect(toCsv(['a'], [])).toBe('a\r\n');
  });

  it('quotes cells with commas, quotes and line breaks (RFC 4180)', () => {
    expect(toCsv(['x'], [['a,b'], ['say "hi"'], ['two\nlines'], ['cr\rhere']])).toBe(
      'x\r\n"a,b"\r\n"say ""hi"""\r\n"two\nlines"\r\n"cr\rhere"\r\n',
    );
  });

  it('writes empty, boolean and number cells', () => {
    expect(toCsv(['a', 'b', 'c', 'd', 'e'], [[undefined, true, false, 0, Number.NaN]])).toBe(
      'a,b,c,d,e\r\n,yes,no,0,\r\n',
    );
  });

  it('keeps text cells from running as spreadsheet formulas', () => {
    const rows = ['=HYPERLINK("http://x")', '+1', '-2', '@SUM(A1)', '\tTab', '\rCR', 'a=b'].map(
      (v) => [v],
    );
    expect(toCsv(['x'], rows)).toBe(
      [
        'x',
        `"'=HYPERLINK(""http://x"")"`,
        "'+1",
        "'-2",
        "'@SUM(A1)",
        "'\tTab",
        `"'\rCR"`,
        'a=b',
        '',
      ].join('\r\n'),
    );
    // Numbers are data, not text: a count is never guarded.
    expect(toCsv(['n'], [[-1]])).toBe('n\r\n-1\r\n');
  });

  it('exports finding hits', () => {
    const hit: FindingHit = {
      url: 'https://example.com/',
      site: 'https://example.com',
      viewport: 'desktop',
      state: 'default',
      findingId: 'f1',
      ruleId: 'static/image-alt',
      tier: 'violation',
      wcag: ['1.1.1', '4.1.2'],
      status: 'fixed',
      message: '=cmd|" /C calc"!A0, says the page',
      selector: 'img',
      lastSeenAt: '2027-01-01T10:00:00.000Z',
      fixedInScan: 's2',
    };
    const open: FindingHit = { ...hit, findingId: 'f2', status: 'open' };
    delete open.fixedInScan;
    const csv = findingHitsToCsv([hit, open]);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(
      'URL,Site,Viewport,State,Tier,Status,Rule,WCAG,Message,Selector,Finding id,Last seen,Fixed in scan',
    );
    expect(lines[1]).toBe(
      `https://example.com/,https://example.com,desktop,default,violation,fixed,static/image-alt,1.1.1 4.1.2,"'=cmd|"" /C calc""!A0, says the page",img,f1,2027-01-01T10:00:00.000Z,s2`,
    );
    expect(lines[2]?.endsWith(',f2,2027-01-01T10:00:00.000Z,')).toBe(true);
    expect(lines).toHaveLength(4);
    expect(lines[3]).toBe('');
  });

  it('exports page hits', () => {
    const page: PageHit = {
      url: 'https://example.com/about',
      site: 'https://example.com',
      neverScanned: true,
      open: { violation: 0, likely: 0, needsReview: 0 },
      notRechecked: 0,
    };
    const scanned: PageHit = {
      url: 'https://example.com/',
      site: 'https://example.com',
      lastScanned: '2027-01-01T10:00:00.000Z',
      neverScanned: false,
      open: { violation: 2, likely: 1, needsReview: 3 },
      notRechecked: 4,
    };
    expect(pageHitsToCsv([scanned, page])).toBe(
      'URL,Site,Last scanned,Never scanned,Open violations,Open likely,Open needs review,Not re-checked\r\n' +
        'https://example.com/,https://example.com,2027-01-01T10:00:00.000Z,no,2,1,3,4\r\n' +
        'https://example.com/about,https://example.com,,yes,0,0,0,0\r\n',
    );
  });
});
