/**
 * `promise`, or a rejection after `ms`. With `extraMs`, the limit grows by what it returns when the
 * timer fires (the time an engine spent waiting for replays of a flow step, which isn't its own:
 * ADR 0035, Amendment 2), and the timer waits that much longer.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
  extraMs?: () => number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const start = Date.now();
  const timeout = new Promise<never>((_, reject) => {
    const arm = (wait: number) => {
      timer = setTimeout(() => {
        const due = ms + Math.max(0, extraMs?.() ?? 0);
        const elapsed = Date.now() - start;
        if (elapsed < due) arm(due - elapsed);
        else reject(new Error(`${label} timed out after ${ms}ms`));
      }, wait);
    };
    arm(ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
