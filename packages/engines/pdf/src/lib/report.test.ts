import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseVeraPdfReport, pdfPageOf } from './report.js';

const recorded = (name: string) =>
  readFileSync(join(import.meta.dirname, '..', '..', 'test', 'recorded', name), 'utf-8');

describe('parseVeraPdfReport', () => {
  it('reads one result per file from a real veraPDF 1.30 report', () => {
    const results = parseVeraPdfReport(recorded('ua1-fixtures.json'));
    expect(results.map((r) => [r.file, r.compliant])).toEqual([
      ['barriers.pdf', false],
      ['accessible.pdf', true],
    ]);
    expect(results[1]?.failures).toEqual([]);
    expect(results[0]?.profile).toMatch(/PDF\/UA-1/);
  });

  it('lists every failed rule with its clause, test number and check contexts', () => {
    const [barriers] = parseVeraPdfReport(recorded('ua1-fixtures.json'));
    const rules = barriers?.failures.map((f) => `${f.clause}-${f.testNumber}`).sort();
    expect(rules).toEqual(
      [
        '7.1-10',
        '7.1-3',
        '7.1-9',
        '7.18.1-2',
        '7.18.3-1',
        '7.18.5-2',
        '7.2-3',
        '7.2-34',
        '7.2-9',
        '7.3-1',
      ].sort(),
    );
    const lang = barriers?.failures.find((f) => f.clause === '7.2' && f.testNumber === 34);
    expect(lang?.specification).toBe('ISO 14289-1:2014');
    expect(lang?.failedChecks).toBe(7);
    expect(lang?.checks).toHaveLength(7);
    expect(lang?.checks[0]?.context).toMatch(/^root\/document\[0\]\/pages\[0\]/);
  });

  it('reports a file veraPDF could not parse as an error, not as failures', () => {
    const [broken] = parseVeraPdfReport(recorded('ua1-broken.json'));
    expect(broken).toMatchObject({ file: 'broken.pdf', compliant: false, failures: [] });
    expect(broken?.error).toMatch(/Couldn't parse stream/);
  });

  it('reads the WCAG 2.2 machine profile report', () => {
    const [barriers] = parseVeraPdfReport(recorded('wcag-machine-barriers.json'));
    expect(barriers?.profile).toMatch(/WCAG 2\.2/);
    expect(barriers?.failures.some((f) => f.clause === '7.3')).toBe(true);
  });

  it('accepts the older single-object validationResult', () => {
    const text = JSON.stringify({
      report: {
        jobs: [
          {
            itemDetails: { name: 'a.pdf' },
            validationResult: {
              compliant: false,
              details: {
                ruleSummaries: [
                  {
                    specification: 'ISO 14289-1:2014',
                    clause: '7.3',
                    testNumber: 1,
                    status: 'failed',
                    description: 'Figure tags shall include an alternative representation',
                    object: 'SEFigure',
                    checks: [{ status: 'failed', context: 'root/x' }],
                  },
                ],
              },
            },
          },
        ],
      },
    });
    const [a] = parseVeraPdfReport(text);
    expect(a?.failures).toHaveLength(1);
    expect(a?.failures[0]?.failedChecks).toBe(1);
  });

  it('ignores passed rules and passed checks', () => {
    const text = JSON.stringify({
      report: {
        jobs: [
          {
            itemDetails: { name: 'a.pdf' },
            validationResult: [
              {
                compliant: true,
                details: {
                  ruleSummaries: [{ clause: '7.3', testNumber: 1, status: 'passed', checks: [] }],
                },
              },
            ],
          },
        ],
      },
    });
    expect(parseVeraPdfReport(text)[0]?.failures).toEqual([]);
  });

  it('throws on output that is not a veraPDF report', () => {
    expect(() => parseVeraPdfReport('Error: Unable to access jarfile')).toThrow(
      /did not return a JSON report/,
    );
    expect(() => parseVeraPdfReport('{"x":1}')).toThrow(/without report.jobs/);
  });
});

describe('pdfPageOf', () => {
  it('turns veraPDF 0-based page indexes into page numbers', () => {
    expect(pdfPageOf('root/document[0]/pages[0](8 0 obj PDPage)/annots[0]')).toBe(1);
    expect(pdfPageOf('root/document[0]/pages[11](9 0 obj PDPage)/contentStream[0]')).toBe(12);
  });

  it('has no page for the structure tree, metadata or the catalog', () => {
    expect(pdfPageOf('root/document[0]/StructTreeRoot[0](6 0 obj PDStructTreeRoot)/K[0]')).toBe(
      undefined,
    );
    expect(pdfPageOf('root/document[0]/metadata[0](5 0 obj PDMetadata)')).toBe(undefined);
    expect(pdfPageOf('root')).toBe(undefined);
  });
});
