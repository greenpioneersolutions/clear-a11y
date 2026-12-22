import type { CDPSession, Page } from 'playwright';
import { getCdpSession } from './session.js';
import { readDevicePixelRatio, readShownMetrics, withZoom, type ZoomState } from './zoom.js';

vi.mock('./session.js', () => ({ getCdpSession: vi.fn() }));

interface Metrics {
  width: number;
  height: number;
  deviceScaleFactor: number;
  mobile: boolean;
}

interface Sent {
  method: string;
  params?: Metrics;
}

/**
 * A page at 1280 × 800 whose CSS width and `devicePixelRatio` follow the last metrics change
 * (unless `follows` is false: the override then changes nothing), and the CDP session that records
 * the calls. With `widths` false the page's CSS width never changes. With `lag`, the page shows a
 * change only after that many `settle` calls, the way a busy renderer does. A test can change
 * `state.ratio` to stand for something resetting the ratio (a full-page screenshot).
 */
function fakes({
  follows = true,
  lag = 0,
  widths = true,
}: { follows?: boolean; lag?: number; widths?: boolean } = {}) {
  const state = { ratio: 1, width: 1280 };
  const sent: Sent[] = [];
  /** What the page showed when each override was sent. */
  const shownAtSend: { width: number; ratio: number }[] = [];
  const resized: { width: number; height: number }[] = [];
  let pending: { width: number; ratio: number; in: number } | undefined;
  const change = (next: number, ratio: number) => {
    const width = widths ? next : state.width;
    if (lag === 0) Object.assign(state, { width, ratio });
    else pending = { width, ratio, in: lag };
  };
  const settle = vi.fn(async () => {
    if (pending && --pending.in <= 0) {
      Object.assign(state, { width: pending.width, ratio: pending.ratio });
      pending = undefined;
    }
  });
  let viewport: { width: number; height: number } | null = { width: 1280, height: 800 };
  const session = {
    send: vi.fn(async (method: string, params?: Metrics) => {
      sent.push(params ? { method, params } : { method });
      if (method === 'Emulation.setDeviceMetricsOverride' && params) {
        shownAtSend.push({ width: state.width, ratio: state.ratio });
        if (follows) change(params.width, params.deviceScaleFactor);
      }
      if (method === 'Emulation.clearDeviceMetricsOverride') change(viewport?.width ?? 1280, 1);
    }),
    detach: vi.fn(async () => undefined),
  };
  const page = {
    viewportSize: () => viewport,
    setViewportSize: vi.fn(async (size: { width: number; height: number }) => {
      resized.push(size);
      viewport = size;
      change(size.width, 1);
    }),
    evaluate: vi.fn(async (fn: unknown) => {
      if (fn === readDevicePixelRatio) return state.ratio;
      if (fn === readShownMetrics) return { ratio: state.ratio, width: state.width };
      return undefined;
    }),
  };
  vi.mocked(getCdpSession).mockResolvedValue(session as unknown as CDPSession);
  return {
    page: page as unknown as Page,
    session,
    sent,
    shownAtSend,
    resized,
    state,
    settle,
    noViewport: () => {
      viewport = null;
    },
  };
}

const override = (width: number, height: number, deviceScaleFactor: number): Sent => ({
  method: 'Emulation.setDeviceMetricsOverride',
  params: { width, height, deviceScaleFactor, mobile: false },
});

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
    // The window at its own ratio first, so the zoom changes the size and the ratio together.
    expect(sent).toEqual([
      override(1280, 800, 1),
      override(640, 400, 2),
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
    const { page, sent, resized, state, settle } = fakes();
    state.ratio = 1.5;
    const zoom = await withZoom(page, 2, async (z) => z, {
      window: { width: 1024, height: 640 },
      settle,
    });
    expect(zoom).toMatchObject({ width: 512, height: 320, deviceScaleFactor: 3 });
    expect(sent.slice(0, 2)).toEqual([override(1024, 640, 1.5), override(512, 320, 3)]);
    expect(resized).toEqual([
      { width: 512, height: 320 },
      { width: 1280, height: 800 },
    ]);
    expect(settle).toHaveBeenCalledWith(page);
  });

  it('waits for a busy page to show each change before sending the next', async () => {
    // The race behind #403's missed text-shrinks-on-zoom: the page handled Playwright's resize
    // at the old ratio, and Chromium doesn't tell its listeners about the ratio change alone.
    const { page, shownAtSend, state, settle } = fakes({ lag: 3 });
    let ratioInFn: number | undefined;
    const result = await withZoom(
      page,
      2,
      async () => {
        ratioInFn = state.ratio;
        return 'ran';
      },
      { settle },
    );
    expect(result).toBe('ran');
    expect(ratioInFn).toBe(2);
    expect(shownAtSend).toEqual([
      { width: 640, ratio: 1 }, // Playwright's narrower viewport, shown before ours start
      { width: 1280, ratio: 1 }, // the window, shown before the zoom
    ]);
  });

  it('refresh puts the zoom back through the window size, only when it was reset', async () => {
    const { page, sent, state } = fakes();
    await withZoom(page, 2, async ({ refresh }) => {
      await refresh();
      expect(sent).toHaveLength(2);
      state.ratio = 1; // a full-page screenshot swapped in Playwright's own metrics
      await refresh();
      expect(sent.slice(2)).toEqual([override(1280, 800, 1), override(640, 400, 2)]);
      expect(state).toEqual({ ratio: 2, width: 640 });
    });
  });

  it('returns undefined without running fn or resizing when there is no CDP', async () => {
    const { page, resized } = fakes();
    vi.mocked(getCdpSession).mockRejectedValueOnce(
      new Error('CDP session is only available in Chromium'),
    );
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

  it('returns undefined after a bounded wait when the page shows no new ratio', async () => {
    const { page, sent, resized, settle } = fakes({ follows: false });
    const fn = vi.fn(async () => 'ran');
    expect(await withZoom(page, 2, fn, { settle })).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
    // At most 60 reads for each of the two waits that can't be met.
    expect(settle.mock.calls.length).toBeLessThanOrEqual(121);
    expect(sent.at(-1)).toEqual({ method: 'Emulation.clearDeviceMetricsOverride' });
    expect(resized.at(-1)).toEqual({ width: 1280, height: 800 });
  });

  it('runs fn when the page shows the ratio but reads another width', async () => {
    const { page, settle } = fakes({ widths: false });
    const fn = vi.fn(async () => 'ran');
    expect(await withZoom(page, 2, fn, { settle })).toBe('ran');
  });

  it('stops waiting when the time is up', async () => {
    const { page, settle } = fakes({ follows: false });
    settle.mockImplementation(() => new Promise<void>((resolve) => setTimeout(resolve, 5)));
    const fn = vi.fn(async () => 'ran');
    expect(await withZoom(page, 2, fn, { settle, waitMs: 1 })).toBeUndefined();
    // One read per wait: the window step and the zoom step each give up after the first.
    expect(settle.mock.calls.length).toBeLessThanOrEqual(3);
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
