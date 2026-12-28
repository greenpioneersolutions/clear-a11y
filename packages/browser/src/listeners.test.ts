import { CLICK_EVENTS, listenerNodeIds, markListenedElements } from './listeners.js';
import type { Page } from 'playwright';

describe('listenerNodeIds', () => {
  it('returns each node with a listener of the given types once, in protocol order', () => {
    const listeners = [
      { type: 'click', backendNodeId: 7 },
      { type: 'mouseover', backendNodeId: 3 },
      { type: 'pointerdown', backendNodeId: 5 },
      { type: 'click', backendNodeId: 7 },
      { type: 'mouseup', backendNodeId: 9 },
    ];
    expect(listenerNodeIds(listeners, CLICK_EVENTS)).toEqual([7, 5, 9]);
    expect(listenerNodeIds(listeners, ['mouseover'])).toEqual([3]);
  });

  it('leaves out listeners without a node (on window)', () => {
    expect(
      listenerNodeIds([{ type: 'click' }, { type: 'click', backendNodeId: 0 }], ['click']),
    ).toEqual([0]);
  });

  it('returns nothing for no events', () => {
    expect(listenerNodeIds([{ type: 'click', backendNodeId: 1 }], [])).toEqual([]);
  });
});

describe('markListenedElements', () => {
  it('reports a failed read instead of throwing when the DevTools session cannot open', async () => {
    const page = {
      context: () => ({
        newCDPSession: () => Promise.reject(new Error('no CDP in this browser')),
      }),
    } as unknown as Page;
    await expect(
      markListenedElements(page, {
        events: CLICK_EVENTS,
        mark: 'function () { return true; }',
        max: 5,
      }),
    ).resolves.toEqual({ marked: 0, left: false, failed: true });
  });

  it('examines nothing when max is 0', async () => {
    const page = {} as Page;
    await expect(
      markListenedElements(page, {
        events: CLICK_EVENTS,
        mark: 'function () { return true; }',
        max: 0,
      }),
    ).resolves.toEqual({ marked: 0, left: false, failed: false });
  });

  it('marks up to max nodes and says when some were left', async () => {
    const calls: string[] = [];
    const cdp = {
      send: async (method: string, params: Record<string, unknown>) => {
        calls.push(method);
        if (method === 'Runtime.evaluate') return { result: { objectId: 'doc' } };
        if (method === 'DOMDebugger.getEventListeners')
          return {
            listeners: [
              { type: 'click', backendNodeId: 1 },
              { type: 'click', backendNodeId: 2 },
              { type: 'click', backendNodeId: 3 },
            ],
          };
        if (method === 'DOM.resolveNode')
          return { object: { objectId: `n${String(params['backendNodeId'])}` } };
        if (method === 'Runtime.callFunctionOn') return { result: { value: true } };
        return {};
      },
      detach: async () => undefined,
    };
    const page = { context: () => ({ newCDPSession: async () => cdp }) } as unknown as Page;
    const result = await markListenedElements(page, {
      events: CLICK_EVENTS,
      mark: 'function () { return true; }',
      max: 2,
    });
    expect(result).toEqual({ marked: 2, left: true, failed: false });
    expect(calls.filter((c) => c === 'Runtime.callFunctionOn')).toHaveLength(2);
  });
});
