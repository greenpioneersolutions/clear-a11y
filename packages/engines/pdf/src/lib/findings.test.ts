import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FindingSchema } from '@clear-a11y/core';
import { PDF_STATE, PDF_VIEWPORT, toPdfFindings } from './findings.js';
import { parseVeraPdfReport, type PdfValidation } from './report.js';

const recorded = (name: string) =>
  readFileSync(join(import.meta.dirname, '..', '..', 'test', 'recorded', name), 'utf-8');
const [barriers, accessible] = parseVeraPdfReport(recorded('ua1-fixtures.json')) as [
  PdfValidation,
  PdfValidation,
];
const URL = 'http://127.0.0.1:4173/pdf/barriers.pdf';

describe('toPdfFindings', () => {
  const { findings, unmapped } = toPdfFindings(barriers, {
    url: URL,
    linkedFrom: 'http://127.0.0.1:4173/pdf/reports.html',
  });
  const summary = findings.map((f) => `${f.ruleId} ${f.target.selector} ${f.tier}`);

  it('groups veraPDF failures into one finding per rule and PDF page', () => {
    expect(summary).toEqual([
      'pdf/document-title document likely',
      'pdf/figure-alt document violation',
      'pdf/table-structure document likely',
      'pdf/language page 1 likely',
      'pdf/link page 1 likely',
      'pdf/tab-order page 1 likely',
      'pdf/language page 2 likely',
      'pdf/untagged page 2 likely',
    ]);
    expect(unmapped).toEqual([]);
  });

  it('reports on the PDF itself, so a PDF linked from many pages is one finding', () => {
    for (const f of findings) {
      expect(FindingSchema.parse(f)).toEqual(f);
      expect(f.page).toEqual({ url: URL, state: PDF_STATE, viewport: PDF_VIEWPORT });
      expect(f.engine).toBe('engine-pdf');
      expect(f.target.name).toBe('barriers.pdf');
    }
    const again = toPdfFindings(barriers, { url: URL, linkedFrom: 'http://127.0.0.1:4173/other' });
    expect(again.findings.map((f) => f.id)).toEqual(findings.map((f) => f.id));
  });

  it('keeps the PDF, page, linking page and veraPDF rules as evidence', () => {
    const link = findings.find((f) => f.ruleId === 'pdf/link');
    expect(link?.wcag).toEqual(['2.4.4', '4.1.2']);
    expect(link?.evidence.data).toMatchObject({
      pdf: URL,
      pdfPage: 1,
      linkedFrom: 'http://127.0.0.1:4173/pdf/reports.html',
      verapdf: expect.arrayContaining([
        expect.objectContaining({ rule: '7.18.5-2', specification: 'ISO 14289-1:2014', failed: 1 }),
        expect.objectContaining({ rule: '7.18.1-2' }),
      ]),
    });
    expect(link?.message).toMatch(
      /^PDF link is not tagged or has no description \(barriers\.pdf, page 1\): .+\. veraPDF rules 7\.18\.5-2, 7\.18\.1-2 failed 2 times\.$/,
    );
    expect(link?.fix).toMatch(/Link tag/);
  });

  it('splits a rule that failed on several pages', () => {
    const lang = findings.filter((f) => f.ruleId === 'pdf/language');
    expect(
      lang.map((f) => (f.evidence.data as { verapdf: { failed: number }[] }).verapdf[0]?.failed),
    ).toEqual([3, 4]);
  });

  it('only the figure without alt text is a violation', () => {
    expect(findings.filter((f) => f.tier === 'violation').map((f) => f.ruleId)).toEqual([
      'pdf/figure-alt',
    ]);
    expect(findings.find((f) => f.ruleId === 'pdf/figure-alt')?.confidence).toBe(0.95);
  });

  it('reports nothing for a compliant PDF', () => {
    expect(toPdfFindings(accessible, { url: 'x.pdf' })).toEqual({ findings: [], unmapped: [] });
  });

  it('counts failures with no WCAG mapping instead of reporting them', () => {
    const fonts: PdfValidation = {
      file: 'a.pdf',
      compliant: false,
      failures: [
        {
          specification: 'ISO 14289-1:2014',
          clause: '7.21.4.1',
          testNumber: 1,
          description: 'The font programs for all fonts used shall be embedded',
          object: 'PDFont',
          tags: [],
          failedChecks: 2,
          checks: [],
        },
      ],
    };
    expect(toPdfFindings(fonts, { url: 'repo:docs/a.pdf' })).toEqual({
      findings: [],
      unmapped: ['7.21.4.1-1'],
    });
  });

  it('sets the source location for repo PDFs', () => {
    const repo = toPdfFindings(barriers, {
      url: 'repo:docs/guide.pdf',
      source: { file: 'docs/guide.pdf', line: 1 },
    });
    expect(repo.findings[0]?.source).toEqual({ file: 'docs/guide.pdf', line: 1 });
    expect(repo.findings[0]?.target.name).toBe('guide.pdf');
  });
});
