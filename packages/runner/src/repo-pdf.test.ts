import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { silentLogger, type Engine } from '@clear-a11y/browser';
import { resolveConfig, type ScannedPage } from '@clear-a11y/core';
import type { PdfValidator } from '@clear-a11y/engine-pdf';
import { scanRepoPdfs } from './repo-pdf.js';
import { takeDocuments } from './run-engine.js';

const figureWithoutAlt = (file: string) => ({
  file,
  compliant: false,
  failures: [
    {
      specification: 'ISO 14289-1:2014',
      clause: '7.3',
      testNumber: 1,
      description: 'Figure tags shall include an alternative representation or replacement text',
      object: 'SEFigure',
      tags: [],
      failedChecks: 1,
      checks: [{ context: 'root/document[0]/StructTreeRoot[0]/K[0](7 0 obj SEFigure Figure)' }],
    },
  ],
});

describe('scanRepoPdfs', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'clear-a11y-repo-pdf-'));
    await mkdir(join(root, 'docs'));
    await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true });
    await writeFile(join(root, 'docs', 'guide.pdf'), '%PDF-1.7');
    await writeFile(join(root, 'docs', 'notes.md'), '# notes');
    await writeFile(join(root, 'node_modules', 'pkg', 'vendor.pdf'), '%PDF-1.7');
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  const config = resolveConfig({ engines: { pdf: true } });

  it('validates the PDFs in the repo and reports them at their file', async () => {
    const validated: string[][] = [];
    const validator: PdfValidator = {
      available: async () => ({ ok: true, version: '1.30.4' }),
      validate: async (files) => {
        validated.push([...files]);
        return files.map(figureWithoutAlt);
      },
    };
    const result = await scanRepoPdfs(root, config, { exclude: [] }, silentLogger, validator);
    expect(validated).toEqual([[join(root, 'docs', 'guide.pdf')]]);
    expect(result.notices).toEqual([]);
    expect(result.pages).toEqual([
      { url: 'repo:docs/guide.pdf', viewport: 'none', states: ['document'] },
    ]);
    expect(result.incomplete).toBe(false);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      ruleId: 'pdf/figure-alt',
      tier: 'violation',
      page: { url: 'repo:docs/guide.pdf', state: 'document', viewport: 'none' },
      source: { file: 'docs/guide.pdf', line: 1 },
    });
  });

  it('skips with one notice when veraPDF is missing', async () => {
    const validator: PdfValidator = {
      available: async () => ({ ok: false, reason: 'veraPDF not found ("verapdf")' }),
      validate: async () => {
        throw new Error('must not validate');
      },
    };
    const result = await scanRepoPdfs(root, config, { exclude: [] }, silentLogger, validator);
    expect(result).toEqual({
      findings: [],
      pages: [],
      notices: ['PDF checks skipped: veraPDF not found ("verapdf").'],
      incomplete: true,
    });
  });

  it('records a document error, and finishes, when veraPDF fails', async () => {
    const validator: PdfValidator = {
      available: async () => ({ ok: true, version: '1.30.4' }),
      validate: async () => {
        throw new Error('veraPDF took longer than 10 ms');
      },
    };
    const result = await scanRepoPdfs(root, config, { exclude: [] }, silentLogger, validator);
    expect(result.findings).toEqual([]);
    expect(result.pages).toEqual([
      {
        url: 'repo:docs/guide.pdf',
        viewport: 'none',
        states: ['document'],
        error: 'not checked: veraPDF took longer than 10 ms',
      },
    ]);
    expect(result.incomplete).toBe(true);
  });

  it('is incomplete when pdf.maxDocuments leaves PDFs unchecked', async () => {
    await writeFile(join(root, 'docs', 'more.pdf'), '%PDF-1.7');
    const validator: PdfValidator = {
      available: async () => ({ ok: true, version: '1.30.4' }),
      validate: async (files) => files.map((file) => ({ file, compliant: true, failures: [] })),
    };
    const capped = resolveConfig({ engines: { pdf: true }, pdf: { maxDocuments: 1 } });
    const result = await scanRepoPdfs(root, capped, { exclude: [] }, silentLogger, validator);
    expect(result.pages).toHaveLength(1);
    expect(result.notices).toEqual(['Only the first 1 PDFs were checked (pdf.maxDocuments).']);
    expect(result.incomplete).toBe(true);
  });

  it('is incomplete when a PDF is larger than pdf.maxBytes, even with no other PDF', async () => {
    const validate = vi.fn();
    const small = resolveConfig({ engines: { pdf: true }, pdf: { maxBytes: 4 } });
    const result = await scanRepoPdfs(root, small, { exclude: [] }, silentLogger, {
      available: async () => ({ ok: true, version: '1.30.4' }),
      validate,
    });
    expect(validate).not.toHaveBeenCalled();
    expect(result.notices).toEqual([
      '1 PDF(s) larger than pdf.maxBytes were not checked: docs/guide.pdf.',
    ]);
    expect(result.incomplete).toBe(true);
  });

  it('does nothing in a repo without PDFs', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'clear-a11y-repo-nopdf-'));
    try {
      const available = vi.fn();
      const result = await scanRepoPdfs(empty, config, { exclude: [] }, silentLogger, {
        available,
        validate: vi.fn(),
      });
      expect(result).toEqual({ findings: [], pages: [], notices: [], incomplete: false });
      expect(available).not.toHaveBeenCalled();
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });
});

describe('takeDocuments', () => {
  it('collects the documents engines checked, once per URL', () => {
    const doc = (url: string): ScannedPage => ({ url, viewport: 'none', states: ['document'] });
    const engines: Engine[] = [
      { name: 'a', run: async () => [], takeDocuments: () => [doc('x.pdf'), doc('y.pdf')] },
      { name: 'b', run: async () => [] },
      { name: 'c', run: async () => [], takeDocuments: () => [doc('x.pdf')] },
    ];
    expect(takeDocuments(engines).map((d) => d.url)).toEqual(['x.pdf', 'y.pdf']);
  });
});
