/**
 * Runs `step` on each item in order until `deadline` (epoch ms) has passed. Returns how many
 * items ran and whether the time budget ran out before the last one.
 */
export async function forEachWithinBudget<T>(
  items: readonly T[],
  deadline: number,
  step: (item: T) => Promise<void>,
  now: () => number = Date.now,
): Promise<{ done: number; exhausted: boolean }> {
  let done = 0;
  for (const item of items) {
    if (now() > deadline) return { done, exhausted: true };
    await step(item);
    done++;
  }
  return { done, exhausted: false };
}

/** True when a crawl returned as many pages as its limit, so it may have stopped early. */
export function crawlReachedLimit(pages: number, maxPages: number): boolean {
  return pages >= maxPages;
}
