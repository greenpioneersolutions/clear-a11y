import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { seededExpectedFiles } from '@clear-a11y/test-utils';
import { atFixtures } from './at-fixtures.js';

const expectedDir = join(import.meta.dirname, '../../../../fixtures/expected');

/**
 * Scans every seeded fixture page whose position in the expected list leaves `part` when divided
 * by `parts`, and asserts no finding on correct-pattern pages and no violation that matches no
 * expected issue elsewhere. The pages are split over several files (every-page-1, every-page-2) so
 * `vitest --shard` can run them on different CI runners; together they cover every page.
 */
export function everyPage(part: number, parts: number): void {
  const { scan } = atFixtures();
  const all = seededExpectedFiles().map(
    (f) => JSON.parse(readFileSync(f, 'utf-8')) as { page: string; correctPattern: boolean },
  );

  // One test per page: a single sweep over every fixture page outgrew any sensible timeout, and a
  // failure now names the page.
  describe(`reports nothing on any correct-pattern page and no stray violations elsewhere (${part + 1}/${parts})`, () => {
    const pages = all.filter((_, i) => i % parts === part);

    it('covers the fixture site', () => {
      expect(all.length).toBeGreaterThan(20);
      expect(pages.length).toBeGreaterThan(10);
    });

    it.each(pages.map((p): [string, boolean] => [p.page, p.correctPattern]))(
      '%s',
      async (page, correctPattern) => {
        const findings = await scan(page);
        const flagged = correctPattern ? findings : findings.filter((f) => f.tier === 'violation');
        const expected = correctPattern
          ? []
          : (JSON.parse(readFileSync(join(expectedDir, page.replace(/\.html$/, '.json')), 'utf-8'))
              .issues as Array<{ selector: string; wcag: string[] }>);
        const problems = flagged
          .filter(
            (f) =>
              !expected.some(
                (i) =>
                  i.wcag.some((sc) => f.wcag.includes(sc)) &&
                  i.selector.split(' | ').some((s) => s === f.target.selector || s === '*'),
              ),
          )
          .map((f) => `${f.ruleId} [${f.tier}] on ${f.target.selector}`);
        // Name the findings in the message: vitest folds an array diff to `Array(n)`.
        expect(
          problems,
          `${page} (expected findings in ${relative(process.cwd(), expectedDir)}): unexpected ${problems.join('; ')}`,
        ).toEqual([]);
      },
      120_000,
    );
  });
}
