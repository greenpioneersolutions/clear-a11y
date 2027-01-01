// Picks one CI shard's share of the affected projects that have integration or e2e tests.
//
//   node .github/scripts/integration-shard.mjs <shard> <total>
//
// Every shard asks Nx for the same affected list (NX_BASE/NX_HEAD from nrwl/nx-set-shas; every
// project when the change edits the shard plumbing, see PLUMBING) and runs the same deterministic plan, so the shards agree without a separate planning job. Writes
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
// to vitest as filters). `seconds` is a part's rough test time on a GitHub-hosted runner, from CI
// logs. A `shared` part is short: it runs on one of the shards the other projects share, not on
// a shard of its own. Every `*.integration.test.ts` under `dir` must be in exactly one part:
// add a new file to a part on purpose.
//
// engine-at (one file at a time, see its vitest.integration.config.mts), main at ec60158 on
// 1 January 2027: every-page-1 24 min, every-page-2 25, engine 11, engine-reading 5, page-title
// and read-around under 1. Two parts put 36 minutes on one shard; three kept each at 16 to 25 on
// #541.
// cli's files run side by side and took 36 minutes together on a shard shared with ten other
// projects (#526). report-dogfood, with about twenty full scans of the HTML report, is nearly all
// of it (23 minutes alone on #541); the other four files took 77 seconds together.
const SPLIT = {
  '@clear-a11y/engine-at': {
    dir: 'packages/engines/at',
    parts: [
      {
        seconds: 1520,
        files: [
          'test/every-page-1.integration.test.ts',
          'test/page-title.integration.test.ts',
          'test/read-around.integration.test.ts',
        ],
      },
      { seconds: 1470, files: ['test/every-page-2.integration.test.ts'] },
      {
        seconds: 960,
        files: [
          'test/engine.integration.test.ts',
          'test/engine-reading.integration.test.ts',
          'test/prober-fresh.integration.test.ts',
        ],
      },
    ],
  },
  cli: {
    dir: 'apps/cli',
    parts: [
      { seconds: 1400, files: ['test/report-dogfood.integration.test.ts'] },
      {
        seconds: 120,
        shared: true,
        files: [
          'test/analytics-report-dogfood.integration.test.ts',
          'test/cli.integration.test.ts',
          'test/coverage-report-dogfood.integration.test.ts',
          'test/coverage.integration.test.ts',
        ],
      },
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
    const assigned = parts.flatMap((part) => part.files);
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

// Rough seconds per project on a GitHub-hosted runner, from CI logs (December 2026; engine-at, cli,
// engine-visual, engine-widgets, runner, reporter, review, states and extension from the task
// timelines of #541, two tasks at a time). Only the order matters: they balance the shards. Unknown
// projects count as DEFAULT_WEIGHT. A split project's weight counts only when it runs whole.
const WEIGHTS = {
  '@clear-a11y/engine-at': 4000,
  cli: 2200,
  '@clear-a11y/engine-visual': 750,
  '@clear-a11y/engine-widgets': 750,
  '@clear-a11y/runner': 430,
  '@clear-a11y/reporter': 420,
  desktop: 330,
  extension: 300,
  '@clear-a11y/review': 270,
  '@clear-a11y/engine-states': 250,
  '@clear-a11y/engine-voice': 150,
  '@clear-a11y/engine-keyboard': 150,
  '@clear-a11y/engine-static': 100,
  mcp: 100,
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
 * Split projects first, one shard per part; a `shared` part (a short one) instead joins the
 * least-loaded of the shards left for the rest, one such part per shard. Then the rest go
 * longest-first onto the least-loaded of those shards. A split project that would leave no shard
 * for the rest runs whole, like any other.
 */
function plan(projects, total) {
  const shards = Array.from({ length: total }, () => ({
    projects: [],
    load: 0,
    split: null,
    own: false,
  }));
  const sorted = [...new Set(projects)].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));
  const split = new Set();
  const sharedParts = [];
  let next = 0;
  for (const p of sorted.filter((p) => SPLIT[p])) {
    const parts = SPLIT[p].parts;
    const own = parts.filter((part) => !part.shared).length;
    const shared = parts.length - own;
    // Keep at least one shard for everything else, and one of those for each shared part.
    if (next + own > total - 1 || sharedParts.length + shared > total - next - own) continue;
    parts.forEach((part, i) => {
      const s = { project: p, part: `${i + 1}/${parts.length}`, files: part.files };
      if (part.shared) {
        sharedParts.push({ split: s, seconds: part.seconds });
      } else {
        shards[next] = { projects: [], load: part.seconds, split: s, own: true };
        next++;
      }
    });
    split.add(p);
  }
  const leastLoaded = (list) => list.reduce((min, s) => (s.load < min.load ? s : min), list[0]);
  for (const { split: s, seconds } of sharedParts) {
    const target = leastLoaded(shards.filter((x) => !x.own && !x.split));
    target.split = s;
    target.load += seconds;
  }
  for (const p of sorted) {
    if (split.has(p)) continue;
    const target = leastLoaded(shards.filter((s) => !s.own));
    target.projects.push(p);
    target.load += weight(p);
  }
  return shards;
}

// Files that decide how the integration shards run. A change to one of them runs every project's
// integration tests, not only the affected ones (Nx counts none of them as a project input), so the
// change is proven on the whole suite and its timings show in the job summaries.
const PLUMBING = [
  '.github/scripts/integration-shard.mjs',
  '.github/actions/setup/',
  '.github/workflows/ci.yml',
];

/** The plumbing files changed between NX_BASE and NX_HEAD (from nrwl/nx-set-shas). */
function plumbingChanges() {
  const base = process.env.NX_BASE;
  if (!base) return [];
  let out;
  try {
    out = execFileSync('git', ['diff', '--name-only', base, process.env.NX_HEAD || 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    });
  } catch {
    return [];
  }
  return out
    .split('\n')
    .filter((f) => PLUMBING.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p)));
}

/** Projects with `target`: the affected ones, or every one when `all`. */
function projectsWith(target, all) {
  const args = ['exec', 'nx', 'show', 'projects', ...(all ? [] : ['--affected'])];
  args.push(`--withTarget=${target}`, '--json');
  const out = execFileSync('pnpm', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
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
  const plumbing = plumbingChanges();
  const all = plumbing.length > 0;
  const projects = [...projectsWith('test-integration', all), ...projectsWith('e2e', all)].filter(
    (p) => !EXCLUDE.has(p),
  );
  const shards = plan(projects, total);
  const mine = shards[shard - 1];
  const running = mine.split ? [mine.split.project, ...mine.projects] : mine.projects;
  const browsers = ['chromium', ...new Set(running.flatMap((p) => EXTRA_BROWSERS[p] ?? []))];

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
  const why = all
    ? `Every project runs, affected or not: this change edits ${plumbing.map((f) => `\`${f}\``).join(', ')}.\n\n`
    : '';
  const summary = `### Integration shards\n\n${why}${lines.join('\n')}\n\nThis is shard ${shard}.\n`;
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
