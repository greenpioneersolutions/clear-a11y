import type { RuleMeta } from '@clear-a11y/core';

export const focusInvisibleRunRule: RuleMeta = {
  id: 'keyboard/focus-invisible-run',
  engine: 'engine-keyboard',
  wcag: ['2.4.3'],
  tier: 'likely',
  title: 'Tab goes through a run of stops nobody can see',
  description:
    'Two or more Tab presses in a row put focus on elements nobody can see, such as the links of a closed off-canvas menu or the slides of a carousel that are out of view. Keyboard and switch users press Tab and focus seems to vanish for several presses, so they lose their place in the page. Each element is also reported once by keyboard/focus-not-visible; this finding is about the order as a whole.',
  fix: 'Take hidden content out of the Tab order while it is hidden: `hidden`, `inert` or `visibility: hidden` on a closed menu, drawer or off-screen slide. If the content should be reachable, show it when it receives focus.',
};

/** Fewest consecutive invisible stops that count as a run. A single one is left to focus-not-visible. */
export const MIN_RUN = 2;

/**
 * Pure analysis for keyboard/focus-invisible-run. `hidden[i]` is true when walk stop `i` was
 * measured as out of sight while it had focus (keyboard/focus-not-visible's `hidden` indicator:
 * `invisibleFocusStop` said so and nothing else in the viewport changed). Returns each run of at
 * least `MIN_RUN` consecutive hidden stops as `[first, last]` walk indices, in walk order. Any
 * other stop, including one that wasn't measured, ends a run.
 */
export function detectFocusInvisibleRun(hidden: readonly boolean[]): [number, number][] {
  const runs: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= hidden.length; i++) {
    if (i < hidden.length && hidden[i]) {
      if (start < 0) start = i;
      continue;
    }
    if (start >= 0 && i - start >= MIN_RUN) runs.push([start, i - 1]);
    start = -1;
  }
  return runs;
}
