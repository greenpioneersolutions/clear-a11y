import {
  consentBannerKeyboardRule,
  evaluateConsentBanner,
  LATE_BANNER_STOPS,
  type ConsentBannerObservation,
} from './consent-banner-keyboard.js';

const obs = (over: Partial<ConsentBannerObservation> = {}): ConsentBannerObservation => ({
  banner: '#cookies',
  blocking: false,
  tabStops: 1,
  shiftTabStops: null,
  walked: 40,
  steps: [],
  ...over,
});

describe('widgets/consent-banner-keyboard', () => {
  it('has rule metadata', () => {
    expect(consentBannerKeyboardRule.id).toBe('widgets/consent-banner-keyboard');
    expect(consentBannerKeyboardRule.tier).toBe('likely');
  });

  it('accepts a banner that comes first', () => {
    expect(evaluateConsentBanner(obs())).toEqual([]);
    expect(evaluateConsentBanner(obs({ blocking: true }))).toEqual([]);
  });

  it('accepts a banner at the end of the page that Shift+Tab reaches at once', () => {
    expect(evaluateConsentBanner(obs({ tabStops: 30, shiftTabStops: 1 }))).toEqual([]);
  });

  it('reports a banner no key reaches', () => {
    const [p] = evaluateConsentBanner(obs({ tabStops: null, shiftTabStops: null, blocking: true }));
    expect(p).toMatchObject({ tier: 'likely', wcag: ['2.1.1'] });
    expect(p!.message).toContain('blocks the page');
  });

  it('reports a blocking banner reached after controls behind it', () => {
    const [p] = evaluateConsentBanner(obs({ blocking: true, tabStops: 4 }));
    expect(p).toMatchObject({ tier: 'likely', wcag: ['2.4.3'] });
    expect(p!.message).toContain('3 controls hidden behind it');
  });

  it('reports a blocking banner at the end of the page that only Shift+Tab reaches', () => {
    const [p] = evaluateConsentBanner(obs({ blocking: true, tabStops: null, shiftTabStops: 1 }));
    expect(p).toMatchObject({ tier: 'likely', wcag: ['2.4.3'] });
    expect(p!.message).toContain('only Shift+Tab');
  });

  it('accepts a blocking banner that takes focus when it opens', () => {
    expect(evaluateConsentBanner(obs({ blocking: true, tabStops: 0 }))).toEqual([]);
  });

  it('asks about a non-blocking banner that comes late', () => {
    const [p] = evaluateConsentBanner(obs({ tabStops: LATE_BANNER_STOPS + 2 }));
    expect(p).toMatchObject({ tier: 'needs-review', wcag: ['2.4.3'] });
    expect(p!.question).toMatch(/\?$/);
  });

  it('accepts a non-blocking banner a few stops in', () => {
    expect(evaluateConsentBanner(obs({ tabStops: LATE_BANNER_STOPS }))).toEqual([]);
  });
});
