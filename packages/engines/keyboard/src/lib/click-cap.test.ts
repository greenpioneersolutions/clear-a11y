import { getCdpSession, type Page, type PageContext } from '@clear-a11y/browser';
import type { IncompletePageReason } from '@clear-a11y/core';
import { clickNotFocusableRule } from '../rules/click-not-focusable.js';
import { checkClickable, Findings } from './engine.js';
import { clickReadCapped, collectClickCandidates, markListenerTargets } from './listeners.js';
import { parseKeyboardOptions } from './options.js';
import type { WalkResult } from './walker.js';

vi.mock('./listeners.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./listeners.js')>()),
  collectClickCandidates: vi.fn(),
}));
const collect = vi.mocked(collectClickCandidates);

vi.mock('@clear-a11y/browser', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@clear-a11y/browser')>()),
  getCdpSession: vi.fn(),
}));
const getCdp = vi.mocked(getCdpSession);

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
    collect.mockResolvedValueOnce({ candidates: [], truncated: true, listenersFailed: false });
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
    collect.mockResolvedValueOnce({ candidates: [], truncated: false, listenersFailed: false });
    const { ctx, out, reports } = setup();
    await checkClickable(ctx, walk, parseKeyboardOptions({}), out);
    expect(reports).toEqual([]);
  });

  it('reports incomplete when the listener read failed, and still adds sweep findings', async () => {
    collect.mockResolvedValueOnce({
      candidates: [
        {
          selector: '#x',
          name: 'Buy',
          html: '<div id="x" onclick="go()">Buy</div>',
          hasListener: false,
          hasOnclick: true,
          pointerCursor: false,
          focusableNearby: false,
          visible: true,
        },
      ],
      truncated: false,
      listenersFailed: true,
    });
    const { ctx, out, reports } = setup();
    await checkClickable(ctx, walk, parseKeyboardOptions({}), out);
    expect(reports).toEqual([{ reason: 'incomplete', ruleId: clickNotFocusableRule.id }]);
    expect(out.list.length).toBe(1);
  });
});

describe('markListenerTargets', () => {
  function fakePage(send: (method: string) => Promise<unknown>): Page {
    getCdp.mockResolvedValueOnce({
      send: vi.fn(send),
      detach: vi.fn(async () => undefined),
    } as unknown as Awaited<ReturnType<typeof getCdpSession>>);
    return {} as Page;
  }
  it('is failed when the document has no objectId', async () => {
    const page = fakePage(async (m) => (m === 'Runtime.evaluate' ? { result: {} } : {}));
    expect(await markListenerTargets(page, 5)).toBe('failed');
  });
  it('rejects when a DevTools call throws', async () => {
    const page = fakePage(async () => {
      throw new Error('detached');
    });
    await expect(markListenerTargets(page, 5)).rejects.toThrow('detached');
  });
  it('is done when there are no click listeners', async () => {
    const page = fakePage(async (m) =>
      m === 'Runtime.evaluate'
        ? { result: { objectId: 'o1' } }
        : m === 'DOMDebugger.getEventListeners'
          ? { listeners: [] }
          : {},
    );
    expect(await markListenerTargets(page, 5)).toBe('done');
  });
});
