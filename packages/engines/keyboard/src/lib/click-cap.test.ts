import type { PageContext } from '@clear-a11y/browser';
import type { IncompletePageReason } from '@clear-a11y/core';
import { clickNotFocusableRule } from '../rules/click-not-focusable.js';
import { checkClickable, Findings } from './engine.js';
import { clickReadCapped, collectClickCandidates } from './listeners.js';
import { parseKeyboardOptions } from './options.js';
import type { WalkResult } from './walker.js';

vi.mock('./listeners.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./listeners.js')>()),
  collectClickCandidates: vi.fn(),
}));
const collect = vi.mocked(collectClickCandidates);

describe('clickReadCapped', () => {
  const read = { listenerTargets: 0, poolFull: false, candidates: 0 };
  it('is false for a read under the limit', () => {
    expect(clickReadCapped({ ...read, listenerTargets: 3, candidates: 5 }, 300)).toBe(false);
  });
  it('counts a read that fills the limit', () => {
    expect(clickReadCapped({ ...read, candidates: 300 }, 300)).toBe(true);
  });
  it('is true when listener targets past the limit went unmarked', () => {
    expect(clickReadCapped({ ...read, listenerTargets: 301, candidates: 10 }, 300)).toBe(true);
  });
  it('is true when the element sweep stopped at its limit', () => {
    expect(clickReadCapped({ ...read, poolFull: true, candidates: 10 }, 300)).toBe(true);
  });
});

describe('checkClickable cap', () => {
  const walk: WalkResult = { stops: [], sequence: [], end: 'wrapped', fromTop: true };
  function setup() {
    const reports: { reason: IncompletePageReason; ruleId?: string }[] = [];
    // Only the fields checkClickable and Findings read; a full PageContext needs a browser.
    const ctx = {
      page: {},
      config: { output: { screenshots: false } },
      log: { debug: () => undefined },
      reportIncomplete: (reason: IncompletePageReason, options?: { ruleId?: string }) =>
        reports.push({ reason, ...options }),
    } as unknown as PageContext;
    const out = new Findings(ctx, { url: 'http://x/', state: 'default', viewport: 'desktop' }, 10);
    return { ctx, out, reports };
  }

  it('reports cap for click-not-focusable only when the read was cut', async () => {
    collect.mockResolvedValueOnce({ candidates: [], truncated: true });
    const { ctx, out, reports } = setup();
    await checkClickable(ctx, walk, parseKeyboardOptions({}), out);
    expect(reports).toEqual([{ reason: 'cap', ruleId: clickNotFocusableRule.id }]);
  });

  it('reports nothing for a complete read', async () => {
    collect.mockResolvedValueOnce({ candidates: [], truncated: false });
    const { ctx, out, reports } = setup();
    await checkClickable(ctx, walk, parseKeyboardOptions({}), out);
    expect(reports).toEqual([]);
  });
});
