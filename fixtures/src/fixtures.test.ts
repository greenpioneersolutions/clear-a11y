import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ExpectedPageSchema, getSuccessCriterion, LAYERS, RECALL_KINDS } from '@clear-a11y/core';
import {
  expectedDir,
  expectedFlashDir,
  expectedOcrDir,
  expectedPdfDir,
  externalExpectedDir,
  siteDir,
} from './index.js';

/** The 1.3.2 techniques the benchmark splits recall by (TECHNIQUES_132 in tools/bench). */
const TECHNIQUES_132 = ['F1', 'F32', 'F33', 'F34', 'F49', 'H34', 'H56'];

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );

// expected/external/ holds the external suites (external.test.ts); the seeded suite never reads it.
const expectedFiles = walk(expectedDir).filter(
  (f) => f.endsWith('.json') && !f.startsWith(externalExpectedDir),
);
// _assets/ holds files pages link to (images, media, a transcript page), not pages of their own.
const pages = walk(siteDir).filter(
  (f) => f.endsWith('.html') && !relative(siteDir, f).startsWith('_assets/'),
);

/**
 * Barrier pages that only an option that is off by default can find. The benchmark scans with the
 * default config and has no per-page config, so these have no expected file (they would be a
 * guaranteed miss) and are covered by their engine's integration tests instead. Add an expected
 * file when the option is turned on by default.
 *
 * - visual/target-size-phone-toolbar.html: `visual.targetSizeNarrow` (#207 item 4).
 * - visual/contrast-dark-scheme.html: `colorSchemes: ["light", "dark"]` (#504); its barriers are
 *   in the dark palette only. Its correct pattern (contrast-dark-scheme-ok.html) is scored.
 * - visual/flash-threshold.html: `visual.flash` (#176). The benchmark scores it in its own flash
 *   section, from fixtures/expected-flash/. Its correct pattern is scored in both.
 * - ocr/image-text-not-in-alt.html: `engines.ocr` and the optional engine-ocr package (#174). The
 *   seeded benchmark scores it in its OCR section instead, from expected-ocr/ (below). Its correct
 *   pattern (ocr/ok.html) is scored in both.
 */
const NOT_SCORED = [
  'visual/target-size-phone-toolbar.html',
  'visual/contrast-dark-scheme.html',
  'visual/flash-threshold.html',
  'ocr/image-text-not-in-alt.html',
];

describe('fixtures', () => {
  it.each(expectedFiles.map((f) => [relative(expectedDir, f), f]))(
    '%s is valid and points at a page',
    (_name, file) => {
      const page = ExpectedPageSchema.parse(JSON.parse(readFileSync(file, 'utf-8')));
      expect(relative(expectedDir, file).replace(/\.json$/, '.html')).toBe(page.page);
      expect(existsSync(join(siteDir, page.page))).toBe(true);
      if (page.correctPattern) expect(page.issues).toEqual([]);
      else expect(page.issues.length).toBeGreaterThan(0);
      for (const issue of page.issues) {
        expect(issue.selector).not.toBe('TODO');
        expect(LAYERS as readonly string[]).toContain(issue.layer);
        for (const sc of issue.wcag)
          expect(getSuccessCriterion(sc), `${issue.id}: unknown SC ${sc}`).toBeDefined();
        // Split recall (#204, #208): an issue of a criterion in RECALL_KINDS names its kind.
        const kinds = (RECALL_KINDS as Record<string, Record<string, string>>)[issue.wcag[0] ?? ''];
        if (kinds || issue.kind)
          expect(Object.keys(kinds ?? {}), `${issue.id}: kind "${issue.kind}"`).toContain(
            issue.kind,
          );
      }
      expect(page.group, `${page.page}: seeded pages have no group`).toBeUndefined();
      // 1.3.2 technique tags (#562): optional, read by the benchmark's per-technique table only.
      const raw = JSON.parse(readFileSync(file, 'utf-8')) as {
        issues: Array<{ id: string; wcag: string[]; techniques?: unknown }>;
      };
      for (const issue of raw.issues) {
        if (issue.techniques === undefined) continue;
        expect(issue.wcag, `${issue.id}: techniques are for 1.3.2 issues`).toContain('1.3.2');
        expect(Array.isArray(issue.techniques) && issue.techniques.length > 0, issue.id).toBe(true);
        for (const t of issue.techniques as unknown[])
          expect(TECHNIQUES_132, `${issue.id}: technique "${String(t)}"`).toContain(t);
      }
    },
  );

  it('every page has an expected-findings file, except pages only an opt-in setting can find', () => {
    for (const page of pages) {
      if (NOT_SCORED.includes(relative(siteDir, page))) continue;
      expect(
        existsSync(join(expectedDir, relative(siteDir, page).replace(/\.html$/, '.json'))),
        page,
      ).toBe(true);
    }
  });

  it('every page declares a language and a title, except the missing-lang and page-titled barriers', () => {
    for (const page of pages) {
      const html = readFileSync(page, 'utf-8');
      if (!page.endsWith('wcag/2-4-2-page-titled.html'))
        expect(html, page).toMatch(/<title>[^<]+<\/title>/);
      // Any letters, digits and hyphens: "en", "en-GB" and "es-419" are language tags, and the
      // html-lang-valid barrier's "english" is meant to be checked by axe, not here. An xml:lang
      // may follow (the html-xml-lang-mismatch pages).
      if (!page.endsWith('missing-lang.html'))
        expect(html, page).toMatch(/<html lang="[A-Za-z0-9-]+"(?: xml:lang="[A-Za-z0-9-]+")?>/);
    }
  });

  it('every barrier area has a correct-pattern page', () => {
    const areas = new Set(
      pages
        .map((p) => relative(siteDir, p).split('/'))
        .filter((p) => p.length > 1)
        .map((p) => p[0]),
    );
    for (const area of areas)
      expect(existsSync(join(siteDir, area as string, 'ok.html')), area).toBe(true);
  });
});

describe('flash section (fixtures/expected-flash)', () => {
  const files = walk(expectedFlashDir).filter((f) => f.endsWith('.json'));

  it.each(files.map((f) => [relative(expectedFlashDir, f), f]))(
    '%s is valid and points at a page',
    (_name, file) => {
      const page = ExpectedPageSchema.parse(JSON.parse(readFileSync(file, 'utf-8')));
      expect(relative(expectedFlashDir, file).replace(/\.json$/, '.html')).toBe(page.page);
      expect(existsSync(join(siteDir, page.page))).toBe(true);
      if (page.correctPattern) {
        expect(page.issues).toEqual([]);
        // A correct pattern is scored by the site benchmark too.
        expect(existsSync(join(expectedDir, relative(expectedFlashDir, file)))).toBe(true);
      } else {
        // A barrier only `visual.flash` finds stays out of the site benchmark.
        expect(NOT_SCORED).toContain(page.page);
      }
      for (const issue of page.issues) {
        expect(issue.wcag).toContain('2.3.1');
        expect(issue.layer).toBe('visual');
      }
    },
  );

  it('has a seeded barrier and correct patterns', () => {
    expect(files.length).toBeGreaterThanOrEqual(2);
  });
});

describe('OCR expected findings (expected-ocr/)', () => {
  const files = walk(expectedOcrDir).filter((f) => f.endsWith('.json'));

  it('are valid, point at ocr/ pages, and cover every OCR page', () => {
    const scored = files.map((file) => {
      const page = ExpectedPageSchema.parse(JSON.parse(readFileSync(file, 'utf-8')));
      expect(relative(expectedOcrDir, file).replace(/\.json$/, '.html')).toBe(page.page);
      expect(page.page.startsWith('ocr/'), page.page).toBe(true);
      expect(existsSync(join(siteDir, page.page))).toBe(true);
      if (page.correctPattern) expect(page.issues).toEqual([]);
      else expect(page.issues.length).toBeGreaterThan(0);
      for (const issue of page.issues) {
        expect(issue.layer).toBe('ocr');
        expect(issue.id.startsWith(`${page.page.replace(/\.html$/, '')}#`), issue.id).toBe(true);
        for (const sc of issue.wcag) expect(getSuccessCriterion(sc)).toBeDefined();
      }
      return page.page;
    });
    const ocrPages = pages.map((p) => relative(siteDir, p)).filter((p) => p.startsWith('ocr/'));
    expect(scored.sort()).toEqual(ocrPages.sort());
  });
});

describe('fixture PDFs', () => {
  const pdfs = walk(siteDir).filter((f) => f.endsWith('.pdf'));
  const expected = readdirSync(expectedPdfDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({
      file: f,
      data: JSON.parse(readFileSync(join(expectedPdfDir, f), 'utf-8')) as {
        document: string;
        linkedFrom: string;
        correctPattern: boolean;
        issues: Array<{ id: string; page?: number; wcag: string[] }>;
      },
    }));

  it('are built from fixtures/scripts/build-pdfs.mjs and up to date', () => {
    const script = join(siteDir, '..', 'scripts', 'build-pdfs.mjs');
    const run = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf-8' });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
  });

  it('every PDF has expected findings, linked from a fixture page', () => {
    expect(expected.map((e) => e.data.document).sort()).toEqual(
      pdfs.map((p) => relative(siteDir, p)).sort(),
    );
    for (const { file, data } of expected) {
      expect(existsSync(join(siteDir, data.document)), file).toBe(true);
      const page = readFileSync(join(siteDir, data.linkedFrom), 'utf-8');
      const href = data.document.split('/').pop() as string;
      expect(page, `${data.linkedFrom} links ${href}`).toContain(`href="${href}`);
      if (data.correctPattern) expect(data.issues, file).toEqual([]);
      else expect(data.issues.length, file).toBeGreaterThan(0);
      for (const issue of data.issues)
        for (const sc of issue.wcag)
          expect(getSuccessCriterion(sc), `${issue.id}: unknown SC ${sc}`).toBeDefined();
    }
  });
});
