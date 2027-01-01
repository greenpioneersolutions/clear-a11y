import type { ExpectedPage, Finding } from '@clear-a11y/core';

/** One page of a criterion suite and the pattern group it is scored under. */
export interface SuitePage {
  /** Fixture page path under fixtures/site, e.g. "visual/non-text-contrast.html". */
  page: string;
  /** Key of `SuiteManifest.groups`. */
  group: string;
  /** What the page shows, in a few words. */
  pattern: string;
}

/**
 * A benchmark suite for one WCAG success criterion, read from fixtures/suites/<id>.json. It lists
 * fixture pages; their expected results are the pages' entries in fixtures/expected, scored on the
 * suite's criterion only, so the suite and the seeded benchmark never disagree about a page.
 */
export interface SuiteManifest {
  id: string;
  name: string;
  /** The one success criterion the suite scores, e.g. "1.4.11". */
  criterion: string;
  description: string;
  /** Pattern groups (key -> description), in report order. */
  groups: Record<string, string>;
  pages: SuitePage[];
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/** Validates a parsed suite file. Throws with the first problem found. */
export function parseSuiteManifest(data: unknown): SuiteManifest {
  if (!isRecord(data)) throw new Error('suite file: expected a JSON object');
  const { id, name, criterion, description, groups, pages } = data;
  if (!isText(id) || !/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    throw new Error('suite file: "id" must be a lowercase name (letters, digits, -)');
  }
  if (!isText(name)) throw new Error(`suite ${id}: "name" is required`);
  if (typeof criterion !== 'string' || !/^[1-4]\.[0-9]{1,2}\.[0-9]{1,2}$/.test(criterion)) {
    throw new Error(`suite ${id}: "criterion" must be a WCAG success criterion like 1.4.11`);
  }
  if (!isText(description)) throw new Error(`suite ${id}: "description" is required`);
  if (!isRecord(groups) || Object.keys(groups).length === 0) {
    throw new Error(`suite ${id}: "groups" must name at least one pattern group`);
  }
  for (const [key, text] of Object.entries(groups)) {
    if (!isText(text)) throw new Error(`suite ${id}: group "${key}" needs a description`);
  }
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error(`suite ${id}: "pages" must list at least one page`);
  }
  const seen = new Set<string>();
  const out: SuitePage[] = pages.map((p: unknown, i) => {
    if (!isRecord(p) || !isText(p.page) || !isText(p.group) || !isText(p.pattern)) {
      throw new Error(`suite ${id}: page ${i + 1} needs "page", "group" and "pattern"`);
    }
    if (!(p.group in groups)) {
      throw new Error(`suite ${id}: ${p.page} has group "${p.group}", which "groups" doesn't list`);
    }
    if (seen.has(p.page)) throw new Error(`suite ${id}: ${p.page} is listed twice`);
    seen.add(p.page);
    return { page: p.page, group: p.group, pattern: p.pattern };
  });
  return {
    id,
    name,
    criterion,
    description,
    groups: Object.fromEntries(Object.entries(groups)) as Record<string, string>,
    pages: out,
  };
}

/** What a suite scores: its pages' expected entries, narrowed to the criterion. */
export interface SuiteExpected {
  /** One entry per suite page, in suite order, with `group` set and only the criterion's issues. */
  expected: ExpectedPage[];
  /**
   * Seeded pages outside the suite with an expected issue on the criterion, so a new fixture page
   * isn't left out unnoticed. Reported, not scored.
   */
  notInSuite: string[];
}

/**
 * Builds the suite's expected pages from every seeded expected page. Each issue keeps only the
 * suite's criterion (`wcag: [criterion]`), so a finding matches it only when the finding cites the
 * criterion, and recall by criterion has the one row. Throws when a suite page has no expected
 * entry, or is a barrier page with no issue on the criterion.
 */
export function suiteExpected(
  manifest: SuiteManifest,
  seeded: readonly ExpectedPage[],
): SuiteExpected {
  const byPage = new Map(seeded.map((p) => [p.page, p]));
  const expected = manifest.pages.map((sp): ExpectedPage => {
    const page = byPage.get(sp.page);
    if (!page) {
      throw new Error(`suite ${manifest.id}: ${sp.page} has no entry in fixtures/expected`);
    }
    const issues = page.issues
      .filter((i) => i.wcag.includes(manifest.criterion))
      .map((i) => ({ ...i, wcag: [manifest.criterion] }));
    if (!page.correctPattern && issues.length === 0) {
      throw new Error(
        `suite ${manifest.id}: ${sp.page} is a barrier page with no expected issue on ${manifest.criterion}`,
      );
    }
    return { ...page, issues, group: sp.group };
  });
  const listed = new Set(manifest.pages.map((p) => p.page));
  const notInSuite = seeded
    .filter(
      (p) =>
        !listed.has(p.page) &&
        !p.correctPattern &&
        p.issues.some((i) => i.wcag.includes(manifest.criterion)),
    )
    .map((p) => p.page);
  return { expected, notInSuite };
}

/**
 * Keeps only the findings that cite `criterion`, page by page (every page keeps its key). The
 * suite scores one criterion: findings on other criteria are neither matches nor false positives.
 */
export function findingsOnCriterion(
  byPage: ReadonlyMap<string, readonly Finding[]>,
  criterion: string,
): Map<string, Finding[]> {
  return new Map(
    [...byPage].map(([page, findings]) => [
      page,
      findings.filter((f) => f.wcag.includes(criterion)),
    ]),
  );
}
