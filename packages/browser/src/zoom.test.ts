import type { CDPSession, Page } from 'playwright';
import { getCdpSession } from './session.js';
import { readDevicePixelRatio, withZoom, type ZoomState } from './zoom.js';

vi.mock('./session.js', () => ({ getCdpSession: vi.fn() }));

interface Sent {
  method: string;
  params?: { width: number; height: number; deviceScaleFactor: number; mobile: boolean };
}

/**
 * A page at 1280 × 800 whose `devicePixelRatio` follows the last metrics override (unless
 * `follows` is false), and the CDP session that records the calls. A test can change
 * `state.ratio` to stand for something resetting the ratio (a full-page screenshot).
 */
function fakes(follows = true) {
  const state = { ratio: 1 };
  const sent: Sent[] = [];
  const resized: { width: number; height: number }[] = [];
  const session = {
    send: vi.fn(async (method: string, params?: Sent['params']) => {
      sent.push(params ? { method, params } : { method });
      if (method === 'Emulation.setDeviceMetricsOverride' && follows && params)
        state.ratio = params.deviceScaleFactor;
      if (method === 'Emulation.clearDeviceMetricsOverride') state.ratio = 1;
    }),
    detach: vi.fn(async () => undefined),
  };
  let viewport: { width: number; height: number } | null = { width: 1280, height: 800 };
  const page = {
    viewportSize: () => viewport,
    setViewportSize: vi.fn(async (size: { width: number; height: number }) => {
      resized.push(size);
      viewport = size;
    }),
    evaluate: vi.fn(async (fn: unknown) => (fn === readDevicePixelRatio ? state.ratio : undefined)),
  };
  vi.mocked(getCdpSession).mockResolvedValue(session as unknown as CDPSession);
  return {
    page: page as unknown as Page,
    session,
    sent,
    resized,
    state,
    noViewport: () => {
      viewport = null;
    },
  };
}

describe('withZoom', () => {
  beforeEach(() => vi.mocked(getCdpSession).mockReset());

  it('runs fn at half the viewport with the pixel ratio doubled, then puts both back', async () => {
    const { page, session, sent, resized, state } = fakes();
    let seen: { zoom: Omit<ZoomState, 'refresh'>; ratio: number } | undefined;
    const result = await withZoom(page, 2, async ({ refresh: _refresh, ...zoom }) => {
      seen = { zoom, ratio: state.ratio };
      return 'ran';
    });
    expect(result).toBe('ran');
    expect(seen).toEqual({
      zoom: {
        width: 640,
        height: 400,
        window: { width: 1280, height: 800 },
        baseDeviceScaleFactor: 1,
        deviceScaleFactor: 2,
      },
      ratio: 2,
    });
    expect(sent).toEqual([
      {
        method: 'Emulation.setDeviceMetricsOverride',
        params: { width: 640, height: 400, deviceScaleFactor: 2, mobile: false },
      },
      { method: 'Emulation.clearDeviceMetricsOverride' },
    ]);
    expect(resized).toEqual([
      { width: 640, height: 400 },
      { width: 1280, height: 800 },
    ]);
    expect(state.ratio).toBe(1);
    expect(session.detach).toHaveBeenCalled();
  });

  it('zooms the window it is given, from the page’s own pixel ratio', async () => {
    const { page, sent, resized, state } = fakes();
    state.ratio = 1.5;
    const settle = vi.fn(async () => undefined);
    const zoom = await withZoom(page, 2, async (z) => z, {
      window: { width: 1024, height: 640 },
      settle,
    });
    expect(zoom).toMatchObject({ width: 512, height: 320, deviceScaleFactor: 3 });
    expect(sent[0]?.params).toEqual({
      width: 512,
      height: 320,
      deviceScaleFactor: 3,
      mobile: false,
    });
    expect(resized).toEqual([
      { width: 512, height: 320 },
      { width: 1280, height: 800 },
    ]);
    expect(settle).toHaveBeenCalledWith(page);
  });

  it('refresh sends the override again only when the ratio was reset', async () => {
    const { page, sent, state } = fakes();
    await withZoom(page, 2, async ({ refresh }) => {
      await refresh();
      expect(sent).toHaveLength(1);
      state.ratio = 1; // a full-page screenshot swapped in Playwright's own metrics
      await refresh();
      expect(sent).toHaveLength(2);
      expect(state.ratio).toBe(2);
    });
  });

  it('returns undefined without running fn or resizing when there is no CDP', async () => {
    const { page, resized } = fakes();
    vi.mocked(getCdpSession).mockImplementation(async () => {
      throw new Error('CDP session is only available in Chromium');
    });
    const fn = vi.fn(async () => 'ran');
    expect(await withZoom(page, 2, fn)).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
    expect(resized).toEqual([]);
  });

  it('returns undefined without running fn when the page has no fixed viewport', async () => {
    const { page, noViewport, sent } = fakes();
    noViewport();
    const fn = vi.fn(async () => 'ran');
    expect(await withZoom(page, 2, fn)).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it('returns undefined when the override fails, and puts the viewport back', async () => {
    const { page, resized } = fakes();
    const failing = {
      send: async (method: string) => {
        if (method === 'Emulation.setDeviceMetricsOverride')
          throw new Error('Emulation.setDeviceMetricsOverride is not supported');
      },
      detach: async () => undefined,
    };
    vi.mocked(getCdpSession).mockResolvedValue(failing as unknown as CDPSession);
    const fn = vi.fn(async () => 'ran');
    expect(await withZoom(page, 2, fn)).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
    expect(resized.at(-1)).toEqual({ width: 1280, height: 800 });
  });

  it('returns undefined without running fn when the page shows no new ratio', async () => {
    const { page, sent, resized } = fakes(false);
    const fn = vi.fn(async () => 'ran');
    expect(await withZoom(page, 2, fn)).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
    expect(sent.at(-1)).toEqual({ method: 'Emulation.clearDeviceMetricsOverride' });
    expect(resized.at(-1)).toEqual({ width: 1280, height: 800 });
  });

  it('puts the ratio and viewport back when fn throws', async () => {
    const { page, state, resized, session } = fakes();
    const fn = async () => {
      throw new Error('measurement failed');
    };
    await expect(withZoom(page, 2, fn)).rejects.toThrow('measurement failed');
    expect(state.ratio).toBe(1);
    expect(resized.at(-1)).toEqual({ width: 1280, height: 800 });
    expect(session.detach).toHaveBeenCalled();
  });
});
