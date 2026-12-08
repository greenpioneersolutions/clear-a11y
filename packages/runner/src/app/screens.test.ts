import { screenName, screensFromConfig } from './screens.js';

describe('screenName', () => {
  it.each([
    ['clearfixture://screen/missing-label', 'missing-label'],
    ['myapp://settings', 'settings'],
    ['myapp://settings/', 'settings'],
    ['myapp://shop/cart/', 'cart'],
    ['myapp://shop/cart?item=3#top', 'cart'],
    ['myapp:settings', 'settings'],
    ['https://example.com/app/profile', 'profile'],
    ['myapp://user@account:8080', 'account'],
    ['myapp://screen/order%20history', 'order history'],
  ])('%s is named %s', (link, name) => {
    expect(screenName(link, 0)).toBe(name);
  });

  it('falls back to screen-<n> when the link has no path or host', () => {
    expect(screenName('myapp://', 0)).toBe('screen-1');
    expect(screenName('myapp:///', 2)).toBe('screen-3');
    expect(screenName('', 4)).toBe('screen-5');
  });

  it('never yields a name that walks out of a folder', () => {
    expect(screenName('myapp://host/..', 0)).toBe('host');
    expect(screenName('myapp://host/a%2F..%2Fb', 0)).toBe('a-..-b');
    expect(screenName('myapp://./..', 1)).toBe('screen-2');
  });
});

describe('screensFromConfig', () => {
  it('is the launch screen when no deep links are configured', () => {
    expect(screensFromConfig({ screens: [] })).toEqual([{ name: 'launch' }]);
  });

  it('names each deep link and keeps the link', () => {
    expect(
      screensFromConfig({
        screens: ['clearfixture://screen/home', 'clearfixture://screen/contrast'],
      }),
    ).toEqual([
      { name: 'home', link: 'clearfixture://screen/home' },
      { name: 'contrast', link: 'clearfixture://screen/contrast' },
    ]);
  });

  it('de-duplicates names with -2, -3 in order', () => {
    const names = screensFromConfig({
      screens: ['a://x/settings', 'b://settings', 'c://y/settings?tab=2', 'a://z/other'],
    }).map((s) => s.name);
    expect(names).toEqual(['settings', 'settings-2', 'settings-3', 'other']);
  });

  it('does not reuse a name that is already taken literally', () => {
    const names = screensFromConfig({
      screens: ['a://x/settings-2', 'a://x/settings', 'a://y/settings'],
    }).map((s) => s.name);
    expect(names).toEqual(['settings-2', 'settings', 'settings-3']);
  });

  it('never gives a deep link the launch screen name', () => {
    expect(
      screensFromConfig({
        screens: ['myapp://launch', 'myapp://onboarding/launch', 'myapp://x/home'],
      }),
    ).toEqual([
      { name: 'launch-2', link: 'myapp://launch' },
      { name: 'launch-3', link: 'myapp://onboarding/launch' },
      { name: 'home', link: 'myapp://x/home' },
    ]);
  });

  it('names links without a path or host by position', () => {
    expect(screensFromConfig({ screens: ['a://x/home', 'myapp://'] })).toEqual([
      { name: 'home', link: 'a://x/home' },
      { name: 'screen-2', link: 'myapp://' },
    ]);
  });
});
