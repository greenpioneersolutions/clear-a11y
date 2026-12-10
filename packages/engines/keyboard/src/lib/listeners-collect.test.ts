import { getCdpSession, type Page } from '@clear-a11y/browser';
import { collectClickCandidates } from './listeners.js';

vi.mock('@clear-a11y/browser', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@clear-a11y/browser')>()),
  getCdpSession: vi.fn(),
}));
const getCdp = vi.mocked(getCdpSession);

/** A page whose in-page sweep finds nothing, with a DevTools session that answers `send`. */
function fakePage(send: (method: string) => Promise<unknown>): Page {
  getCdp.mockResolvedValueOnce({
    send: vi.fn(send),
    detach: vi.fn(async () => undefined),
  } as unknown as Awaited<ReturnType<typeof getCdpSession>>);
  const evaluate = vi
    .fn()
    .mockResolvedValueOnce(undefined) // installClickFacts
    .mockResolvedValueOnce({ candidates: [], poolFull: false }); // analyzeClickCandidates
  return { evaluate } as unknown as Page;
}

describe('collectClickCandidates listener read', () => {
  it('turns a thrown DevTools read into listenersFailed with the error, and still sweeps', async () => {
    const page = fakePage(async () => {
      throw new Error('target closed');
    });
    const read = await collectClickCandidates(page, 5);
    expect(read).toMatchObject({ candidates: [], truncated: false, listenersFailed: true });
    expect(read.listenerError).toContain('target closed');
    expect(page.evaluate).toHaveBeenCalledTimes(2);
  });

  it('marks a read with no document object as failed', async () => {
    const page = fakePage(async (m) => (m === 'Runtime.evaluate' ? { result: {} } : {}));
    const read = await collectClickCandidates(page, 5);
    expect(read.listenersFailed).toBe(true);
    expect(read.listenerError).toBe('no document object');
  });

  it('is not failed when the listener read succeeds', async () => {
    const page = fakePage(async (m) =>
      m === 'Runtime.evaluate'
        ? { result: { objectId: 'o1' } }
        : m === 'DOMDebugger.getEventListeners'
          ? { listeners: [] }
          : {},
    );
    const read = await collectClickCandidates(page, 5);
    expect(read.listenersFailed).toBe(false);
    expect(read.listenerError).toBeUndefined();
  });
});
