import { coveredPageKeys, hashPage, pageKey } from './page-hash.js';

describe('pageKey', () => {
  it('keeps origin and path and drops query and fragment', () => {
    expect(pageKey('https://a.test/cart?session=1#top', 'default', 'desktop')).toBe(
      'desktop default https://a.test/cart',
    );
  });

  it('falls back to the raw string without ? and # when the URL does not parse', () => {
    expect(pageKey('not a url?x=1#y', 'menu', 'mobile')).toBe('mobile menu not a url');
  });
});

describe('hashPage', () => {
  it('is stable, salt-dependent and 32 lowercase hex characters', () => {
    const key = pageKey('https://a.test/cart', 'default', 'desktop');
    expect(hashPage('salt', key)).toBe(hashPage('salt', key));
    expect(hashPage('salt', key)).not.toBe(hashPage('other', key));
    expect(hashPage('salt', key)).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('coveredPageKeys', () => {
  it('skips load errors and engine-error pages, expands states, dedupes and sorts', () => {
    const keys = coveredPageKeys({
      pages: [
        { url: 'https://a.test/b?x=1', viewport: 'desktop', states: ['default', 'menu'] },
        { url: 'https://a.test/b?x=2', viewport: 'desktop', states: ['default'] },
        { url: 'https://a.test/a', viewport: 'desktop', states: ['default'] },
        { url: 'https://a.test/down', viewport: 'desktop', states: ['default'], error: 'boom' },
        { url: 'https://a.test/c', viewport: 'mobile', states: ['default'] },
      ],
      errors: [
        {
          url: 'https://a.test/c',
          state: 'default',
          viewport: 'mobile',
          engine: 'engine-visual',
          message: 'x',
        },
      ],
    });
    expect(keys).toEqual([
      'desktop default https://a.test/a',
      'desktop default https://a.test/b',
      'desktop menu https://a.test/b',
    ]);
  });
});
