import { shortUrl } from './finding.js';

describe('shortUrl', () => {
  it('drops the scheme from http(s) URLs', () => {
    expect(shortUrl('https://example.com/a?b=1')).toBe('example.com/a?b=1');
  });

  it('keeps app:// screen URLs whole', () => {
    expect(shortUrl('app://org.cleara11y.fixture/home')).toBe('app://org.cleara11y.fixture/home');
    expect(shortUrl('app://org.cleara11y.fixture/clearfixture://screen/keyboard')).toBe(
      'app://org.cleara11y.fixture/clearfixture://screen/keyboard',
    );
  });

  it('returns strings that are not URLs unchanged', () => {
    expect(shortUrl('repo:src/App.tsx')).toBe('repo:src/App.tsx');
    expect(shortUrl('not a url')).toBe('not a url');
  });
});
