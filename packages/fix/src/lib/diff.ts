/**
 * A unified diff of one file, in the format `git apply` and `patch -p1` accept. Small and
 * dependency-free: a line LCS over the changed middle of the file (common head and tail lines are
 * trimmed first), so the cost stays proportional to the size of the change.
 */

type Op = { kind: ' ' | '-' | '+'; text: string };

/** Above this many cells the middle is shown as one removed block and one added block. */
const MAX_LCS_CELLS = 4_000_000;

/**
 * A file's lines. A last line without a final newline carries NO_EOL, so it differs from the same
 * text with a newline (the change shows up in the diff) and prints the "No newline" marker.
 * Source files with NUL bytes are never read for fixes, so the marker can't clash.
 */
const NO_EOL = '\0';

function splitLines(text: string): string[] {
  if (text === '') return [];
  if (text.endsWith('\n')) return text.slice(0, -1).split('\n');
  const lines = text.split('\n');
  lines[lines.length - 1] += NO_EOL;
  return lines;
}

const plainText = (line: string) => (line.endsWith(NO_EOL) ? line.slice(0, -1) : line);

function lcsOps(a: readonly string[], b: readonly string[]): Op[] {
  if (a.length * b.length > MAX_LCS_CELLS)
    return [
      ...a.map((text) => ({ kind: '-' as const, text })),
      ...b.map((text) => ({ kind: '+' as const, text })),
    ];
  const n = a.length;
  const m = b.length;
  // lengths[i][j]: LCS length of a[i..] and b[j..], in one flat array.
  const lengths = new Uint32Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lengths[at(i, j)] =
        a[i] === b[j]
          ? (lengths[at(i + 1, j + 1)] as number) + 1
          : Math.max(lengths[at(i + 1, j)] as number, lengths[at(i, j + 1)] as number);
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ kind: ' ', text: a[i] as string });
      i++;
      j++;
    } else if ((lengths[at(i + 1, j)] as number) >= (lengths[at(i, j + 1)] as number))
      ops.push({ kind: '-', text: a[i++] as string });
    else ops.push({ kind: '+', text: b[j++] as string });
  }
  while (i < n) ops.push({ kind: '-', text: a[i++] as string });
  while (j < m) ops.push({ kind: '+', text: b[j++] as string });
  return ops;
}

/** Line operations turning `before` into `after`. */
export function diffLines(before: string, after: string): Op[] {
  const a = splitLines(before);
  const b = splitLines(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  return [
    ...a.slice(0, head).map((text) => ({ kind: ' ' as const, text })),
    ...lcsOps(a.slice(head, a.length - tail), b.slice(head, b.length - tail)),
    ...a.slice(a.length - tail).map((text) => ({ kind: ' ' as const, text })),
  ];
}

/** Lines added and removed. */
export function changeCounts(before: string, after: string): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const op of diffLines(before, after)) {
    if (op.kind === '+') added++;
    else if (op.kind === '-') removed++;
  }
  return { added, removed };
}

/** The added lines' text. */
export function addedLines(before: string, after: string): string[] {
  return diffLines(before, after)
    .filter((op) => op.kind === '+')
    .map((op) => plainText(op.text));
}

const range = (start: number, count: number) =>
  count === 1 ? `${start}` : `${count === 0 ? start - 1 : start},${count}`;

/**
 * `diff --git a/<path> b/<path>` for one changed file, with `context` lines around each change.
 * Returns "" when nothing changed.
 */
export function unifiedDiff(path: string, before: string, after: string, context = 3): string {
  if (before === after) return '';
  const ops = diffLines(before, after);

  // Group changes into hunks, merging changes closer than 2 * context lines.
  const changed = ops.map((op, i) => (op.kind !== ' ' ? i : -1)).filter((i) => i >= 0);
  const hunks: { from: number; to: number }[] = [];
  for (const i of changed) {
    const from = Math.max(0, i - context);
    const to = Math.min(ops.length - 1, i + context);
    const last = hunks[hunks.length - 1];
    if (last && from <= last.to + 1) last.to = Math.max(last.to, to);
    else hunks.push({ from, to });
  }

  const out = [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`];
  let lineA = 0;
  let lineB = 0;
  let cursor = 0;
  for (const h of hunks) {
    for (; cursor < h.from; cursor++) {
      const op = ops[cursor] as Op;
      if (op.kind !== '+') lineA++;
      if (op.kind !== '-') lineB++;
    }
    const body: string[] = [];
    let countA = 0;
    let countB = 0;
    const startA = lineA + 1;
    const startB = lineB + 1;
    for (; cursor <= h.to; cursor++) {
      const op = ops[cursor] as Op;
      body.push(`${op.kind}${plainText(op.text)}`);
      if (op.text.endsWith(NO_EOL)) body.push('\\ No newline at end of file');
      if (op.kind !== '+') {
        lineA++;
        countA++;
      }
      if (op.kind !== '-') {
        lineB++;
        countB++;
      }
    }
    out.push(`@@ -${range(startA, countA)} +${range(startB, countB)} @@`, ...body);
  }
  return `${out.join('\n')}\n`;
}
