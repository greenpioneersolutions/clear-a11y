import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { ExpectedPageSchema, type ExpectedPage } from '@clear-a11y/core';

/** Subfolder of the expected directory that holds external suites (see `loadExternalSuites`). */
export const EXTERNAL_EXPECTED_SUBDIR = 'external';

async function walk(dir: string, top = true): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((e) =>
      e.isDirectory()
        ? top && e.name === EXTERNAL_EXPECTED_SUBDIR
          ? Promise.resolve([])
          : walk(join(dir, e.name), false)
        : Promise.resolve(e.name.endsWith('.json') ? [join(dir, e.name)] : []),
    ),
  );
  return nested.flat().sort();
}

/**
 * Loads and validates every fixtures/expected/**\/*.json file (the seeded suite). The `external/`
 * folder is skipped: external suites are scored separately so the two never mix.
 */
export async function loadExpected(dir: string): Promise<ExpectedPage[]> {
  const files = await walk(dir);
  return Promise.all(
    files.map(async (file) => {
      const parsed = ExpectedPageSchema.safeParse(JSON.parse(await readFile(file, 'utf-8')));
      if (!parsed.success) throw new Error(`${relative(dir, file)}: ${parsed.error.message}`);
      return parsed.data;
    }),
  );
}
