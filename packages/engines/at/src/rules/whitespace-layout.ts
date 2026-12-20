import type { RuleMeta } from '@clear-a11y/core';

export const whitespaceLayoutRule: RuleMeta = {
  id: 'at/whitespace-layout',
  engine: 'engine-at',
  wcag: ['1.3.1', '1.3.2'],
  tier: 'needs-review',
  title: 'Columns or a table made with spaces',
  description:
    'Plain text is lined up into a table or into columns with runs of spaces or tabs, in a <pre> block or with no-break spaces (F33, F34). Sighted users read down the columns; a screen reader reads each line straight across, so cells from different columns run together and nothing tells the user which column a value belongs to.',
  fix: 'Mark a table up as a <table> with <th> headers, and lay out columns of text with CSS (columns, grid or flexbox) so each column is one block of text in the DOM.',
};

/** Tabs stop every this many characters, as in a browser's `<pre>`. */
const TAB = 8;
/** At least this many spaces in a row separate two cells. */
const MIN_GAP = 2;
/** Lines that line up: at least this many in a row. */
const MIN_ROWS = 3;
/** Cells this long on average are columns of prose (F33), not a table (F34). */
const PROSE_CELL = 25;
/** Only so much text is read, so any input stays fast. */
const MAX_LINES = 60;
const MAX_LINE = 300;

/** Space characters people line columns up with (tabs are expanded first). */
const isSpace = (c: string) =>
  c === ' ' || c === '\u00a0' || c === '\u2007' || c === '\u2002' || c === '\u2003';
const hasWord = (s: string) => /[\p{L}\p{N}]/u.test(s);

export interface Cells {
  /** Where each cell starts, in characters from the start of the line. */
  starts: number[];
  cells: string[];
}

/** Splits one line at runs of two or more spaces (or a tab). Leading indentation is not a cell. */
export function cellsOf(line: string): Cells {
  const chars: string[] = [];
  for (const c of Array.from(line.slice(0, MAX_LINE))) {
    if (c === '\t') {
      // A tab always ends a cell, even when it moves only one column.
      do chars.push('\t');
      while (chars.length % TAB);
    } else chars.push(isSpace(c) ? ' ' : c);
  }
  const starts: number[] = [];
  const cells: string[] = [];
  let i = 0;
  while (i < chars.length) {
    while (i < chars.length && (chars[i] === ' ' || chars[i] === '\t')) i++;
    if (i >= chars.length) break;
    const start = i;
    let end = i;
    // A cell runs until a gap: two spaces, or a tab.
    while (end < chars.length) {
      if (chars[end] === '\t') break;
      if (chars[end] === ' ') {
        let k = end;
        while (k < chars.length && chars[k] === ' ') k++;
        if (k - end >= MIN_GAP || k >= chars.length) break;
        end = k;
        continue;
      }
      end++;
    }
    starts.push(start);
    cells.push(chars.slice(start, end).join('').trim());
    i = end;
  }
  return { starts, cells };
}

export interface WhitespaceColumns {
  /** F34: short cells, a table drawn with spaces. F33: long cells, columns of prose. */
  kind: 'table' | 'columns';
  /** Index of the first line of the aligned block in the lines passed in. */
  start: number;
  /** Number of lines in the block. */
  rows: number;
  /** Character positions where a column starts on most of the lines. */
  columns: number[];
  /** The block's cells, line by line. */
  cells: string[][];
}

/**
 * Pure analysis for at/whitespace-layout (F33, F34). `lines` are the lines of a block of text as
 * displayed (a `<pre>`, or text spaced with no-break spaces). Returns the first run of at least
 * three lines in a row that each split into two or more cells with words in them at gaps of two
 * or more spaces, where a cell starts at the same character position (give or take one) on at
 * least three of those lines and on at least 60% of them: columns that line up, made of spaces.
 * Null when nothing lines up. Parsed by hand over at most 60 lines of 300 characters.
 */
export function detectWhitespaceColumns(lines: readonly string[]): WhitespaceColumns | null {
  const rows = lines.slice(0, MAX_LINES).map(cellsOf);
  const tabular = (c: Cells) => c.cells.filter(hasWord).length >= 2;
  let i = 0;
  while (i < rows.length) {
    if (!tabular(rows[i]!)) {
      i++;
      continue;
    }
    let j = i;
    while (j < rows.length && tabular(rows[j]!)) j++;
    const block = rows.slice(i, j);
    if (block.length >= MIN_ROWS) {
      const columns = alignedStarts(block);
      if (columns.length) {
        const cells = block.map((r) => r.cells);
        const all = cells.flat();
        const average = all.reduce((n, c) => n + c.length, 0) / all.length;
        return {
          kind: average > PROSE_CELL ? 'columns' : 'table',
          start: i,
          rows: block.length,
          columns,
          cells,
        };
      }
    }
    i = j;
  }
  return null;
}

/** Cell starts (after each line's first cell) shared by enough lines of the block. */
function alignedStarts(block: readonly Cells[]): number[] {
  const need = Math.max(MIN_ROWS, Math.ceil(block.length * 0.6));
  const candidates = new Set(block.flatMap((r) => r.starts.slice(1)));
  const out: number[] = [];
  for (const s of [...candidates].sort((a, b) => a - b)) {
    if (out.some((o) => Math.abs(o - s) <= 1)) continue;
    const lines = block.filter((r) => r.starts.slice(1).some((x) => Math.abs(x - s) <= 1)).length;
    if (lines >= need) out.push(s);
  }
  return out;
}
