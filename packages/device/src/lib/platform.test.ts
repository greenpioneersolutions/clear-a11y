import { platformFromApp, trimTrailingSlashes } from './platform.js';

describe('platformFromApp', () => {
  it.each([
    ['build/app-debug.apk', 'android'],
    ['App.AAB', 'android'],
    ['ios/build/Fixture.app/', 'ios'],
    ['Fixture.ipa', 'ios'],
  ])('%s is %s', (app, platform) => {
    expect(platformFromApp(app)).toBe(platform);
  });
  it('is undefined for other files or no app', () => {
    expect(platformFromApp('app.zip')).toBeUndefined();
    expect(platformFromApp(undefined)).toBeUndefined();
  });
});

describe('trimTrailingSlashes', () => {
  it('drops trailing slashes and backslashes only', () => {
    expect(trimTrailingSlashes('http://127.0.0.1:4723///')).toBe('http://127.0.0.1:4723');
    expect(trimTrailingSlashes('build\\App.app\\/')).toBe('build\\App.app');
    expect(trimTrailingSlashes('/a/b')).toBe('/a/b');
    expect(trimTrailingSlashes('///')).toBe('');
    expect(trimTrailingSlashes('')).toBe('');
  });

  it('handles very long runs of slashes', () => {
    expect(trimTrailingSlashes(`x${'/'.repeat(100_000)}`)).toBe('x');
  });
});
