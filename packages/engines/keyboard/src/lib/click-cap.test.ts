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
  const read = { listenersLeft: false, poolFull: false };
  it('is false when nothing that could be a finding was left (an exact fill included)', () => {
    expect(clickReadCapped(read)).toBe(false);
  });
  it('is true when listener targets that could be findings were left unmarked', () => {
    expect(clickReadCapped({ ...read, listenersLeft: true })).toBe(true);
  });
  it('is true when the element sweep found more candidates than the limit', () => {
    expect(clickReadCapped({ ...read, poolFull: true })).toBe(true);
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

  it('reports click-not-focusable incomplete when the candidate read fails', async () => {
    collect.mockRejectedValueOnce(new Error('page crashed'));
    const { ctx, out, reports } = setup();
    await checkClickable(ctx, walk, parseKeyboardOptions({}), out);
    expect(reports).toEqual([{ reason: 'incomplete', ruleId: clickNotFocusableRule.id }]);
  });

  it('reports nothing for a complete read', async () => {
    collect.mockResolvedValueOnce({ candidates: [], truncated: false });
    const { ctx, out, reports } = setup();
    await checkClickable(ctx, walk, parseKeyboardOptions({}), out);
    expect(reports).toEqual([]);
  });
});
