import { randomBytes } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WCAG } from '@clear-a11y/core';
import { WIDGET_CONTRACT_KNOWLEDGE, WIDGET_KINDS } from '@clear-a11y/engine-widgets';
import { allRules } from '@clear-a11y/runner';
import { KnowledgeIndexSchema } from '../src/schema.js';
import { buildKnowledgeIndex, parseRuleDocument, serializeKnowledgeIndex } from './lib/extract.js';

const projectRoot = resolve(process.cwd());
const workspaceRoot = resolve(projectRoot, '../..');
const output = resolve(projectRoot, 'index.json');
const walk = async (dir: string): Promise<string[]> =>
  (await readdir(dir, { withFileTypes: true }))
    .flatMap((entry) => (entry.isDirectory() ? [] : [resolve(dir, entry.name)]))
    .concat(
      ...(await Promise.all(
        (await readdir(dir, { withFileTypes: true }))
          .filter((e) => e.isDirectory())
          .map((e) => walk(resolve(dir, e.name))),
      )),
    );

export async function generateKnowledgeIndex() {
  const docs = new Map<string, { path: string; source: string }>();
  for (const file of (await walk(resolve(workspaceRoot, 'docs/rules')))
    .filter((f) => f.endsWith('.md'))
    .sort()) {
    const path = file.slice(workspaceRoot.length + 1).replaceAll('\\', '/');
    const source = await readFile(file, 'utf8');
    if (!/^tier:/m.test(source)) continue;
    const id = parseRuleDocument(path, source).id;
    if (docs.has(id)) throw new Error(`duplicate rule document for ${id}`);
    docs.set(id, { path, source });
  }
  const coverage = JSON.parse(
    await readFile(resolve(workspaceRoot, 'bench-results/latest.json'), 'utf8'),
  ) as {
    generatedAt: string;
    bySc: Record<string, { expected: number; matched: number; recall: number }>;
  };
  const fixturesRoot = realpathSync(resolve(workspaceRoot, 'fixtures'));
  const repositoryFileExists = (path: string, requiredRoot = workspaceRoot) => {
    try {
      const candidate = realpathSync(resolve(workspaceRoot, path));
      return candidate.startsWith(`${requiredRoot}${sep}`);
    } catch {
      return false;
    }
  };
  const index = buildKnowledgeIndex({
    rules: allRules(),
    docs,
    wcag: WCAG,
    coverage,
    widgets: WIDGET_CONTRACT_KNOWLEDGE,
    widgetKinds: WIDGET_KINDS,
    fileExists: (path) => repositoryFileExists(path),
    fixtureExists: (path) => repositoryFileExists(path, fixturesRoot),
  });
  const bytes = serializeKnowledgeIndex(index);
  await writeIndexAtomically(output, bytes);
  return bytes;
}

export async function writeIndexAtomically(target: string, bytes: string): Promise<void> {
  const temp = `${target}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(temp, bytes, 'utf8');
    KnowledgeIndexSchema.parse(JSON.parse(await readFile(temp, 'utf8')));
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generateKnowledgeIndex()
    .then((bytes) =>
      process.stderr.write(`Generated @clear-a11y/knowledge index (${bytes.length} bytes).\n`),
    )
    .catch((error) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    });
}
