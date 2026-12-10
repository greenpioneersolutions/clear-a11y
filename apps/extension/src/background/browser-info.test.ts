import { BrowserInfoSchema } from '@clear-a11y/bridge/protocol';
import { browserInfo, chromeProduct } from './browser-info.js';

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

describe('chromeProduct', () => {
  it('takes the full version from Google Chrome in the brand list', () => {
    const brands = [
      { brand: 'Not_A Brand', version: '24.0.0.0' },
      { brand: 'Chromium', version: '131.0.6778.85' },
      { brand: 'Google Chrome', version: '131.0.6778.86' },
    ];
    expect(chromeProduct(brands, UA)).toBe('Chrome/131.0.6778.86');
  });

  it('uses Chromium when there is no Google Chrome brand (Edge, Brave)', () => {
    const brands = [
      { brand: 'Microsoft Edge', version: '131.0.2903.70' },
      { brand: 'Chromium', version: '131.0.6778.86' },
    ];
    expect(chromeProduct(brands, UA)).toBe('Chrome/131.0.6778.86');
  });

  it('falls back to the user agent, and gives up on anything else', () => {
    expect(chromeProduct(undefined, UA)).toBe('Chrome/131.0.0.0');
    expect(chromeProduct([{ brand: 'Google Chrome', version: '131;evil' }], UA)).toBe(
      'Chrome/131.0.0.0',
    );
    expect(chromeProduct(undefined, 'Mozilla/5.0 Firefox/133.0')).toBeUndefined();
  });
});

describe('browserInfo', () => {
  it('asks for the full version list and returns what the bridge accepts', async () => {
    const getHighEntropyValues = vi.fn(async () => ({
      fullVersionList: [{ brand: 'Google Chrome', version: '131.0.6778.86' }],
    }));
    const info = await browserInfo({ userAgent: UA, userAgentData: { getHighEntropyValues } });
    expect(getHighEntropyValues).toHaveBeenCalledWith(['fullVersionList']);
    expect(info).toEqual({ product: 'Chrome/131.0.6778.86', userAgent: UA });
    expect(BrowserInfoSchema.safeParse(info).success).toBe(true);
  });

  it('uses the user agent when client hints are missing or fail', async () => {
    expect(await browserInfo({ userAgent: UA })).toEqual({
      product: 'Chrome/131.0.0.0',
      userAgent: UA,
    });
    const failing = { getHighEntropyValues: () => Promise.reject(new Error('no')) };
    expect((await browserInfo({ userAgent: UA, userAgentData: failing }))?.product).toBe(
      'Chrome/131.0.0.0',
    );
  });

  it('returns undefined when it cannot name the browser', async () => {
    expect(await browserInfo({ userAgent: 'something else' })).toBeUndefined();
  });
});
