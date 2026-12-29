import type { PageContext } from '@clear-a11y/browser';
import type { IncompletePageReason } from '@clear-a11y/core';
import { windowOpenedOnLoadRule } from '../rules/window-opened-on-load.js';
import { checkWindowsOnLoad } from './load-windows.js';

describe('checkWindowsOnLoad on a recorded flow step', () => {
  it('never loads the page again and reports the rule as not checked (ADR 0035)', async () => {
    const reports: { reason: IncompletePageReason; ruleId?: string }[] = [];
    const goto = vi.fn();
    const restore = vi.fn();
    // Only the fields the check reads; a page that is loaded again would call `goto`.
    const ctx = {
      flowStep: true,
      url: 'http://localhost/checkout',
      page: { goto, url: () => 'http://localhost/checkout' },
      restore,
      reportIncomplete: (reason: IncompletePageReason, opts?: { ruleId?: string }) =>
        reports.push({ reason, ...(opts?.ruleId ? { ruleId: opts.ruleId } : {}) }),
    } as unknown as PageContext;
    expect(await checkWindowsOnLoad(ctx, 5_000)).toEqual([]);
    expect(goto).not.toHaveBeenCalled();
    expect(restore).not.toHaveBeenCalled();
    expect(reports).toEqual([{ reason: 'incomplete', ruleId: windowOpenedOnLoadRule.id }]);
  });
});
