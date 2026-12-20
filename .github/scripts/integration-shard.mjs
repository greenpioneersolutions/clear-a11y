// Picks one CI shard's share of the affected projects that have integration or e2e tests.
//
//   node .github/scripts/integration-shard.mjs <shard> <total>
//
// Every shard asks Nx for the same affected list (NX_BASE/NX_HEAD from nrwl/nx-set-shas) and runs
// the same deterministic plan, so the shards agree without a separate planning job. Writes
// `projects` (comma-separated, may be empty) and `browsers` (for .github/actions/setup) to
// $GITHUB_OUTPUT, and the whole plan to the job summary.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

// docs:test-integration is the docs dogfood scan, which dogfood.yml runs on every change.
const EXCLUDE = new Set(['docs']);

// Run alone in a shard when affected: engine-at's integration file takes about 19 minutes and has
// hit its 15-minute per-test timeout when it shared a runner with other browser tests.
const SOLO = new Set(['@clear-a11y/engine-at']);

// Rough seconds per project on a GitHub-hosted runner, from CI logs (December 2026). Only the
// order matters: they balance the shards. Unknown projects count as DEFAULT_WEIGHT.
const WEIGHTS = {
  '@clear-a11y/engine-at': 1200,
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

/** Solo projects first, one shard each; the rest longest-first onto the least-loaded shard. */
function plan(projects, total) {
  const shards = Array.from({ length: total }, () => ({ projects: [], load: 0, solo: false }));
  const sorted = [...new Set(projects)].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));
  let next = 0;
  for (const p of sorted.filter((p) => SOLO.has(p))) {
    if (next >= total - 1) break; // keep at least one shard for everything else
    shards[next] = { projects: [p], load: weight(p), solo: true };
    next++;
  }
  for (const p of sorted) {
    if (shards.some((s) => s.solo && s.projects.includes(p))) continue;
    const open = shards.filter((s) => !s.solo);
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
  const [shard, total] = process.argv.slice(2).map(Number);
  if (!Number.isInteger(shard) || !Number.isInteger(total) || shard < 1 || shard > total) {
    throw new Error('usage: integration-shard.mjs <shard> <total>, with 1 <= shard <= total');
  }
  const projects = [...affectedWith('test-integration'), ...affectedWith('e2e')].filter(
    (p) => !EXCLUDE.has(p),
  );
  const shards = plan(projects, total);
  const mine = shards[shard - 1].projects;
  const browsers = ['chromium', ...new Set(mine.flatMap((p) => EXTRA_BROWSERS[p] ?? []))];

  const lines = shards.map(
    (s, i) =>
      `- Shard ${i + 1}/${total} (estimated ${Math.round(s.load / 60)} min if run one at a time): ` +
      (s.projects.length ? s.projects.map((p) => `\`${p}\``).join(', ') : 'nothing affected'),
  );
  const summary = `### Integration shards\n\n${lines.join('\n')}\n\nThis is shard ${shard}.\n`;
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `projects=${mine.join(',')}\nbrowsers=${browsers.join(' ')}\n`,
    );
  }
}

main();
