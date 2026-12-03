import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const workspace = resolve(import.meta.dirname, '../../..');
const knowledge = '@clear-a11y/knowledge';
const dependencies = ['@clear-a11y/runner', '@clear-a11y/engine-widgets'];
const projects = [knowledge, 'mcp', 'cli'];
const targets = ['lint', 'typecheck', 'test', 'build'];
const asset = 'packages/knowledge/index.json';
const output = [
  asset,
  'packages/knowledge/.generator',
  'packages/knowledge/dist',
  'apps/mcp/dist',
  'apps/cli/dist',
  'packages/runner/dist',
  'packages/engines/widgets/dist',
];
const absolute = (path) => resolve(workspace, path);
const nx = (args, env = {}, stdio = 'pipe') =>
  execFileSync('pnpm', ['nx', ...args], {
    cwd: workspace,
    env: { ...process.env, NX_DAEMON: 'false', NX_NO_CLOUD: 'true', ...env },
    stdio,
    encoding: 'utf8',
  });
const hash = () =>
  createHash('sha256')
    .update(readFileSync(absolute(asset)))
    .digest('hex');
const consumers = ['run-many', '-t', ...targets, '-p', projects.join(',')];
const generated = ['run', `${knowledge}:generate`];

function clean(paths) {
  for (const path of paths) {
    // Only real, explicitly named build outputs in this workspace are disposable.
    const target = absolute(path);
    if (existsSync(target)) {
      assert.equal(realpathSync(target), target, path);
      rmSync(target, { recursive: true });
    }
    assert.equal(existsSync(target), false, path);
  }
}

function resolvedGraph() {
  for (const project of projects) {
    const { targets: config } = JSON.parse(nx(['show', 'project', project, '--json']));
    const has = (target, edge) => config[target].dependsOn.includes(edge);
    for (const target of targets) {
      if (project === knowledge) assert.ok(has(target, 'generate'), target);
      else if (target === 'build' || target === 'test') assert.ok(has(target, '^build'), target);
      else
        assert.ok(
          config[target].dependsOn.some(
            (edge) =>
              edge === `${knowledge}:generate` ||
              (edge.target === 'generate' && edge.projects?.includes(knowledge)),
          ),
          `${project}:${target}`,
        );
    }
    if (project === knowledge) {
      assert.deepEqual(config.generate.dependsOn, ['^build']);
      assert.ok(config.generate.outputs.includes('{projectRoot}/index.json'));
    }
  }
}

mkdirSync(absolute('tmp'), { recursive: true });
const scratch = mkdtempSync(absolute('tmp/knowledge-order-'));
const traceHook = absolute('packages/knowledge/test/target-order-trace.mjs');

function run(label, args) {
  const trace = resolve(scratch, `${label}.jsonl`);
  const profile = resolve(scratch, `${label}.json`);
  nx(
    [...args, '--parallel=3', '--skip-nx-cache', '--output-style=static'],
    {
      NX_PROFILE: relative(workspace, profile),
      NODE_OPTIONS: `--import ${traceHook}`,
      KNOWLEDGE_ORDER_TRACE: trace,
      KNOWLEDGE_ORDER_ROOT: workspace,
    },
    'inherit',
  );
  const tasks = new Map(
    JSON.parse(readFileSync(profile, 'utf8'))
      .filter((row) => row.ph === 'X')
      .map((row) => [
        row.name,
        { start: row.ts / 1000, end: (row.ts + row.dur) / 1000, status: row.args.status },
      ]),
  );
  const events = existsSync(trace)
    ? readFileSync(trace, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    : [];
  const task = (id) => {
    const result = tasks.get(id);
    assert.equal(result?.status, 'success', id);
    return result;
  };
  return { task, events };
}

function generation({ task, events }) {
  const generator = events.filter(
    ({ event }) => event === 'generator-start' || event === 'generator-end',
  );
  assert.deepEqual(
    generator.map(({ event }) => event),
    ['generator-start', 'generator-end'],
  );
  const [start, end] = generator;
  assert.equal(start.pid, end.pid);
  const built = dependencies.map((project) => task(`${project}:build`));
  for (const build of built)
    assert.ok(build.end <= start.time, 'dependency finishes before generator starts');
  const imports = events.filter((event) => event.event === 'generator-dependency');
  assert.deepEqual(new Set(imports.map(({ packageName }) => packageName)), new Set(dependencies));
  for (const event of imports) {
    assert.equal(event.pid, start.pid);
    assert.ok(
      start.time <= event.time && event.time <= end.time,
      'generator loads normal dist exports',
    );
  }
  const generate = task(`${knowledge}:generate`);
  assert.ok(generate.start <= start.time && end.time <= generate.end);
  return { start, end, built, imports, generate };
}

function checkConsumers(result, initiallyValidatedAt) {
  const trace = generation(result);
  const { end, generate } = trace;
  const starts = Object.fromEntries(
    projects.flatMap((project) =>
      targets.map((target) => {
        const id = `${project}:${target}`;
        const task = result.task(id);
        assert.ok(generate.end <= task.start, `${id} starts after generation target finishes`);
        return [id, task.start];
      }),
    ),
  );
  const reads = result.events.filter(({ event }) => event === 'consumer-read');
  const first = {};
  for (const [project, dir] of [
    [knowledge, 'packages/knowledge'],
    ['mcp', 'apps/mcp'],
    ['cli', 'apps/cli'],
  ]) {
    const test = result.task(`${project}:test`);
    const inProject = reads.filter(
      (read) => read.cwd === dir && test.start <= read.time && read.time <= test.end,
    );
    assert.ok(inProject.length, `observed an actual ${project} test consumer read`);
    first[project] = inProject[0];
  }
  for (const read of reads)
    assert.ok(
      Math.max(end.time, initiallyValidatedAt) <= read.time,
      'consumer read follows validated generation',
    );
  return { generation: trace, targetStarts: starts, firstReads: first };
}

try {
  resolvedGraph();
  clean(output);
  const before = run('dependency-builds', [
    'run-many',
    '-t',
    'build',
    '-p',
    dependencies.join(','),
  ]);
  for (const project of dependencies) before.task(`${project}:build`);
  for (const path of ['packages/runner/dist/index.js', 'packages/engines/widgets/dist/index.js'])
    assert.ok(existsSync(absolute(path)), `dependency export exists before request: ${path}`);
  assert.equal(existsSync(absolute(asset)), false);
  const ready = generation(run('dependencies-ready-first', generated));
  for (const project of dependencies)
    assert.ok(before.task(`${project}:build`).end <= ready.start.time);
  const expected = hash();
  console.log('dependencies-ready-first', JSON.stringify(ready));

  clean(output);
  const cleanGeneration = generation(run('generation-requested-first', generated));
  assert.equal(hash(), expected);
  console.log('generation-requested-first', JSON.stringify(cleanGeneration));

  const validatedAt = Date.now();
  const existing = checkConsumers(run('generated-first', consumers), validatedAt);
  assert.equal(hash(), expected);
  console.log('generated-first', JSON.stringify(existing));

  clean(output);
  const cleanConsumers = checkConsumers(run('consumer-requested-first', consumers), 0);
  assert.equal(hash(), expected);
  console.log('consumer-requested-first', JSON.stringify(cleanConsumers));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
