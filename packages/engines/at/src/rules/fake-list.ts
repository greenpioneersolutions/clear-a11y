import type { RuleMeta } from '@clear-a11y/core';

export const fakeListRule: RuleMeta = {
  id: 'at/fake-list',
  engine: 'engine-at',
  wcag: ['1.3.1'],
  tier: 'likely',
  title: 'Lines styled as a list but not marked up as one',
  description:
    'Consecutive lines start with a bullet character ("•", "*", "-") or with 1., 2., 3., so they look like a list, but they are lines of text separated by <br> or separate paragraphs. Screen readers don\'t announce a list or how many items it has, and list navigation skips it.',
  fix: 'Mark the items up as a list: <ul> with <li> for bullets, <ol> with <li> for numbered steps. Remove the typed bullets and numbers; the list adds them, and CSS can change how they look.',
};

/**
 * Bullets that are only ever bullets: two lines in a row are enough. A run of them ("•••• 4242",
 * a masked card number or password) is not a bullet.
 */
const GLYPH = /^([•◦▪▫●○■□‣⁃])(?![•◦▪▫●○■□‣⁃])\s*\S/u;
/** Characters that are bullets at the start of a line but also dashes in prose: three in a row. */
const ASCII = /^([*\-–—])\s+\S/u;
const NUMBERED = /^(\d{1,2})[.)]\s+\S/u;

export interface FakeListRun {
  /** Index of the first item in the lines passed in. */
  start: number;
  /** Number of items. */
  count: number;
  /** The bullet character, or "1." for a numbered list. */
  marker: string;
}

/** The marker a line starts with, or null. Numbered lines return their number. */
function markerOf(line: string): { bullet: string; min: number } | { number: number } | null {
  const glyph = GLYPH.exec(line);
  if (glyph) return { bullet: glyph[1]!, min: 2 };
  const ascii = ASCII.exec(line);
  if (ascii) return { bullet: ascii[1]!, min: 3 };
  const num = NUMBERED.exec(line);
  if (num) return { number: Number(num[1]) };
  return null;
}

/**
 * Pure analysis for at/fake-list. `lines` are the lines of text a sighted reader sees in one
 * block, in order (split at `<br>` and at block boundaries); `null` marks a break that ends a run
 * (a nested block of several lines, a list, a table). Returns the first run of list-like lines:
 * two or more lines with the same bullet glyph (`•`), three or more with the same `*` or dash
 * (dashes also start lines of dialogue), or two or more numbered `1.`, `2.` … in order from 1.
 */
export function detectFakeList(lines: ReadonlyArray<string | null>): FakeListRun | null {
  let run: { start: number; count: number; key: string; min: number; next?: number } | null = null;
  const done = (r: typeof run) =>
    r && r.count >= r.min ? { start: r.start, count: r.count, marker: r.key } : null;
  for (let i = 0; i <= lines.length; i++) {
    const line = i < lines.length ? lines[i] : null;
    const m = line == null ? null : markerOf(line.trim());
    const continues =
      run &&
      m &&
      ('number' in m ? run.key === '1.' && m.number === run.next : run.key === m.bullet);
    if (continues) {
      run!.count++;
      if (run!.next !== undefined) run!.next++;
      continue;
    }
    const found = done(run);
    if (found) return found;
    run = null;
    if (!m) continue;
    if ('number' in m) {
      if (m.number === 1) run = { start: i, count: 1, key: '1.', min: 2, next: 2 };
    } else run = { start: i, count: 1, key: m.bullet, min: m.min };
  }
  return null;
}
