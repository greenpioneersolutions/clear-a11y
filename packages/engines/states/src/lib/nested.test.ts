import type { PageContext } from '@clear-a11y/browser';
import type { Candidate } from './classify.js';
import {
  contentSignature,
  discoverNestedStates,
  isDismissName,
  nestedCandidates,
  nestedLabel,
} from './nested.js';

const candidate = (over: Partial<Candidate> = {}): Candidate => ({
  selector: '#returns-actions',
  reason: 'toggle',
  name: 'Return options',
  tag: 'div',
  role: '',
  id: 'returns-actions',
  inHeading: false,
  clickable: true,
  ...over,
});

describe('isDismissName', () => {
  it('knows close, cancel and dismiss buttons, whole names only', () => {
    for (const name of ['Close', 'cancel', ' Dismiss ', 'OK', '×', 'x']) {
      expect(isDismissName(name)).toBe(true);
    }
    for (const name of ['Close account', 'Return options', 'Cancel order', '']) {
      expect(isDismissName(name)).toBe(false);
    }
  });

  it('stays fast on a long adversarial name', () => {
    expect(isDismissName(`${'close'.repeat(20_000)}!`)).toBe(false);
    expect(isDismissName(' '.repeat(50_000))).toBe(false);
  });
});

describe('nestedCandidates', () => {
  it('keeps new controls inside the opened content, in order, at most max', () => {
    const now = [
      candidate({ selector: '#a' }),
      candidate({ selector: '#b' }),
      candidate({ selector: '#c' }),
    ];
    expect(nestedCandidates(now, [true, true, true], new Set(), 2).map((c) => c.selector)).toEqual([
      '#a',
      '#b',
    ]);
  });

  it('leaves out controls showing at rest, outside the content, tooltips and close buttons', () => {
    const now = [
      candidate({ selector: '#tab-orders', reason: 'tab' }),
      candidate({ selector: '#outside' }),
      candidate({ selector: '#tip', reason: 'tooltip' }),
      candidate({ selector: '#close', reason: 'button', name: 'Close' }),
      candidate({ selector: '#returns-actions' }),
    ];
    const inside = [true, false, true, true, true];
    expect(
      nestedCandidates(now, inside, new Set(['#tab-orders']), 4).map((c) => c.selector),
    ).toEqual(['#returns-actions']);
  });
});

describe('contentSignature', () => {
  it('ignores order', () => {
    expect(contentSignature(['#b', '#a'])).toBe(contentSignature(['#a', '#b']));
  });
});

describe('nestedLabel', () => {
  it('names the step and the state it was reached from', () => {
    expect(
      nestedLabel('menu', 'click', 'Return options', 'Tab panel opened by click on "Returns"'),
    ).toBe(
      'Menu opened by click on "Return options", after: Tab panel opened by click on "Returns"',
    );
  });
});

describe('discoverNestedStates', () => {
  const ctx = { flowStep: false, config: { timeoutMs: 30_000 } } as unknown as PageContext;
  const seed = {
    id: 'tab:open#returns',
    kind: 'tab',
    label: 'Tab panel opened by click on "Returns"',
    steps: [{ type: 'click' as const, selector: '#tab-returns' }],
    content: ['#panel-returns'],
  };

  it('explores nothing without room, depth or seeds, and never touches the page', async () => {
    // No page on the context: any page access would throw.
    expect(
      await discoverNestedStates(ctx, [seed], { maxDepth: 3, maxPaths: 0, budgetMs: 1 }),
    ).toEqual({ states: [], cut: false });
    expect(
      await discoverNestedStates(ctx, [seed], { maxDepth: 1, maxPaths: 5, budgetMs: 1 }),
    ).toEqual({ states: [], cut: false });
    expect(await discoverNestedStates(ctx, [], { maxDepth: 3, maxPaths: 5, budgetMs: 1 })).toEqual({
      states: [],
      cut: false,
    });
  });

  it('does not run on a recorded flow step', async () => {
    const flow = { ...ctx, flowStep: true } as unknown as PageContext;
    expect(
      await discoverNestedStates(flow, [seed], { maxDepth: 3, maxPaths: 5, budgetMs: 1 }),
    ).toEqual({ states: [], cut: false });
  });
});
