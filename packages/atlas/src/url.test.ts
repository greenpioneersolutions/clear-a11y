import { describe, expect, it } from 'vitest';
import { normalizeUrl } from './url.js';

describe('normalizeUrl', () => {
  it.each([
    ['https://Example.COM/a', 'https://example.com/a'],
    ['HTTPS://example.com/a/', 'https://example.com/a'],
    ['https://example.com/a///', 'https://example.com/a'],
    ['https://example.com', 'https://example.com/'],
    ['https://example.com/', 'https://example.com/'],
    ['https://example.com:443/a', 'https://example.com/a'],
    ['http://example.com:80/a', 'http://example.com/a'],
    ['http://example.com:8080/a', 'http://example.com:8080/a'],
    ['https://example.com/a#section', 'https://example.com/a'],
    ['https://user:pw@example.com/a', 'https://example.com/a'],
    ['https://example.com/a?b=2&a=1', 'https://example.com/a?a=1&b=2'],
    ['https://example.com/a?utm_source=x&id=3&UTM_Medium=y', 'https://example.com/a?id=3'],
    ['https://example.com/a?gclid=1&fbclid=2&msclkid=3', 'https://example.com/a'],
    ['https://example.com/a/?a=2&a=1', 'https://example.com/a?a=1&a=2'],
  ])('%s -> %s', (raw, expected) => {
    expect(normalizeUrl(raw).url).toBe(expected);
  });

  it('gives the site as the origin', () => {
    expect(normalizeUrl('https://Shop.example.com:8443/cart?x=1').site).toBe(
      'https://shop.example.com:8443',
    );
  });

  it('keeps only the parameters a site says make a separate page', () => {
    expect(
      normalizeUrl('https://example.com/p?page=2&sort=asc&utm_source=x', { keepParams: ['page'] })
        .url,
    ).toBe('https://example.com/p?page=2');
  });

  it.each([
    ['src/components/Button.tsx'],
    ['app://com.example.app/Home'],
    ['file:///tmp/index.html'],
    ['not a url'],
  ])('returns targets that are not web pages unchanged, with no site: %s', (raw) => {
    expect(normalizeUrl(raw)).toEqual({ url: raw });
  });

  it('handles a long run of slashes quickly', () => {
    const raw = `https://example.com/${'/'.repeat(50_000)}a${'/'.repeat(50_000)}`;
    expect(normalizeUrl(raw).url.endsWith('a')).toBe(true);
  });
});
