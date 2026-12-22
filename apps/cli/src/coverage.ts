import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  COVERAGE_SCHEMA_VERSION,
  CoverageReportSchema,
  resolveConfig,
  type ClearA11yConfig,
  type CoverageDiscoveryMethod,
  type CoverageReport,
} from '@clear-a11y/core';
import { readIndex, toCoverageHtml } from '@clear-a11y/reporter';
import {
  computeCoverage,
  DEFAULT_COVERAGE_MAX_AGE_DAYS,
  discoverPages,
  pagesInIndex,
  readConfigFile,
  readCoverageSample,
  type CoverageSample,
  type DiscoveredPages,
} from '@clear-a11y/runner';
import { InvalidArgumentError, type Command } from 'commander';
import { parseList } from './options.js';
import type { Io } from './program.js';

export const COVERAGE_FORMATS = ['json', 'html'] as const;
export type CoverageFormat = (typeof COVERAGE_FORMATS)[number];

export interface CoverageFlags {
  urls?: string;
  sample?: string;
  /** Commander sets this to false for `--no-discover`. */
  discover: boolean;
  maxAge?: number;
  index?: string;
  config?: string;
  out: string;
  format: CoverageFormat[];
}

/** What the command fetches with and the clock it reads. Tests pass fakes. */
export interface CoverageDeps {
  discover?: (site: string, config: ClearA11yConfig) => Promise<DiscoveredPages>;
  now?: () => Date;
}

const maxAgeArg = (v: string): number => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new InvalidArgumentError('expected a number of days');
  return n;
};

/** Validates `--format` for coverage (json, html). Throws on anything else. */
export function parseCoverageFormats(values: readonly string[]): CoverageFormat[] {
  const bad = values.filter((v) => !(COVERAGE_FORMATS as readonly string[]).includes(v));
  if (bad.length || values.length === 0)
    throw new Error(
      `Unknown coverage format "${bad.join('", "')}". Use ${COVERAGE_FORMATS.join(', ')}.`,
    );
  return [...new Set(values)] as CoverageFormat[];
}

const formatArg = (v: string): CoverageFormat[] => {
  try {
    return parseCoverageFormats(parseList(v));
  } catch (err) {
    throw new InvalidArgumentError((err as Error).message);
  }
};

/** The site as an http(s) URL. Throws with a readable message otherwise. */
export function parseSite(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`"${value}" is not a URL. Pass the site as http(s)://host/.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new Error(`"${value}" is not an http(s) URL.`);
  return url;
}

export interface UrlList {
  /** http(s) URLs on the site's origin, in file order. */
  urls: string[];
  /** Lines that are not http(s) URLs. */
  invalid: number;
  /** http(s) URLs on another origin, left out. */
  otherOrigin: number;
}

/**
 * Reads a `--urls` file: one URL per line; blank lines and lines starting with `#` are skipped.
 * Only URLs on the site's origin are kept, so the map stays about the site the user named.
 */
export function parseUrlList(text: string, site: URL): UrlList {
  const out: UrlList = { urls: [], invalid: 0, otherOrigin: 0 };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    let url: URL;
    try {
      url = new URL(line);
    } catch {
      out.invalid++;
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') out.invalid++;
    else if (url.origin !== site.origin) out.otherOrigin++;
    else out.urls.push(url.href);
  }
  return out;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Adds `clear-a11y coverage <site>` to the program. */
export function addCoverageCommand(program: Command, io: Io, deps: CoverageDeps = {}): void {
  program
    .command('coverage')
    .description(
      "Show which pages of a site your saved scans cover. Lists the site's pages (its sitemap and links, a --urls file, or the pages already in the scan index), compares every page view with the local scan index, and writes coverage.json and a self-contained, accessible coverage.html: each page view is covered, partial, stale or not scanned. Covered means someone checked it recently, not that it passes WCAG. Only fetches the site you name.",
    )
    .argument('<site>', 'the site, such as https://example.com/ (http or https)')
    .option(
      '--urls <file>',
      'use the URLs in this file (one per line) instead of discovering pages',
    )
    .option('--no-discover', 'use only the pages already in the scan index; fetch nothing')
    .option(
      '--sample <file>',
      "a sample.json from clear-a11y sample: show the pages it left out as represented by their template's sampled page once that page is scanned. Without --urls or --no-discover, the map lists the sample's pages and fetches nothing",
    )
    .option(
      '--max-age <days>',
      `scans older than this many days count as stale (default: ${DEFAULT_COVERAGE_MAX_AGE_DAYS})`,
      maxAgeArg,
    )
    .option('--index <file>', 'scan index to read (default: index.path from the config)')
    .option('-c, --config <file>', 'JSON config file: viewports, crawl settings, index path')
    .option('-o, --out <dir>', 'where coverage.json and coverage.html go', '.clear-a11y/coverage')
    .option('-f, --format <list>', 'output formats: json, html', formatArg, ['json', 'html'])
    .action(async (site: string, flags: CoverageFlags) => {
      const fail = (message: string) => {
        io.err(`clear-a11y coverage: ${message}\n`);
        io.setExitCode(1);
      };
      let siteUrl: URL;
      try {
        siteUrl = parseSite(site);
      } catch (err) {
        return fail((err as Error).message);
      }
      if (flags.urls && !flags.discover) return fail('use --urls or --no-discover, not both.');

      // Paths are relative to the project folder, like `history` and the index writers.
      const cwd = io.cwd ?? process.cwd();
      const config = resolveConfig(
        flags.config ? await readConfigFile(resolve(cwd, flags.config)) : {},
      );
      // Shown as given (it goes into coverage.json and coverage.html); read from the project folder.
      const indexPath = flags.index ?? config.index.path;
      const { entries, skipped } = await readIndex(resolve(cwd, indexPath));
      if (skipped > 0)
        io.err(
          `clear-a11y coverage: skipped ${plural(skipped, 'line')} of ${indexPath} that did not parse.\n`,
        );

      let sample: CoverageSample | undefined;
      if (flags.sample) {
        try {
          const text = await readFile(resolve(cwd, flags.sample), 'utf-8');
          sample = readCoverageSample(JSON.parse(text) as unknown, flags.sample);
        } catch (err) {
          return fail((err as Error).message);
        }
        let sampleOrigin: string | undefined;
        try {
          sampleOrigin = new URL(sample.site).origin;
        } catch {
          sampleOrigin = undefined;
        }
        if (sampleOrigin !== siteUrl.origin)
          return fail(`${flags.sample} is a sample of ${sample.site}, not ${siteUrl.origin}.`);
      }

      let pages: string[];
      let method: CoverageDiscoveryMethod;
      let capped = false;
      if (flags.urls) {
        const list = parseUrlList(await readFile(resolve(cwd, flags.urls), 'utf-8'), siteUrl);
        if (list.invalid)
          io.err(
            `clear-a11y coverage: skipped ${plural(list.invalid, 'line')} that are not http(s) URLs.\n`,
          );
        if (list.otherOrigin)
          io.err(
            `clear-a11y coverage: left out ${plural(list.otherOrigin, 'URL')} not on ${siteUrl.origin}.\n`,
          );
        pages = list.urls;
        method = 'urls';
      } else if (!flags.discover) {
        pages = pagesInIndex(entries, siteUrl.href);
        method = 'index';
      } else if (sample) {
        // The pages the sample was drawn from: a list of URLs, so nothing is fetched.
        pages = sample.pages.filter((p) => {
          try {
            return new URL(p).origin === siteUrl.origin;
          } catch {
            return false;
          }
        });
        capped = sample.capped;
        method = 'urls';
      } else {
        const found = await (deps.discover ?? discoverPages)(siteUrl.href, config);
        pages = found.pages;
        capped = found.capped;
        method = 'crawl';
      }

      const maxAgeDays = flags.maxAge ?? DEFAULT_COVERAGE_MAX_AGE_DAYS;
      const now = (deps.now ?? (() => new Date()))();
      const viewports = config.viewports.map((v) => v.name);
      const { summary, pages: covered } = computeCoverage(pages, entries, {
        viewports,
        now,
        maxAgeDays,
        ...(sample ? { representedBy: sample.coveredBy } : {}),
      });
      const report: CoverageReport = CoverageReportSchema.parse({
        v: COVERAGE_SCHEMA_VERSION,
        generatedAt: now.toISOString(),
        site: siteUrl.href,
        index: indexPath,
        maxAgeDays,
        viewports,
        discovery: { method, capped },
        ...(sample && flags.sample ? { sample: { file: flags.sample, seed: sample.seed } } : {}),
        summary,
        pages: covered,
      });

      const outDir = resolve(cwd, flags.out);
      await mkdir(outDir, { recursive: true });
      const written: string[] = [];
      for (const format of flags.format) {
        const path = join(outDir, `coverage.${format}`);
        await writeFile(
          path,
          format === 'json' ? JSON.stringify(report, null, 2) + '\n' : toCoverageHtml(report),
        );
        written.push(`Wrote ${format}: ${path}\n`);
      }

      io.out(
        `Coverage of ${siteUrl.href}: ${plural(summary.pages, 'page')}, ${plural(summary.views, 'page view')}. ` +
          `${summary.covered} covered, ${summary.partial} partial, ${summary.stale} stale, ${summary['not-scanned']} not scanned` +
          (summary.represented !== undefined
            ? ` (${summary.represented} of them represented by a scanned sampled page of the same template).\n`
            : '.\n'),
      );
      if (entries.every((e) => e.target !== 'url'))
        io.out(`The scan index ${indexPath} lists no URL scans yet.\n`);
      if (capped)
        io.out(
          `Discovery stopped at crawl.maxPages (${config.crawl.maxPages}); raise it in your config to list more pages.\n`,
        );
      for (const line of written) io.out(line);
    });
}
