/**
 * The guard against typed-in benchmark numbers (#218). Marketing pages quote benchmark results only
 * through `<BenchNumber>` (src/components/brand/BenchNumber.astro), which reads the committed
 * `bench-results/` at build time. `docs:generate` runs this over every marketing page source and
 * fails the build when one holds a number that looks like a benchmark result.
 *
 * What counts as one, in the page's text, attributes, strings and frontmatter (not in comments,
 * <style> or <script>):
 * - any percentage ("98.6%", "98.6 per cent");
 * - any ratio of two whole numbers ("708/718");
 * - a whole number in the same sentence as a benchmark word ("708 issues found", "recall on 113
 *   pages"), within one quoted string or text run;
 * - a `<Stat>` whose value has a digit and whose label has a benchmark word.
 * Decimals with no percent sign are read as version numbers (WCAG 2.2, 1.4.3) and skipped.
 *
 * It is a heuristic over our own source, so it can miss a number written in words; review catches
 * those. A number that matches but isn't a benchmark result (a goal, a figure from another source)
 * goes in `ALLOWED_NUMBERS` with the reason. An allowance that no longer matches is reported too, so
 * the list can't go stale.
 *
 * Plain string scanning rather than regular expressions: the input is our own source, but a scanner
 * stays linear on any input.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

/** A phrase that holds a number the guard would flag, allowed on purpose. */
export interface AllowedNumber {
  /** Path from `apps/docs/`, with forward slashes. */
  file: string;
  /** The exact text around the number, as it appears in the source. */
  text: string;
  /** Why it is not a benchmark result. */
  why: string;
}

export const ALLOWED_NUMBERS: readonly AllowedNumber[] = [
  {
    file: 'src/site/pages.ts',
    text: 'a goal of finding 80% or more',
    why: 'The recall target from AGENTS.md ("Mission"): a goal, not a measured result.',
  },
  {
    file: 'src/components/brand/FocusPath.astro',
    text: "goal = { value: '80%+', text: 'of what a human audit finds: the goal' }",
    why: 'The same recall target, labelled as the goal at the end of the focus path.',
  },
  {
    file: 'src/pages/what-we-believe/what-automation-still-misses.astro',
    text: 'a recall of 79.0% against 44.4%',
    why: 'InterA11y (arXiv 2610.39488, preprint, 29 October 2026): its recall against the strongest LLM-driven baseline. Not our benchmark.',
  },
  {
    file: 'src/pages/what-we-believe/what-automation-still-misses.astro',
    text: 'a precision of 93.1%',
    why: 'InterA11y (arXiv 2610.39488, preprint, 29 October 2026): its precision. Not our benchmark.',
  },
  {
    file: 'src/pages/what-we-believe/top-25-accessibility-failures.astro',
    text: '95.9% of them had detectable failures',
    why: 'The WebAIM Million 2026 (https://webaim.org/projects/million/, tested February 2026): share of the top million home pages with detected WCAG failures. Not our benchmark.',
  },
  {
    file: 'src/pages/why-it-matters.astro',
    text: 'value="16%"',
    why: 'WHO Disability fact sheet (https://www.who.int/news-room/fact-sheets/detail/disability-and-health, 1 December 2026): share of the world population with a significant disability. Not our benchmark.',
  },
  {
    file: 'src/pages/why-it-matters.astro',
    text: 'value="95.9%"',
    why: 'The WebAIM Million 2026 (https://webaim.org/projects/million/, tested February 2026): share of the top million home pages with detected WCAG failures. Not our benchmark.',
  },
  {
    file: 'src/pages/why-it-matters.astro',
    text: 'Directive (EU) 2019/882',
    why: 'The European Accessibility Act: the directive number, not a ratio.',
  },
  {
    file: 'src/pages/vision.astro',
    text: 'finds 80% or more of what a human accessibility audit finds',
    why: 'The recall target from AGENTS.md ("Mission"), stated as the goal on the Vision page.',
  },
  {
    file: 'src/pages/index.astro',
    text: 'value="16%"',
    why: 'WHO Disability fact sheet (https://www.who.int/news-room/fact-sheets/detail/disability-and-health, 1 December 2026): share of the world population with a significant disability. Not our benchmark.',
  },
  {
    file: 'src/pages/index.astro',
    text: 'value="95.9%"',
    why: 'The WebAIM Million 2026 (https://webaim.org/projects/million/, tested February 2026): share of the top million home pages with detected WCAG failures. Not our benchmark.',
  },
  {
    file: 'src/pages/index.astro',
    text: 'value="57%"',
    why: "Deque's Automated Accessibility Coverage Report (https://www.deque.com/automated-accessibility-testing-coverage/, 57.38% of issues by volume): the best published rules-scanner figure. Not our benchmark.",
  },
];

/** Words that make a whole number in the same sentence read as a benchmark result. Lower case. */
export const BENCH_WORDS: readonly string[] = [
  'recall',
  'precision',
  'benchmark',
  'bench-results',
  'seeded',
  'fixture',
  'expected issue',
  'issues',
  'barriers',
  'findings',
  'false positive',
  'noise',
  'coverage',
  'external baseline',
  'outside source',
  'test pages',
  'success criteria',
  'wcag criteria',
  'found',
  'caught',
  'catches',
];

/** Where marketing page sources live, from `apps/docs/`, and what is skipped. */
export const MARKETING_SOURCES = {
  dirs: ['src/pages', 'src/components/brand', 'src/components/site', 'src/layouts', 'src/site'],
  extensions: ['.astro', '.ts', '.md', '.mdx'],
  skip: [
    // Contributor pages that use the brand styles, not marketing pages.
    'src/pages/contributing/',
    // The one component allowed to show a benchmark number, and its data module.
    'src/components/brand/BenchNumber.astro',
    'src/site/bench.ts',
  ],
} as const;

const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
const isWordChar = (c: string | undefined) =>
  c !== undefined && (isDigit(c) || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_');

/** Replaces `from` ... `to` (inclusive) with spaces, keeping line breaks, so offsets stay put. */
function blankBetween(src: string, lower: string, from: string, to: string): string {
  let out = src;
  let at = lower.indexOf(from);
  while (at >= 0) {
    const end = lower.indexOf(to, at + from.length);
    const stop = end < 0 ? src.length : end + to.length;
    out = out.slice(0, at) + out.slice(at, stop).replace(/[^\n]/g, ' ') + out.slice(stop);
    at = end < 0 ? -1 : lower.indexOf(from, stop);
  }
  return out;
}

/** Lines whose first non-space characters are `//`, blanked. URLs inside strings are kept. */
function blankLineComments(src: string): string {
  return src
    .split('\n')
    .map((line) => (line.trimStart().startsWith('//') ? ' '.repeat(line.length) : line))
    .join('\n');
}

/** The source with comments, <style> and <script> blanked out (same length, same lines). */
export function visibleSource(src: string): string {
  let out = src;
  for (const [from, to] of [
    ['<style', '</style>'],
    ['<script', '</script>'],
    ['<!--', '-->'],
    ['/*', '*/'],
  ] as const)
    out = blankBetween(out, out.toLowerCase(), from, to);
  return blankLineComments(out);
}

/** Characters that end a quoted string or a run of text, for the sentence window. */
const SEGMENT_END = new Set(['<', '>', '"', "'", '`', '{', '}']);
const SENTENCE_END = new Set(['.', '?', '!']);
const isSpace = (c: string | undefined) => c === ' ' || c === '\n';

/** How far the sentence window reaches on each side, so a long run of text stays linear. */
const WINDOW = 240;

/**
 * The sentence around `start`..`end`: bounded by a segment end, a blank line or ". ", and at most
 * `WINDOW` characters on each side.
 */
function sentenceAround(text: string, start: number, end: number): string {
  const min = Math.max(0, start - WINDOW);
  const max = Math.min(text.length, end + WINDOW);
  let a = start;
  while (a > min) {
    const c = text[a - 1];
    if (SEGMENT_END.has(c as string)) break;
    if (c === '\n' && text[a - 2] === '\n') break;
    if (isSpace(c) && SENTENCE_END.has(text[a - 2] as string)) break;
    a--;
  }
  let b = end;
  while (b < max) {
    const c = text[b];
    if (SEGMENT_END.has(c as string)) break;
    if (c === '\n' && text[b + 1] === '\n') break;
    if (SENTENCE_END.has(c as string) && isSpace(text[b + 1])) break;
    b++;
  }
  return text.slice(a, b).toLowerCase();
}

const hasBenchWord = (s: string) => BENCH_WORDS.some((w) => s.includes(w));

interface NumberToken {
  start: number;
  end: number;
  kind: 'percent' | 'ratio' | 'integer';
}

/**
 * The numbers in `text` that read as numbers in prose: percentages, ratios of whole numbers and
 * whole numbers. Digits that are part of a name or a unit (h2, ca-space-5, 16rem, #1a5fb4), paths
 * (2026/12/01/) and dotted decimals without a percent sign (WCAG 2.2, 1.4.3) are skipped.
 */
export function numberTokens(text: string): NumberToken[] {
  const out: NumberToken[] = [];
  const digits = (from: number) => {
    let j = from;
    while (isDigit(text[j])) j++;
    return j;
  };
  let i = 0;
  while (i < text.length) {
    if (!isDigit(text[i])) {
      i++;
      continue;
    }
    const start = i;
    const prev = text[i - 1];
    let j = digits(i);
    // Thousands groups: "1,234".
    while (text[j] === ',' && isDigit(text[j + 1]) && digits(j + 1) - (j + 1) === 3)
      j = digits(j + 1);
    let decimals = 0;
    while (text[j] === '.' && isDigit(text[j + 1])) {
      j = digits(j + 1);
      decimals++;
    }
    i = j;
    const glued = isWordChar(prev) || prev === '-' || prev === '#' || prev === '.' || prev === '/';
    if (glued || isWordChar(text[j])) continue;
    const after = text.slice(j, j + 9).toLowerCase();
    if (text[j] === '%') out.push({ start, end: (i = j + 1), kind: 'percent' });
    else if (after.startsWith(' percent')) out.push({ start, end: (i = j + 8), kind: 'percent' });
    else if (after.startsWith(' per cent')) out.push({ start, end: (i = j + 9), kind: 'percent' });
    else if (text[j] === '/' && isDigit(text[j + 1])) {
      i = digits(j + 1);
      if (decimals === 0 && !isWordChar(text[i]) && text[i] !== '/')
        out.push({ start, end: i, kind: 'ratio' });
    } else if (decimals === 0) out.push({ start, end: j, kind: 'integer' });
  }
  return out;
}

/** Each `<Stat ...>` tag whose value has a digit and whose label has a benchmark word. */
function benchStats(text: string): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  let at = text.indexOf('<Stat');
  while (at >= 0) {
    const close = text.indexOf('>', at);
    const end = close < 0 ? text.length : close + 1;
    const tag = text.slice(at, end);
    const attr = (name: string) => {
      const k = tag.indexOf(`${name}=`);
      if (k < 0) return '';
      const q = tag[k + name.length + 1];
      if (q !== '"' && q !== "'") return '';
      const stop = tag.indexOf(q, k + name.length + 2);
      return tag.slice(k + name.length + 2, stop < 0 ? tag.length : stop);
    };
    const value = attr('value');
    if ([...value].some(isDigit) && hasBenchWord(attr('label').toLowerCase()))
      out.push({ start: at, end });
    at = text.indexOf('<Stat', end);
  }
  return out;
}

/** The 1-based line of each offset, from a table of line starts (binary search). */
function lineFinder(text: string): (offset: number) => number {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/**
 * Problems for one marketing page source, one line each: `<file>:<line>: "<number>" ...`. `file` is
 * the path from `apps/docs/` and picks the allowances that apply.
 */
export function findTypedBenchNumbers(
  file: string,
  source: string,
  allowed: readonly AllowedNumber[] = ALLOWED_NUMBERS,
): string[] {
  const text = visibleSource(source);
  const lineOf = lineFinder(text);
  const allowedRanges: Array<[number, number]> = [];
  for (const a of allowed.filter((x) => x.file === file)) {
    for (let at = text.indexOf(a.text); at >= 0; at = text.indexOf(a.text, at + a.text.length))
      allowedRanges.push([at, at + a.text.length]);
  }
  const isAllowed = (s: number, e: number) => allowedRanges.some(([a, b]) => s >= a && e <= b);
  const fix =
    'Quote it with <BenchNumber metric="..."> (src/components/brand/BenchNumber.astro), which reads bench-results at build time, or, if it is not a benchmark result, add it to ALLOWED_NUMBERS in apps/docs/scripts/lib/bench-guard.ts with the reason.';

  const problems: string[] = [];
  for (const t of numberTokens(text)) {
    if (isAllowed(t.start, t.end)) continue;
    const flagged =
      t.kind === 'percent' ||
      t.kind === 'ratio' ||
      hasBenchWord(sentenceAround(text, t.start, t.end));
    if (flagged)
      problems.push(
        `${file}:${lineOf(t.start)}: "${text.slice(t.start, t.end)}" looks like a benchmark number typed into a marketing page. ${fix}`,
      );
  }
  for (const s of benchStats(text)) {
    if (isAllowed(s.start, s.end)) continue;
    problems.push(
      `${file}:${lineOf(s.start)}: a <Stat> with a number and a benchmark label. ${fix}`,
    );
  }
  return problems;
}

/** Allowances whose text no longer appears in their file (`sources` maps file to content). */
export function unusedAllowances(
  sources: ReadonlyMap<string, string>,
  allowed: readonly AllowedNumber[] = ALLOWED_NUMBERS,
): string[] {
  return allowed
    .filter((a) => !visibleSource(sources.get(a.file) ?? '').includes(a.text))
    .map(
      (a) =>
        `apps/docs/scripts/lib/bench-guard.ts: ALLOWED_NUMBERS has "${a.text}" for ${a.file}, which no longer holds it. Remove the entry.`,
    );
}

const toPosix = (p: string) => p.split(sep).join('/');

/** Every marketing page source under `appRoot` (apps/docs), by path from it, in a stable order. */
export async function readMarketingSources(appRoot: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const dir of MARKETING_SOURCES.dirs) {
    let entries: string[];
    try {
      entries = (await readdir(join(appRoot, dir), { recursive: true })).map(String);
    } catch {
      continue;
    }
    for (const entry of entries.sort()) {
      const rel = toPosix(relative(appRoot, join(appRoot, dir, entry)));
      if (!MARKETING_SOURCES.extensions.some((ext) => rel.endsWith(ext))) continue;
      if (rel.endsWith('.test.ts')) continue;
      if (MARKETING_SOURCES.skip.some((s) => (s.endsWith('/') ? rel.startsWith(s) : rel === s)))
        continue;
      files.set(rel, await readFile(join(appRoot, rel), 'utf-8'));
    }
  }
  return files;
}

/** Every problem across the marketing page sources, for docs:generate. */
export async function checkMarketingSources(appRoot: string): Promise<string[]> {
  const sources = await readMarketingSources(appRoot);
  const problems = [...sources].flatMap(([file, src]) =>
    findTypedBenchNumbers(file, src).map((p) => `apps/docs/${p}`),
  );
  return [...problems, ...unusedAllowances(sources)];
}
