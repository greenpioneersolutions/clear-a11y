// Picks one CI shard's share of the affected projects that have integration or e2e tests.
//
//   node .github/scripts/integration-shard.mjs <shard> <total>
//
// Every shard asks Nx for the same affected list (NX_BASE/NX_HEAD from nrwl/nx-set-shas) and runs
// the same deterministic plan, so the shards agree without a separate planning job. Writes
// `projects` (comma-separated, may be empty), `split` and `files` (a project and the test files of
// it this shard runs, space-separated, both empty when none) and `browsers` (for
// .github/actions/setup) to $GITHUB_OUTPUT, and the whole plan to the job summary.
//
// It first checks that every integration test file of a split project is assigned to exactly one
// part, and fails otherwise, so a new or renamed file can't silently go unrun or move shards.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// docs:test-integration is the docs dogfood scan, which dogfood.yml runs on every change.
const EXCLUDE = new Set(['docs']);

// Projects whose integration test files are split over shards of their own when affected: one
// shard per part, each running exactly the files listed (paths relative to the project root, passed
// to vitest as filters). engine-at's files took about 38 minutes one after another in December
// 2026, longer than everything else together. Every `*.integration.test.ts` under `dir` must be in
// exactly one part: add a new file to a part on purpose.
const SPLIT = {
  '@clear-a11y/engine-at': {
    dir: 'packages/engines/at',
    parts: [
      [
        'test/engine.integration.test.ts',
        'test/every-page-1.integration.test.ts',
        'test/page-title.integration.test.ts',
        'test/prober-fresh.integration.test.ts',
        'test/read-around.integration.test.ts',
      ],
      ['test/engine-reading.integration.test.ts', 'test/every-page-2.integration.test.ts'],
    ],
  },
};

/** Integration test files under `dir/test`, relative to `dir`, sorted. */
function integrationFiles(dir) {
  return readdirSync(join(dir, 'test'), { recursive: true })
    .map((f) => `test/${String(f).replaceAll('\\', '/')}`)
    .filter((f) => f.endsWith('.integration.test.ts'))
    .sort();
}

/** Problems with the SPLIT file lists: files in no part, in two parts, or that don't exist. */
function checkSplit(split = SPLIT, list = integrationFiles) {
  const problems = [];
  for (const [project, { dir, parts }] of Object.entries(split)) {
    const assigned = parts.flat();
    for (const f of new Set(assigned)) {
      const n = assigned.filter((x) => x === f).length;
      if (n > 1) problems.push(`${project}: ${f} is in ${n} parts`);
      if (!existsSync(join(dir, f))) problems.push(`${project}: ${f} does not exist`);
    }
    for (const f of list(dir))
      if (!assigned.includes(f)) problems.push(`${project}: ${f} is in no part`);
  }
  return problems;
}

// Rough seconds per project on a GitHub-hosted runner, from CI logs (December 2026). Only the
// order matters: they balance the shards. Unknown projects count as DEFAULT_WEIGHT.
const WEIGHTS = {
  '@clear-a11y/engine-at': 2300,
  cli: 600,
  desktop: 330,
  extension: 200,
  '@clear-a11y/engine-visual': 200,
  '@clear-a11y/engine-widgets': 200,
  '@clear-a11y/engine-voice': 150,
  '@clear-a11y/engine-states': 150,
  '@clear-a11y/engine-keyboard': 150,
  '@clear-a11y/engine-static': 150,
  '@clear-a11y/runner': 150,
  '@clear-a11y/review': 100,
  mcp: 100,
  '@clear-a11y/reporter': 60,
  '@clear-a11y/repo': 60,
  action: 60,
  '@clear-a11y/playwright': 40,
  '@clear-a11y/playwright-example': 30,
  server: 30,
  '@clear-a11y/ai': 20,
  '@clear-a11y/browser': 10,
  '@clear-a11y/test-utils': 10,
  '@clear-a11y/engine-pdf': 10,
};
const DEFAULT_WEIGHT = 120;

// The report app's fragment-focus tests also run in Firefox and WebKit (they skip without them).
const EXTRA_BROWSERS = { '@clear-a11y/reporter': ['firefox', 'webkit'] };

const weight = (p) => WEIGHTS[p] ?? DEFAULT_WEIGHT;

/**
 * Split projects first, one shard per part; then the rest longest-first onto the least-loaded
 * shard. A split project that would leave no shard for the rest runs whole, like any other.
 */
function plan(projects, total) {
  const shards = Array.from({ length: total }, () => ({ projects: [], load: 0, split: null }));
  const sorted = [...new Set(projects)].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));
  const split = new Set();
  let next = 0;
  for (const p of sorted.filter((p) => SPLIT[p])) {
    const parts = SPLIT[p].parts.length;
    if (next + parts > total - 1) continue; // keep at least one shard for everything else
    for (let i = 1; i <= parts; i++) {
      shards[next] = {
        projects: [],
        load: weight(p) / parts,
        split: { project: p, part: `${i}/${parts}`, files: SPLIT[p].parts[i - 1] },
      };
      next++;
    }
    split.add(p);
  }
  for (const p of sorted) {
    if (split.has(p)) continue;
    const open = shards.filter((s) => !s.split);
    const target = open.reduce((min, s) => (s.load < min.load ? s : min), open[0]);
    target.projects.push(p);
    target.load += weight(p);
  }
  return shards;
}

function affectedWith(target) {
  const out = execFileSync(
    'pnpm',
    ['exec', 'nx', 'show', 'projects', '--affected', `--withTarget=${target}`, '--json'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  );
  return JSON.parse(out.slice(out.indexOf('['), out.lastIndexOf(']') + 1));
}

function main() {
  const problems = checkSplit();
  if (problems.length) {
    throw new Error(
      'Assign every integration test file of a split project to one part in SPLIT ' +
        `(.github/scripts/integration-shard.mjs):\n- ${problems.join('\n- ')}`,
    );
  }
  const [shard, total] = process.argv.slice(2).map(Number);
  if (!Number.isInteger(shard) || !Number.isInteger(total) || shard < 1 || shard > total) {
    throw new Error('usage: integration-shard.mjs <shard> <total>, with 1 <= shard <= total');
  }
  const projects = [...affectedWith('test-integration'), ...affectedWith('e2e')].filter(
    (p) => !EXCLUDE.has(p),
  );
  const shards = plan(projects, total);
  const mine = shards[shard - 1];
  const all = mine.split ? [mine.split.project, ...mine.projects] : mine.projects;
  const browsers = ['chromium', ...new Set(all.flatMap((p) => EXTRA_BROWSERS[p] ?? []))];

  const describe = (s) => {
    const names = s.projects.map((p) => `\`${p}\``);
    if (s.split)
      names.unshift(
        `\`${s.split.project}\` (test files part ${s.split.part}: ${s.split.files.join(', ')})`,
      );
    return names.length ? names.join(', ') : 'nothing affected';
  };
  const lines = shards.map(
    (s, i) =>
      `- Shard ${i + 1}/${total} (estimated ${Math.round(s.load / 60)} min if run one at a time): ` +
      describe(s),
  );
  const summary = `### Integration shards\n\n${lines.join('\n')}\n\nThis is shard ${shard}.\n`;
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `projects=${mine.projects.join(',')}\n` +
        `split=${mine.split?.project ?? ''}\nfiles=${mine.split?.files.join(' ') ?? ''}\n` +
        `browsers=${browsers.join(' ')}\n`,
    );
  }
}

main();
