import type { CDPSession, Page } from 'playwright';
import { getCdpSession } from './session.js';
import { readDefaultFontSizes, withTextSize, type DefaultFontSizes } from './text-size.js';

vi.mock('./session.js', () => ({ getCdpSession: vi.fn() }));

const DEFAULTS: DefaultFontSizes = { standard: 16, fixed: 13, control: 40 / 3 };

/**
 * A page whose default sizes follow the last `Page.setFontSizes` call (unless `follows` is false),
 * and the CDP session that records the calls.
 */
function fakes(follows = true) {
  let standard = DEFAULTS.standard;
  const sent: { standard: number; fixed: number }[] = [];
  const session = {
    send: vi.fn(
      async (_method: string, params: { fontSizes: { standard: number; fixed: number } }) => {
        sent.push(params.fontSizes);
        if (follows) standard = params.fontSizes.standard;
      },
    ),
    detach: vi.fn(async () => undefined),
  };
  const page = {
    evaluate: vi.fn(async (fn: unknown) =>
      fn === readDefaultFontSizes ? { ...DEFAULTS, standard } : undefined,
    ),
  };
  vi.mocked(getCdpSession).mockResolvedValue(session as unknown as CDPSession);
  return { page: page as unknown as Page, session, sent };
}

describe('withTextSize', () => {
  beforeEach(() => vi.mocked(getCdpSession).mockReset());

  it('runs fn with the sizes from before the change, then puts them back', async () => {
    const { page, session, sent } = fakes();
    const fn = vi.fn(async (d: DefaultFontSizes) => d.standard);
    expect(await withTextSize(page, 2, fn)).toBe(16);
    expect(fn).toHaveBeenCalledWith(DEFAULTS);
    expect(sent).toEqual([
      { standard: 32, fixed: 26 },
      { standard: 16, fixed: 13 },
    ]);
    expect(session.detach).toHaveBeenCalled();
  });

  it('returns undefined without running fn when the page shows no change', async () => {
    const { page, sent } = fakes(false);
    const fn = vi.fn(async () => 'ran');
    expect(await withTextSize(page, 2, fn)).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
    expect(sent.at(-1)).toEqual({ standard: 16, fixed: 13 });
  });

  it('returns undefined when accept says no, and still puts the sizes back', async () => {
    const { page, sent } = fakes();
    const fn = vi.fn(async () => 'ran');
    const settle = vi.fn(async () => undefined);
    expect(await withTextSize(page, 2, fn, { settle, accept: async () => false })).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
    expect(settle).toHaveBeenCalledWith(page);
    expect(sent.at(-1)).toEqual({ standard: 16, fixed: 13 });
  });

  it('returns undefined without running fn when the text size cannot be set', async () => {
    const { page } = fakes();
    const failing = {
      send: async () => {
        throw new Error('Page.setFontSizes is not supported');
      },
      detach: async () => undefined,
    };
    vi.mocked(getCdpSession).mockResolvedValue(failing as unknown as CDPSession);
    const fn = vi.fn(async () => 'ran');
    expect(await withTextSize(page, 2, fn)).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
  });
});
