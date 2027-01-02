/**
 * The Top 25 list for the website's essay (#224), read from the docs post
 * (content/blog/top-25-wcag-failures.md), which stays the one source of the ranking: the essay
 * imports the post's text at build time and parses its "The top 25, one by one" table here, so a
 * rank or status changed in the post shows on the website with the next build.
 *
 * Plain string handling, no regular expressions: the input is our own markdown, and this stays
 * linear on any input. It throws, and so fails the build, when the table isn't where it should be or
 * doesn't hold the ranks in order: better than publishing a half-read list.
 */

export type FoundBy = 'people' | 'people and tools' | 'tools';
export type Top25Status = 'ahead' | 'on par' | 'gap';

export interface Top25Item {
  rank: number;
  /** The success criterion number, for example "1.4.3". */
  criterion: string;
  /** Its name, without the post's "(up from 4)" notes, for example "Contrast (minimum)". */
  name: string;
  /** Who usually finds it in audits. */
  foundBy: FoundBy;
  /** Clear A11Y against typical tools. */
  status: Top25Status;
}

export const TOP25_HEADING = '## The top 25, one by one';
const EXPECTED_ROWS = 25;

const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

/** "**1.4.3** Contrast (minimum) (up from 4)" -> { criterion: "1.4.3", name: "Contrast (minimum)" }. */
export function splitCriterion(cell: string): { criterion: string; name: string } {
  if (!cell.startsWith('**')) throw new Error(`Top 25: no bold criterion number in "${cell}".`);
  const close = cell.indexOf('**', 2);
  if (close < 0) throw new Error(`Top 25: unclosed bold criterion number in "${cell}".`);
  const criterion = cell.slice(2, close).trim();
  let name = cell.slice(close + 2).trim();
  // Drop a trailing rank note: "(up from 8)", "(down from 3)".
  const note = name.lastIndexOf(' (');
  if (note >= 0) {
    const tail = name.slice(note + 2);
    if (tail.startsWith('up from ') || tail.startsWith('down from ')) name = name.slice(0, note);
  }
  return { criterion, name };
}

function foundBy(cell: string): FoundBy {
  const v = cell.toLowerCase();
  if (v === 'people' || v === 'people and tools' || v === 'tools') return v;
  throw new Error(`Top 25: unknown "Usually found by" value "${cell}".`);
}

function status(cell: string): Top25Status {
  const v = cell.toLowerCase();
  if (v.startsWith('ahead')) return 'ahead';
  if (v.startsWith('on par')) return 'on par';
  if (v.startsWith('gap')) return 'gap';
  throw new Error(`Top 25: unknown status "${cell}".`);
}

/** The ranked list from the post's markdown. */
export function parseTop25(markdown: string): Top25Item[] {
  const lines = markdown.split('\n');
  const start = lines.findIndex((l) => l.trim() === TOP25_HEADING);
  if (start < 0) throw new Error(`Top 25: no "${TOP25_HEADING}" heading in the post.`);
  const headerAt = lines.findIndex((l, i) => i > start && l.trim().startsWith('| Rank'));
  if (headerAt < 0) throw new Error('Top 25: no table after the heading.');
  const header = cells(lines[headerAt] as string).map((h) => h.toLowerCase());
  const col = (name: string) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`Top 25: the table has no "${name}" column.`);
    return i;
  };
  const rankCol = col('rank');
  const criterionCol = col('criterion');
  const foundCol = col('usually found by');
  const statusCol = col('status');

  const items: Top25Item[] = [];
  // Skip the header and the |---| line; stop at the first line that isn't a table row.
  for (let i = headerAt + 2; i < lines.length; i++) {
    const line = (lines[i] as string).trim();
    if (!line.startsWith('|')) break;
    const row = cells(line);
    const rank = Number(row[rankCol]);
    if (!Number.isInteger(rank)) throw new Error(`Top 25: no rank in row "${line.slice(0, 80)}".`);
    items.push({
      rank,
      ...splitCriterion(row[criterionCol] ?? ''),
      foundBy: foundBy(row[foundCol] ?? ''),
      status: status(row[statusCol] ?? ''),
    });
  }
  if (items.length !== EXPECTED_ROWS)
    throw new Error(`Top 25: read ${items.length} rows, expected ${EXPECTED_ROWS}.`);
  items.forEach((item, i) => {
    if (item.rank !== i + 1) throw new Error(`Top 25: rank ${item.rank} where ${i + 1} belongs.`);
  });
  return items;
}

/** How many items each value of `key` has, in the order given. */
export function countBy<K extends 'foundBy' | 'status'>(
  items: readonly Top25Item[],
  key: K,
  values: readonly Top25Item[K][],
): Map<Top25Item[K], number> {
  return new Map(values.map((v) => [v, items.filter((item) => item[key] === v).length]));
}
