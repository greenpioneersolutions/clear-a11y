/**
 * Generates the knowledge index (`nx run knowledge:generate`, runs before build, typecheck and test).
 *
 * Writes `src/generated/knowledge.json` (gitignored; tsc copies it into dist/, so it ships in the
 * npm package) from:
 * - rule metadata: `allRules()` from @clear-a11y/runner, AI judge rules from @clear-a11y/ai,
 * - the rule docs in `docs/rules/**`,
 * - the repo lint rule map (@clear-a11y/repo) and the axe-core rule catalog (@clear-a11y/engine-static),
 * - the widget keyboard contracts (@clear-a11y/engine-widgets),
 * - `bench-results/latest.json` (coverage by WCAG success criterion),
 * - each sample repo's `fixtures/repos/<name>/expected.json` (barrier and correct-pattern files of repo lint
 *   rules; small correct-pattern files are embedded).
 *
 * Fails (exit code 1) on drift: a registered rule without a doc page, a doc page without a rule,
 * a rule referencing a WCAG SC that is not in wcag.ts, a fixture link to a missing file, or an axe
 * rule page (`docs/rules/static/<axe-id>.md`) for a rule the static layer doesn't run, missing a
 * section, whose correct-pattern code isn't in its fixture, or whose WCAG criteria or Deque link no
 * longer match the installed axe-core (after an upgrade).
 */
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rules as aiRules } from '@clear-a11y/ai';
import { getSuccessCriterion } from '@clear-a11y/core';
import { AXE_VERSION, axeRuleCatalog } from '@clear-a11y/engine-static';
import { KEYBOARD_CONTRACTS } from '@clear-a11y/engine-widgets';
import { RULE_MAP } from '@clear-a11y/repo';
import { allRules } from '@clear-a11y/runner';
import {
  buildIndex,
  MAX_FIXTURE_CODE,
  repoFixturePairs,
  type BenchInput,
  type RepoExpectedInput,
  type RepoFixtureInput,
  type RuleDocFile,
} from './lib/build.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(pkgRoot, '..', '..');
const outFile = join(pkgRoot, 'src', 'generated', 'knowledge.json');
const toPosix = (p: string) => p.split(sep).join('/');

const pkg = JSON.parse(await readFile(join(pkgRoot, 'package.json'), 'utf-8')) as {
  homepage: string;
  repository: { url: string };
};
const docsUrl = pkg.homepage.replace(/\/?$/, '/');
const repoUrl = `${pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')}/blob/main/`;

const rulesDir = join(repoRoot, 'docs', 'rules');
const docs: RuleDocFile[] = [];
for (const e of await readdir(rulesDir, { withFileTypes: true, recursive: true })) {
  if (!e.isFile() || !e.name.endsWith('.md')) continue;
  const abs = join(e.parentPath, e.name);
  docs.push({ path: toPosix(relative(repoRoot, abs)), source: await readFile(abs, 'utf-8') });
}
docs.sort((a, b) => a.path.localeCompare(b.path));

const bench = JSON.parse(
  await readFile(join(repoRoot, 'bench-results', 'latest.json'), 'utf-8'),
) as BenchInput;

const reposDir = join(repoRoot, 'fixtures', 'repos');
const repoExpected: RepoExpectedInput[] = [];
for (const e of await readdir(reposDir, { withFileTypes: true })) {
  const file = join(reposDir, e.name, 'expected.json');
  if (e.isDirectory() && existsSync(file))
    repoExpected.push(JSON.parse(await readFile(file, 'utf-8')) as RepoExpectedInput);
}
const repoFixtures: RepoFixtureInput[] = [];
for (const pair of repoFixturePairs(repoExpected)) {
  const code = pair.ok
    ? await readFile(join(repoRoot, pair.ok), 'utf-8').catch(() => undefined)
    : undefined;
  repoFixtures.push({
    rule: pair.rule,
    barrier: pair.barrier,
    ...(pair.ok
      ? { ok: { path: pair.ok, ...(code && code.length <= MAX_FIXTURE_CODE ? { code } : {}) } }
      : {}),
  });
}

const { index, errors } = buildIndex({
  rules: allRules(),
  aiRules,
  docs,
  lintRules: Object.entries(RULE_MAP)
    .map(([id, e]) => ({
      id,
      title: e.title,
      wcag: [...e.wcag],
      tier: e.tier,
      upgradesToViolation: typeof e.violationWhen === 'function',
      message: e.message,
      fix: e.fix,
      ...(e.question ? { question: e.question } : {}),
    }))
    .sort((a, b) => a.id.localeCompare(b.id)),
  axeRules: axeRuleCatalog(),
  axeVersion: AXE_VERSION,
  contracts: Object.values(KEYBOARD_CONTRACTS),
  repoFixtures,
  bench,
  docsUrl,
  repoUrl,
  exists: (p) => existsSync(join(repoRoot, p)),
  readFile: (p) => {
    try {
      return readFileSync(join(repoRoot, p), 'utf-8');
    } catch {
      return undefined;
    }
  },
  isSc: (sc) => getSuccessCriterion(sc) !== undefined,
});

if (errors.length > 0) {
  process.stderr.write(
    `Knowledge index drift (${errors.length}):\n${errors.map((e) => `  - ${e}`).join('\n')}\n`,
  );
  process.exit(1);
}

await mkdir(dirname(outFile), { recursive: true });
await writeFile(outFile, `${JSON.stringify(index)}\n`);
process.stdout.write(
  `Wrote ${toPosix(relative(repoRoot, outFile))}: ${index.rules.length} rules, ${index.patterns.length} keyboard contracts.\n`,
);
