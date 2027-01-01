import type { Page } from '@clear-a11y/browser';
import { resolveConfig } from '@clear-a11y/core';
import { createStateRestorer, viewportFor } from './states.js';

describe('createStateRestorer', () => {
  it('shows a dark colour-scheme finding with the dark scheme emulated, then goes back to light (#504)', async () => {
    const emulateMedia = vi.fn(async (_options: { colorScheme: string }) => undefined);
    const page = { emulateMedia } as unknown as Page;
    const restore = createStateRestorer(resolveConfig());
    const input = (state: string) => ({
      url: 'https://example.com/',
      state,
      viewport: viewportFor('desktop'),
    });
    expect(await restore(page, input('default'))).toEqual({ ok: true });
    expect(emulateMedia).not.toHaveBeenCalled();
    expect(await restore(page, input('color-scheme:dark'))).toEqual({ ok: true });
    expect(emulateMedia).toHaveBeenLastCalledWith({ colorScheme: 'dark' });
    expect(await restore(page, input('default'))).toEqual({ ok: true });
    expect(emulateMedia).toHaveBeenLastCalledWith({ colorScheme: 'light' });
    expect(await restore(page, input('default'))).toEqual({ ok: true });
    expect(emulateMedia).toHaveBeenCalledTimes(2);
  });
});
