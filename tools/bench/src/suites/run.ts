import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ExpectedPage, Finding } from '@clear-a11y/core';
import {
  collectFindings,
  createGapTally,
  createScanner,
  loadExpected,
  pagePathOf,
  scoreBenchmark,
  type ScannerOptions,
} from '@clear-a11y/runner';
import {
  fixturesDir,
  fixturesExpectedDir,
  fixturesSiteDir,
  startStaticServer,
} from '@clear-a11y/test-utils';
import { createIbmEngine, IBM_PACKAGE, IBM_POLICY, locateIbmEngine } from './ibm.js';
import { suiteSummary, type SuiteRunResult, type SuiteToolRun } from './report.js';
import { SUITE_TOOLS, TOOL_NAMES, type SuiteToolId } from './tools.js';
import { findingsOnCriterion, parseSuiteManifest, suiteExpected } from './suite.js';

/** fixtures/suites/<id>.json */
export const suiteFile = (id: string): string => join(fixturesDir(), 'suites', `${id}.json`);

export interface SuiteRunOptions {
  /** Suite id: fixtures/suites/<id>.json. */
  id: string;
  /** The tools to run (default: all three; IBM is skipped when its engine isn't installed). */
  tools?: readonly SuiteToolId[];
  /** `ace.js` of the IBM Equal Access engine (`--ibm-engine`). */
  ibmEngine?: string;
  /** Only suite pages whose path starts with this prefix. */
  filter?: string;
  label?: string;
  concurrency?: number;
  onPage?: (tool: string, page: string, findings: number) => void;
}

/** What one tool's scanner is built with, or why it doesn't run. */
type ToolSetup =
  | { how: string; scanner: Pick<ScannerOptions, 'engines' | 'only' | 'states'> }
  | { how: string; skipped: string };

async function setupTool(id: SuiteToolId, options: SuiteRunOptions): Promise<ToolSetup> {
  switch (id) {
    case 'clear-a11y':
      return {
        how: 'Every default engine with page states, no AI, as in the seeded benchmark.',
        scanner: {},
      };
    case 'axe-core':
      return {
        how:
          'The axe-core layer alone (engine-static, the `--engines=static` axe-only baseline), ' +
          'default page state. Its few checks of our own cite no criterion the suite scores.',
        scanner: { only: ['static'] },
      };
    case 'ibm-equal-access': {
      const how = (version?: string) =>
        `\`${IBM_PACKAGE}\`${version ? ` ${version}` : ''} with its \`${IBM_POLICY}\` policy, ` +
        'default page state; its criteria are IBM’s own rule-to-checkpoint mapping. Opt-in: the ' +
        'engine is not a dependency of the repo.';
      const where = locateIbmEngine(options.ibmEngine);
      if ('skipped' in where) return { how: how(), skipped: where.skipped };
      return {
        how: how(await engineVersion(where.path)),
        scanner: { engines: [await createIbmEngine(where.path)], states: false },
      };
    }
  }
}

/** The version in the package.json next to `ace.js`, when there is one. */
async function engineVersion(acePath: string): Promise<string | undefined> {
  try {
    const pkg = JSON.parse(await readFile(join(acePath, '..', 'package.json'), 'utf-8')) as {
      name?: string;
      version?: string;
    };
    return pkg.name === IBM_PACKAGE ? pkg.version : undefined;
  } catch {
    return undefined;
  }
}

/** Scans the suite's pages with one tool and scores the findings on the criterion. */
async function runTool(
  id: SuiteToolId,
  setup: Extract<ToolSetup, { scanner: unknown }>,
  expected: readonly ExpectedPage[],
  criterion: string,
  baseUrl: string,
  options: SuiteRunOptions,
): Promise<SuiteToolRun> {
  const scanner = await createScanner({
    ...setup.scanner,
    config: { output: { screenshots: false } },
  });
  const tally = createGapTally({
    pageOf: (u) => (u.startsWith(baseUrl) ? u.slice(baseUrl.length) : u),
  });
  let pageErrors = 0;
  let firstError: string | undefined;
  try {
    const byPage: Map<string, Finding[]> = await collectFindings({
      expected,
      baseUrl,
      concurrency: options.concurrency,
      scan: async (url) => {
        const scan = await scanner.scanUrl(url);
        tally.add(scan);
        if (scan.errors.length) {
          pageErrors += scan.errors.length;
          firstError ??= `${pagePathOf(url, baseUrl)}: ${scan.errors[0]?.message ?? 'unknown'}`;
        }
        return scan.findings;
      },
      onPage: (page, findings) => options.onPage?.(TOOL_NAMES[id], page, findings.length),
    });
    const result = {
      ...scoreBenchmark(expected, findingsOnCriterion(byPage, criterion), {
        label: options.label,
      }),
      gaps: tally.summary(),
    };
    return {
      id,
      name: TOOL_NAMES[id],
      how: setup.how,
      result,
      ...(pageErrors ? { pageErrors, firstError } : {}),
    };
  } finally {
    await scanner.close();
  }
}

/**
 * Runs a criterion suite: serves fixtures/site on 127.0.0.1, scans the suite's pages with each
 * tool in turn and scores each tool on the suite's criterion against the same expected issues.
 */
export async function runCriterionSuite(options: SuiteRunOptions): Promise<{
  run: SuiteRunResult;
  expected: ExpectedPage[];
}> {
  const manifest = parseSuiteManifest(JSON.parse(await readFile(suiteFile(options.id), 'utf-8')));
  const built = suiteExpected(manifest, await loadExpected(fixturesExpectedDir()));
  const expected = built.expected.filter(
    (p) => !options.filter || p.page.startsWith(options.filter),
  );
  if (!expected.length) throw new Error(`no ${manifest.id} suite page matches --filter`);
  const tools = options.tools?.length ? options.tools : SUITE_TOOLS;
  const server = await startStaticServer({ root: fixturesSiteDir(), headerFiles: true });
  const runs: SuiteToolRun[] = [];
  try {
    const baseUrl = server.url('/');
    for (const id of tools) {
      const setup = await setupTool(id, options);
      if ('skipped' in setup) {
        runs.push({ id, name: TOOL_NAMES[id], how: setup.how, skipped: setup.skipped });
        continue;
      }
      runs.push(await runTool(id, setup, expected, manifest.criterion, baseUrl, options));
    }
  } finally {
    await server.close();
  }
  return {
    run: {
      suite: suiteSummary(manifest, expected),
      generatedAt: new Date().toISOString(),
      ...(options.label ? { label: options.label } : {}),
      tools: runs,
      notInSuite: built.notInSuite,
    },
    expected,
  };
}
