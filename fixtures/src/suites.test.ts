import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expectedDir, siteDir, suitesDir } from './index.js';

/**
 * Criterion suites (fixtures/suites/<id>.json, #194) list fixture pages that `bench:run --
 * --suite=<id>` scans with several tools and scores on one criterion. The expected results are the
 * pages' entries in fixtures/expected, so every listed page needs a page file and an expected entry,
 * and a barrier page needs an expected issue on the suite's criterion.
 */

interface SuiteFile {
  id: string;
  criterion: string;
  groups: Record<string, string>;
  pages: Array<{ page: string; group: string; pattern: string }>;
}
interface ExpectedFile {
  page: string;
  correctPattern: boolean;
  issues: Array<{ id: string; wcag: string[] }>;
}

const suites = readdirSync(suitesDir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({
    file: f,
    data: JSON.parse(readFileSync(join(suitesDir, f), 'utf-8')) as SuiteFile,
  }));

const expectedFor = (page: string): ExpectedFile | undefined => {
  const file = join(expectedDir, page.replace(/\.html$/, '.json'));
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf-8')) as ExpectedFile) : undefined;
};

describe('criterion suites', () => {
  it('has the non-text contrast suite', () => {
    expect(suites.map((s) => s.file)).toContain('non-text-contrast.json');
  });

  for (const { file, data } of suites) {
    describe(file, () => {
      it('is named after its file and scores one success criterion', () => {
        expect(`${data.id}.json`).toBe(file);
        expect(data.criterion).toMatch(/^[1-4]\.[0-9]{1,2}\.[0-9]{1,2}$/);
      });

      it('lists each page once, in a known group, with a pattern', () => {
        const pages = data.pages.map((p) => p.page);
        expect(new Set(pages).size).toBe(pages.length);
        for (const p of data.pages) {
          expect(Object.keys(data.groups), p.page).toContain(p.group);
          expect(p.pattern.trim(), p.page).not.toBe('');
        }
      });

      it('lists pages that exist, with expected entries, and barriers on the criterion', () => {
        for (const p of data.pages) {
          expect(existsSync(join(siteDir, p.page)), `${p.page} in fixtures/site`).toBe(true);
          const expected = expectedFor(p.page);
          expect(expected, `${p.page} in fixtures/expected`).toBeDefined();
          if (expected && !expected.correctPattern) {
            expect(
              expected.issues.some((i) => i.wcag.includes(data.criterion)),
              `${p.page} has an expected issue on ${data.criterion}`,
            ).toBe(true);
          }
        }
      });

      it('has at least one barrier page and one correct-pattern page in every group', () => {
        for (const group of Object.keys(data.groups)) {
          const kinds = data.pages
            .filter((p) => p.group === group)
            .map((p) => expectedFor(p.page)?.correctPattern);
          expect(kinds, `${group}: a barrier page`).toContain(false);
          expect(kinds, `${group}: a correct-pattern page`).toContain(true);
        }
      });
    });
  }
});
