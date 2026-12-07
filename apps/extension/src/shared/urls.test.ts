import { describe, expect, it } from 'vitest';
import { isScannableUrl, originPattern } from './urls.js';

describe('isScannableUrl', () => {
  it('accepts http(s) pages', () => {
    expect(isScannableUrl('https://example.com/')).toBe(true);
    expect(isScannableUrl('http://localhost:4173/')).toBe(true);
    expect(isScannableUrl('https://chrome.google.com/other')).toBe(true);
  });

  it('refuses browser pages, the Chrome Web Store, local files, non-URLs and nothing', () => {
    expect(isScannableUrl('chrome://settings')).toBe(false);
    expect(isScannableUrl('chrome-extension://abc/panel.html')).toBe(false);
    expect(isScannableUrl('https://chrome.google.com/webstore/category')).toBe(false);
    expect(isScannableUrl('https://chromewebstore.google.com/detail/abc')).toBe(false);
    expect(isScannableUrl('file:///tmp/a.html')).toBe(false);
    expect(isScannableUrl('not a url')).toBe(false);
    expect(isScannableUrl('')).toBe(false);
    expect(isScannableUrl(undefined)).toBe(false);
  });
});

describe('originPattern', () => {
  it('builds <origin>/* and keeps the port', () => {
    expect(originPattern('https://shop.test/cart?x=1')).toBe('https://shop.test/*');
    expect(originPattern('http://127.0.0.1:4173/a')).toBe('http://127.0.0.1:4173/*');
  });
});
