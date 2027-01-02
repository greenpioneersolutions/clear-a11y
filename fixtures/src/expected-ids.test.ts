import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  expectedDir,
  expectedFlashDir,
  expectedOcrDir,
  expectedPdfDir,
  externalExpectedDir,
  reposDir,
} from './index.js';

/**
 * Expected-issue ids name an issue in benchmark reports (matched and missed lists, audit imports),
 * so two issues with one id can't be told apart. Every expected file shares one id space: the
 * seeded pages ("<area>/<page>#<n>"), PDFs ("pdf/<file>#..."), native screens ("native/..."),
 * sample repos ("<repo>#...") and the external suites ("<source>/..."). Their prefixes keep them
 * apart, so one set covers them all.
 */

const root = join(expectedDir, '..');
const expectedNativeDir = join(root, 'expected-native');

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );

interface Issue {
  id: string;
}
interface PageFile {
  page?: string;
  issues?: Issue[];
  pages?: Array<{ page: string; issues: Issue[] }>;
}

/** Every expected issue with where it is defined. */
function collect(): Array<{ id: string; where: string; page?: string; seeded: boolean }> {
  const files = [
    ...walk(expectedDir),
    ...walk(expectedPdfDir),
    ...walk(expectedFlashDir),
    ...walk(expectedOcrDir),
    ...walk(expectedNativeDir),
    ...readdirSync(reposDir)
      .map((r) => join(reposDir, r, 'expected.json'))
      .filter((f) => existsSync(f)),
  ].filter((f) => f.endsWith('.json'));
  const out: Array<{ id: string; where: string; page?: string; seeded: boolean }> = [];
  for (const file of files) {
    const data = JSON.parse(readFileSync(file, 'utf-8')) as PageFile;
    const where = relative(root, file);
    const seeded =
      (file.startsWith(expectedDir) && !file.startsWith(externalExpectedDir)) ||
      file.startsWith(expectedFlashDir);
    for (const issue of data.issues ?? [])
      out.push({ id: issue.id, where, page: data.page, seeded });
    for (const page of data.pages ?? [])
      for (const issue of page.issues)
        out.push({ id: issue.id, where: `${where} (${page.page})`, seeded: false });
  }
  return out;
}

const issues = collect();

describe('expected issue ids', () => {
  it('finds the expected files', () => {
    expect(issues.length).toBeGreaterThan(1000);
    expect(issues.some((i) => i.where.startsWith('expected/external'))).toBe(true);
    expect(issues.some((i) => i.where.startsWith('repos/'))).toBe(true);
    expect(issues.some((i) => i.where.startsWith('expected-native'))).toBe(true);
    expect(issues.some((i) => i.where.startsWith('expected-pdf'))).toBe(true);
  });

  it('are unique across every expected file', () => {
    const seen = new Map<string, string[]>();
    for (const { id, where } of issues) seen.set(id, [...(seen.get(id) ?? []), where]);
    const duplicates = [...seen].filter(([, where]) => where.length > 1);
    expect(duplicates.map(([id, where]) => `${id}: ${where.join(', ')}`)).toEqual([]);
  });

  it('on seeded pages start with the page path, so a copied entry cannot keep another page id', () => {
    const wrong = issues
      .filter((i) => i.seeded && i.page && !i.id.startsWith(`${i.page.replace(/\.html$/, '')}#`))
      .map((i) => `${i.where}: ${i.id}`);
    expect(wrong).toEqual([]);
  });
});
