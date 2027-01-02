/**
 * Ranks axe-core rules by how often they fire, to pick the rules that get our own page first (#120).
 *
 *   pnpm nx run knowledge:rank-axe-rules              # print the table
 *   pnpm nx run knowledge:rank-axe-rules -- --write   # also update docs/rules/static/index.md
 *
 * Scans, with the static layer only (axe-core, no states, no AI, offline):
 * - the seeded suite: every page in fixtures/expected (fixtures/site),
 * - each external source: fixtures/external/<id> (GDS, W3C BAD, W3C ACT test cases), except the
 *   ones reported separately (PACE),
 * - the Playwright example's site: fixtures/playwright-example/site.
 *
 * Needs Chromium (`pnpm exec playwright install chromium`). It launches a browser, so take the
 * benchmark lock when other benchmarks may be running on the machine.
 */
import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStaticServer, type EgressOptions } from '@clear-a11y/browser';
import { format, resolveConfig } from 'prettier';
import { AXE_VERSION, axeRuleCatalog } from '@clear-a11y/engine-static';
import {
  collectFindings,
  createScanner,
  loadExpected,
  loadExternalSuites,
  offlineEgress,
  type Scanner,
} from '@clear-a11y/runner';
import {
  rankAxeRules,
  rankingMarkdown,
  replaceMarkedBlock,
  tallySource,
  type AxeRuleTally,
  type RankingFinding,
  type RankingSource,
} from './lib/axe-ranking.ts';

/** How many rules get a page in the first round (decided on #120). */
const TOP = 20;
const MARKER = 'axe-ranking';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const fixtures = join(repoRoot, 'fixtures');
const indexDoc = join(repoRoot, 'docs', 'rules', 'static', 'index.md');
const write = process.argv.includes('--write');
const concurrency = Number(
  process.argv.find((a) => a.startsWith('--concurrency='))?.split('=')[1] ?? 4,
);
if (!Number.isInteger(concurrency) || concurrency < 1)
  throw new Error('--concurrency must be a whole number of at least 1.');

interface Plan {
  source: RankingSource;
  root: string;
  pages: string[];
  offline: boolean;
}

const plans: Plan[] = [];
const seeded = (await loadExpected(join(fixtures, 'expected'))).map((p) => p.page);
plans.push({
  source: { id: 'seeded', label: 'Seeded', pages: seeded.length },
  root: join(fixtures, 'site'),
  pages: seeded,
  offline: false,
});
const EXTERNAL_LABELS: Record<string, string> = {
  alphagov: 'GDS',
  'w3c-bad': 'BAD',
  'act-rules': 'ACT',
};
/**
 * External sources left out of the ranking: their numbers are reported apart from the external
 * total (`SEPARATE_SOURCES` in tools/bench), and PACE's 288 AI-generated form fragments would
 * weigh the ranking toward the label rules.
 */
const UNRANKED_SOURCES = new Set(['pace']);
for (const suite of await loadExternalSuites(join(fixtures, 'expected', 'external'))) {
  const id = suite.source.id;
  if (UNRANKED_SOURCES.has(id)) continue;
  plans.push({
    source: { id, label: EXTERNAL_LABELS[id] ?? id, pages: suite.pages.length },
    root: join(fixtures, 'external', id, suite.source.siteDir),
    pages: suite.pages.map((p) => p.page),
    offline: true,
  });
}
const exampleSite = join(fixtures, 'playwright-example', 'site');
if (existsSync(exampleSite)) {
  const pages = (await readdir(exampleSite)).filter((f) => f.endsWith('.html')).sort();
  plans.push({
    source: { id: 'playwright-example', label: 'Playwright example', pages: pages.length },
    root: exampleSite,
    pages,
    offline: false,
  });
}

const tallies = new Map<string, AxeRuleTally>();
for (const plan of plans) {
  const server = await startStaticServer({ root: plan.root });
  const egress: EgressOptions | undefined = plan.offline ? offlineEgress(server.origin) : undefined;
  let scanner: Scanner | undefined;
  try {
    scanner = await createScanner({
      only: ['static'],
      states: false,
      ...(egress ? { egress } : {}),
      config: { output: { screenshots: false } },
    });
    const open = scanner;
    const byPage = await collectFindings({
      expected: plan.pages.map((page) => ({
        page,
        title: page,
        correctPattern: false,
        issues: [],
      })),
      baseUrl: server.url('/'),
      concurrency,
      scan: async (url) => (await open.scanUrl(url)).findings,
    });
    const findings: RankingFinding[] = [];
    for (const [page, list] of byPage)
      for (const f of list) findings.push({ ruleId: f.ruleId, tier: f.tier, page });
    tallySource(plan.source.id, findings, tallies);
    process.stderr.write(`${plan.source.id}: ${plan.pages.length} pages scanned\n`);
  } finally {
    await scanner?.close();
    await server.close();
  }
}

const catalog = axeRuleCatalog();
const table = rankingMarkdown({
  ranked: rankAxeRules(tallies.values()),
  sources: plans.map((p) => p.source),
  wcag: new Map(catalog.map((r) => [r.id, r.wcag])),
  top: TOP,
});
const block = `_Produced by \`pnpm nx run knowledge:rank-axe-rules -- --write\` with axe-core ${AXE_VERSION}. Pages scanned per source in parentheses._\n\n${table}`;
process.stdout.write(`${block}\n`);
if (write) {
  // Formatted like `pnpm format` would (Prettier aligns the table), so a rerun is a clean diff.
  const updated = replaceMarkedBlock(await readFile(indexDoc, 'utf-8'), MARKER, block);
  const options = (await resolveConfig(indexDoc)) ?? {};
  await writeFile(indexDoc, await format(updated, { ...options, filepath: indexDoc }));
  process.stderr.write(`Updated ${indexDoc}\n`);
}
