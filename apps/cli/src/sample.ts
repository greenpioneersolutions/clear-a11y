import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { resolveConfig, type ClearA11yConfig } from '@clear-a11y/core';
import {
  readConfigFile,
  sampleSite,
  type SampleSiteOptions,
  type SiteSample,
} from '@clear-a11y/runner';
import { InvalidArgumentError, type Command } from 'commander';
import { parseSite, parseUrlList } from './coverage.js';
import { parseList } from './options.js';
import type { Io } from './program.js';

/** Version of `sample.json`. */
export const SAMPLE_FILE_VERSION = 1;

export interface SampleFlags {
  essential?: string[];
  perTemplate: 1 | 2;
  random: number;
  seed?: string;
  urls?: string;
  config?: string;
  out: string;
}

/** What the command fetches with, its clock and its seed source. Tests pass fakes. */
export interface SampleDeps {
  sample?: (
    site: string,
    config: ClearA11yConfig,
    options: SampleSiteOptions,
  ) => Promise<SiteSample>;
  now?: () => Date;
  /** A fresh seed when `--seed` isn't given. Default: 8 random hex characters. */
  seed?: () => string;
}

const perTemplateArg = (v: string): 1 | 2 => {
  if (v !== '1' && v !== '2') throw new InvalidArgumentError('expected 1 or 2');
  return Number(v) as 1 | 2;
};

const percentArg = (v: string): number => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100)
    throw new InvalidArgumentError('expected a percentage from 0 to 100');
  return n;
};

const seedArg = (v: string): string => {
  if (!/^[\w.-]{1,64}$/.test(v))
    throw new InvalidArgumentError('use up to 64 letters, digits, ".", "-" or "_"');
  return v;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One line per sampled page for `sample.txt`, ready for `clear-a11y scan $(cat sample.txt)`. */
export function sampleList(sample: Pick<SiteSample, 'sample'>): string {
  return sample.sample.map((p) => `${p.url}\n`).join('');
}

/** The summary the command prints. */
export function describeSample(s: SiteSample): string {
  const lines = [
    `Sample of ${s.site}: ${plural(s.sample.length, 'page')} of ${plural(s.pages, 'page')}, ` +
      `${plural(s.templates.length, 'template')}. Seed: ${s.seed}.`,
  ];
  for (const p of s.sample) {
    const why = p.reasons.map((r) => (r === 'common' && p.kind ? `${r} (${p.kind})` : r));
    lines.push(`  ${p.url}  [${p.template}] ${why.join(', ')}`);
  }
  const covered = Object.keys(s.coveredBy).length;
  if (covered)
    lines.push(
      `${plural(covered, 'other page')} ${covered === 1 ? 'is' : 'are'} covered by a sampled page of the same template (see sample.json).`,
    );
  return lines.join('\n') + '\n';
}

/** Adds `clear-a11y sample <site>` to the program. */
export function addSampleCommand(program: Command, io: Io, deps: SampleDeps = {}): void {
  program
    .command('sample')
    .description(
      "Propose a WCAG-EM style page sample for a site, so an audit tests a few pages of each kind instead of all of them. Finds the site's pages (its sitemap and links, or a --urls file), groups them into templates by their DOM structure and URL pattern, and picks the home, contact, help, legal and accessibility statement pages, the --essential pages, one or two pages of each template, and a seeded random extra 10%. Writes sample.json (templates, sample, which page covers which) and sample.txt (the sampled URLs, one per line). Only fetches the site you name.",
    )
    .argument('<site>', 'the site, such as https://example.com/ (http or https)')
    .option(
      '--essential <list>',
      'pages of essential flows to always include, as URLs or paths on the site (comma-separated), e.g. /cart,/checkout',
      (v: string) => parseList(v),
    )
    .option('--per-template <n>', 'representatives per template: 1 or 2', perTemplateArg, 1)
    .option(
      '--random <percent>',
      'random extra pages, as a percentage of the structured sample (rounded up)',
      percentArg,
      10,
    )
    .option(
      '--seed <text>',
      'seed for the random pages (default: a new one, printed); reuse it to get the same sample again',
      seedArg,
    )
    .option(
      '--urls <file>',
      'use the URLs in this file (one per line) instead of discovering pages',
    )
    .option('-c, --config <file>', 'JSON config file: crawl settings, timeouts, auth')
    .option('-o, --out <dir>', 'where sample.json and sample.txt go', '.clear-a11y/sample')
    .action(async (site: string, flags: SampleFlags) => {
      const fail = (message: string) => {
        io.err(`clear-a11y sample: ${message}\n`);
        io.setExitCode(1);
      };
      let siteUrl: URL;
      try {
        siteUrl = parseSite(site);
      } catch (err) {
        return fail((err as Error).message);
      }
      const seed = flags.seed ?? (deps.seed ?? defaultSeed)();

      const cwd = io.cwd ?? process.cwd();
      const config = resolveConfig(
        flags.config ? await readConfigFile(resolve(cwd, flags.config)) : {},
      );

      let urls: string[] | undefined;
      if (flags.urls) {
        const list = parseUrlList(await readFile(resolve(cwd, flags.urls), 'utf-8'), siteUrl);
        if (list.invalid)
          io.err(
            `clear-a11y sample: skipped ${plural(list.invalid, 'line')} that are not http(s) URLs.\n`,
          );
        if (list.otherOrigin)
          io.err(
            `clear-a11y sample: left out ${plural(list.otherOrigin, 'URL')} not on ${siteUrl.origin}.\n`,
          );
        urls = list.urls;
      }

      const options: SampleSiteOptions = {
        seed,
        perTemplate: flags.perTemplate,
        randomShare: flags.random / 100,
        ...(flags.essential ? { essential: flags.essential } : {}),
        ...(urls ? { urls } : {}),
      };
      let result: SiteSample;
      try {
        result = await (deps.sample ?? sampleSite)(siteUrl.href, config, options);
      } catch (err) {
        return fail((err as Error).message);
      }

      const now = (deps.now ?? (() => new Date()))();
      const outDir = resolve(cwd, flags.out);
      await mkdir(outDir, { recursive: true });
      const json = join(outDir, 'sample.json');
      const txt = join(outDir, 'sample.txt');
      await writeFile(
        json,
        JSON.stringify(
          { v: SAMPLE_FILE_VERSION, generatedAt: now.toISOString(), ...result },
          null,
          2,
        ) + '\n',
      );
      await writeFile(txt, sampleList(result));

      io.out(describeSample(result));
      if (result.unreadable.length)
        io.out(
          `${plural(result.unreadable.length, 'page')} didn't load, so ${result.unreadable.length === 1 ? 'it was' : 'they were'} grouped by URL pattern only.\n`,
        );
      if (result.discovery.capped)
        io.out(
          `Discovery stopped at crawl.maxPages (${config.crawl.maxPages}); raise it in your config to sample from more pages.\n`,
        );
      io.out(`Wrote json: ${json}\nWrote list: ${txt}\n`);
      io.out(
        `Same pages and --seed ${seed} give the same sample. Scan it with: clear-a11y scan $(cat ${flags.out}/sample.txt)\n`,
      );
    });
}

function defaultSeed(): string {
  return randomBytes(4).toString('hex');
}
