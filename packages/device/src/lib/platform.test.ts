import { platformFromApp } from './platform.js';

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
