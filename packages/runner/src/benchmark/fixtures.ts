import { startStaticServer } from '@clear-a11y/browser';
import type { ClearA11yConfigInput, ExpectedPage, Finding } from '@clear-a11y/core';
import { createScanner, type ScannerOptions } from '../scan.js';
import type { PageTitleView } from '../page-titles.js';
import type { PageLinksView } from '../incoming-link-titles.js';
import type { PageControlNames } from '../repeated-blocks.js';
import type { PageConsistencyView } from '../consistency.js';
import type { PageFormView } from '../form-journey.js';
import type { PageKeyboardParity } from '../state-parity.js';
import { createGapTally } from './gaps.js';
import { loadExpected } from './load.js';
import { pagePathOf } from './match.js';
import { applySitePasses } from './page-sets.js';
import { collectFindings } from './run.js';
import { scoreBenchmark } from './score.js';
import { shardExpected, type BenchmarkShard } from './shard.js';
import {
  addSettledTargetSizes,
  settledTargetSizes,
  type SettledTargetSize,
} from './target-size-settled.js';
import type { BenchmarkGaps, BenchmarkResult } from './types.js';

export interface FixtureBenchmarkOptions extends Omit<ScannerOptions, 'config'> {
  /** Directory with the fixture pages (served on localhost). */
  siteDir: string;
  /** Directory with the expected-findings JSON files. */
  expectedDir: string;
  config?: ClearA11yConfigInput;
  /**
   * Persona tasks (the `personas` config section), e.g. the contents of fixtures/personas.json.
   * Enables the persona engine on the pages the tasks match.
   */
  personas?: Record<string, unknown>;
  label?: string;
  /** Only pages whose path starts with this prefix. */
  filter?: string;
  /** Only this shard's share of the pages (after `filter`), see `shardExpected`. */
  shard?: BenchmarkShard;
  concurrency?: number;
  onPage?: (page: string, findings: number) => void;
}

/** What scanning the fixture pages produced, before scoring. */
export interface FixtureFindings {
  /** The expected pages that were scanned, in file order. */
  expected: ExpectedPage[];
  /**
   * Findings keyed by the fixture page they were reported on, after the page-set passes
   * (`applySitePasses`). Every scanned page has a key, with an empty list when nothing was found.
   */
  findingsByPage: Map<string, Finding[]>;
  gaps: BenchmarkGaps;
  /**
   * Reporting only (#562): axe-core target-size findings an engine-visual pass settled (ADR 0034),
   * keyed by fixture page. Never scored; the target-size disagreement list reads it.
   */
  targetSizeSettled: Map<string, SettledTargetSize[]>;
  /**
   * Reporting only (#193): keyboard parity per page view ("N of M mouse-reachable states reached
   * by keyboard"), keyed by fixture page, for pages where the parity step ran. Never scored.
   */
  keyboardParity: Map<string, PageKeyboardParity[]>;
}

/** Serves a fixture site on 127.0.0.1, scans every expected page and scores the result. */
export async function runFixtureBenchmark(
  options: FixtureBenchmarkOptions,
): Promise<BenchmarkResult> {
  const { expected, findingsByPage, gaps } = await collectFixtureFindings(options);
  const result = scoreBenchmark(expected, findingsByPage, { label: options.label });
  return { ...result, gaps };
}

/**
 * Serves a fixture site on 127.0.0.1 and scans every expected page (or one shard's share of them),
 * without scoring. A sharded run scores the merged findings of all its shards with
 * `scoreBenchmark`, so its numbers are computed on the whole page set.
 */
export async function collectFixtureFindings(
  options: FixtureBenchmarkOptions,
): Promise<FixtureFindings> {
  const filtered = (await loadExpected(options.expectedDir)).filter(
    (p) => !options.filter || p.page.startsWith(options.filter),
  );
  const expected = options.shard ? shardExpected(filtered, options.shard) : filtered;
  // Seeded barriers can include response headers (`<page>.headers.json`, #209).
  const server = await startStaticServer({ root: options.siteDir, headerFiles: true });
  const scanner = await createScanner({
    ...options,
    config: {
      ...options.config,
      ...(options.personas ? { personas: options.personas } : {}),
      output: { screenshots: false, ...options.config?.output },
    },
  });
  try {
    const base = server.url('/');
    const tally = createGapTally({
      pageOf: (u) => (u.startsWith(base) ? u.slice(base.length) : u),
    });
    // Title views per page, for the checks that compare the pages of a fixture set.
    const views = new Map<string, PageTitleView[]>();
    // Control names per page, for the repeated-block check across a fixture set.
    const names = new Map<string, PageControlNames[]>();
    // Links per page, for what other pages of a fixture set call each page (#203).
    const links = new Map<string, PageLinksView[]>();
    // Links, buttons and navigations per page, for the consistency checks across a set (#119).
    const consistency = new Map<string, PageConsistencyView[]>();
    // Forms per page, for the journey checks across a set (3.3.7, 3.3.4, #119).
    const forms = new Map<string, PageFormView[]>();
    // axe-core target-size findings engine-visual measured and passed (reporting only, #562).
    const settled = new Map<string, SettledTargetSize[]>();
    // Keyboard parity per page view (reporting only, #193).
    const parity = new Map<string, PageKeyboardParity[]>();
    const byPage = await collectFindings({
      expected,
      baseUrl: base,
      concurrency: options.concurrency,
      scan: async (url) => {
        const scan = await scanner.scanUrl(url);
        tally.add(scan);
        if (scan.titleViews?.length) views.set(pagePathOf(url, base), scan.titleViews);
        if (scan.controlNames?.length) names.set(pagePathOf(url, base), scan.controlNames);
        if (scan.pageLinks?.length) links.set(pagePathOf(url, base), scan.pageLinks);
        if (scan.consistencyViews?.length)
          consistency.set(pagePathOf(url, base), scan.consistencyViews);
        if (scan.formViews?.length) forms.set(pagePathOf(url, base), scan.formViews);
        if (scan.keyboardParity?.length) parity.set(pagePathOf(url, base), scan.keyboardParity);
        addSettledTargetSizes(
          settled,
          settledTargetSizes(scan.resolved ?? [], (u) => pagePathOf(u, base)),
        );
        return scan.findings;
      },
      onPage: (page, findings) => options.onPage?.(page, findings.length),
    });
    return {
      expected,
      findingsByPage: applySitePasses(
        byPage,
        expected,
        views,
        base,
        names,
        links,
        consistency,
        forms,
      ),
      gaps: tally.summary(),
      targetSizeSettled: settled,
      keyboardParity: parity,
    };
  } finally {
    await scanner.close();
    await server.close();
  }
}
