import { detectWindowOpenedOnLoad, windowOpenedOnLoadRule } from './window-opened-on-load.js';

describe('keyboard/window-opened-on-load', () => {
  it('has rule metadata', () => {
    expect(windowOpenedOnLoadRule.id).toBe('keyboard/window-opened-on-load');
    expect(windowOpenedOnLoadRule.wcag).toEqual(['3.2.1']);
    expect(windowOpenedOnLoadRule.tier).toBe('likely');
  });

  it('reports a window.open() call made while the page loads (F52)', () => {
    expect(detectWindowOpenedOnLoad({ opened: ['offer.html'], popups: [] })).toEqual({
      windows: ['offer.html'],
      via: ['window.open'],
    });
  });

  it('reports a popup that opened another way, and lists each window once', () => {
    expect(
      detectWindowOpenedOnLoad({
        opened: ['offer.html', 'offer.html'],
        popups: ['http://localhost/ad.html'],
      }),
    ).toEqual({
      windows: ['offer.html', 'http://localhost/ad.html'],
      via: ['window.open', 'popup'],
    });
  });

  it('names a window opened without a URL about:blank', () => {
    expect(detectWindowOpenedOnLoad({ opened: [''], popups: [] })?.windows).toEqual([
      'about:blank',
    ]);
  });

  it('lists at most five windows', () => {
    const opened = Array.from({ length: 12 }, (_, i) => `w${i}.html`);
    expect(detectWindowOpenedOnLoad({ opened, popups: [] })?.windows).toHaveLength(5);
  });

  it('does not flag the correct pattern: nothing opened while loading', () => {
    expect(detectWindowOpenedOnLoad({ opened: [], popups: [] })).toBeNull();
  });
});
