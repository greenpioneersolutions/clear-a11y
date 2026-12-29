import {
  CLICK_EVENTS,
  listenerNodeIds,
  listenerTypesByNode,
  markListenedElements,
  readDocumentListeners,
  readListeners,
  uniqueListenerTypes,
  type ListenerSession,
} from './listeners.js';
import type { Page } from 'playwright';

/** A DevTools session that records each call and answers from `answer`. */
function fakeSession(answer: (method: string, params: Record<string, unknown>) => unknown) {
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const session = {
    send: async (method: string, params: Record<string, unknown> = {}) => {
      calls.push({ method, params });
      return answer(method, params);
    },
  } as unknown as ListenerSession;
  return { session, calls };
}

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

describe('listenerTypesByNode', () => {
  it('groups the listened types by node, each once, in protocol order', () => {
    const listeners = [
      { type: 'pointerdown', backendNodeId: 4 },
      { type: 'drop', backendNodeId: 2 },
      { type: 'click', backendNodeId: 4 },
      { type: 'pointermove', backendNodeId: 4 },
      { type: 'pointerdown', backendNodeId: 4 },
      { type: 'drop' },
    ];
    const byNode = listenerTypesByNode(listeners, ['pointerdown', 'pointermove', 'drop']);
    expect([...byNode.entries()]).toEqual([
      [4, ['pointerdown', 'pointermove']],
      [2, ['drop']],
    ]);
  });

  it('returns nothing for no events', () => {
    expect(listenerTypesByNode([{ type: 'drop', backendNodeId: 1 }], []).size).toBe(0);
  });
});

describe('uniqueListenerTypes', () => {
  it('lists each type once, in protocol order, with or without a node', () => {
    expect(
      uniqueListenerTypes([
        { type: 'keydown', backendNodeId: 1 },
        { type: 'click' },
        { type: 'keydown', backendNodeId: 1 },
      ]),
    ).toEqual(['keydown', 'click']);
  });
});

describe('readListeners', () => {
  it('asks only for the object when no options are given', async () => {
    const { session, calls } = fakeSession(() => ({ listeners: [{ type: 'click' }] }));
    expect(await readListeners(session, 'el')).toEqual([{ type: 'click' }]);
    expect(calls).toEqual([
      { method: 'DOMDebugger.getEventListeners', params: { objectId: 'el' } },
    ]);
  });

  it('passes depth and pierce through', async () => {
    const { session, calls } = fakeSession(() => ({ listeners: [] }));
    await readListeners(session, 'win', { depth: 0, pierce: true });
    expect(calls[0]?.params).toEqual({ objectId: 'win', depth: 0, pierce: true });
  });
});

describe('readDocumentListeners', () => {
  const listeners = [{ type: 'click', backendNodeId: 3 }];
  const answer = (method: string, params: Record<string, unknown>) => {
    if (method === 'Runtime.evaluate')
      return { result: { objectId: `${String(params['expression'])}-id` } };
    if (method === 'DOMDebugger.getEventListeners') return { listeners };
    return {};
  };

  it('asks for the document, evaluates it and reads the whole tree', async () => {
    const { session, calls } = fakeSession(answer);
    expect(await readDocumentListeners(session)).toEqual({
      documentObjectId: 'document-id',
      listeners,
    });
    expect(calls).toEqual([
      { method: 'DOM.getDocument', params: { depth: 0 } },
      { method: 'Runtime.evaluate', params: { expression: 'document' } },
      {
        method: 'DOMDebugger.getEventListeners',
        params: { objectId: 'document-id', depth: -1, pierce: true },
      },
    ]);
  });

  it('skips DOM.getDocument when asked and puts the objects in the group', async () => {
    const { session, calls } = fakeSession(answer);
    await readDocumentListeners(session, { objectGroup: 'g', requestDocument: false });
    expect(calls.map((c) => c.method)).toEqual([
      'Runtime.evaluate',
      'DOMDebugger.getEventListeners',
    ]);
    expect(calls[0]?.params).toEqual({ expression: 'document', objectGroup: 'g' });
  });

  it('evaluates window right after document when asked, without reading its listeners', async () => {
    const { session, calls } = fakeSession(answer);
    const read = await readDocumentListeners(session, { objectGroup: 'g', window: true });
    expect(read?.windowObjectId).toBe('window-id');
    expect(calls.map((c) => c.method)).toEqual([
      'DOM.getDocument',
      'Runtime.evaluate',
      'Runtime.evaluate',
      'DOMDebugger.getEventListeners',
    ]);
    expect(calls[2]?.params).toEqual({ expression: 'window', objectGroup: 'g' });
  });

  it('is undefined, with nothing read, when the document has no remote object', async () => {
    const { session, calls } = fakeSession((m) => (m === 'Runtime.evaluate' ? { result: {} } : {}));
    expect(await readDocumentListeners(session)).toBeUndefined();
    expect(calls.map((c) => c.method)).not.toContain('DOMDebugger.getEventListeners');
  });

  it('throws a DevTools error', async () => {
    const { session } = fakeSession(() => {
      throw new Error('detached');
    });
    await expect(readDocumentListeners(session)).rejects.toThrow('detached');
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
