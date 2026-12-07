import * as device from './index.js';

describe('@clear-a11y/device public exports', () => {
  it('exports the device control helpers', () => {
    expect(typeof device.defaultExec).toBe('function');
    expect(device.iosContentSize(1)).toBe('large');
    expect(device.iosContentSize(2)).toBe('accessibility-large');
    expect(device.adbArgs('emulator-5554', ['shell', 'ls'])).toEqual([
      '-s',
      'emulator-5554',
      'shell',
      'ls',
    ]);
  });

  it('keeps the internal WebDriver client out of the public API', () => {
    expect(device).not.toHaveProperty('createWebDriverClient');
    expect(device).not.toHaveProperty('asRecord');
  });
});
