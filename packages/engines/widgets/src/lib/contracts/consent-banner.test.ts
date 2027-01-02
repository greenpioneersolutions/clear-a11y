import { KEYBOARD_CONTRACTS } from './index.js';
import { classifyConsentBanners, type RawConsentBanner } from './consent-banner.js';

const raw = (over: Partial<RawConsentBanner> = {}): RawConsentBanner => ({
  root: '#consent',
  visible: true,
  pinned: true,
  consentWords: true,
  choices: 2,
  blocking: false,
  ...over,
});

describe('classifyConsentBanners', () => {
  it('keeps a visible pinned banner with consent words and a choice', () => {
    expect(classifyConsentBanners([raw({ blocking: true })])).toEqual([
      { kind: 'consent-banner', selector: '#consent', blocking: true },
    ]);
  });

  it('drops hidden, unpinned, wordless or choiceless candidates', () => {
    expect(classifyConsentBanners([raw({ visible: false })])).toEqual([]);
    expect(classifyConsentBanners([raw({ pinned: false })])).toEqual([]);
    expect(classifyConsentBanners([raw({ consentWords: false })])).toEqual([]);
    expect(classifyConsentBanners([raw({ choices: 0 })])).toEqual([]);
  });

  it('tests only the first banner on a page', () => {
    const widgets = classifyConsentBanners([
      raw({ root: '#hidden', visible: false }),
      raw({ root: '#first' }),
      raw({ root: '#second' }),
    ]);
    expect(widgets.map((w) => w.selector)).toEqual(['#first']);
  });
});

describe('CONSENT_BANNER_CONTRACT', () => {
  it('is listed with the other keyboard contracts', () => {
    const contract = KEYBOARD_CONTRACTS['consent-banner'];
    expect(contract.ruleIds).toContain('widgets/consent-banner-keyboard');
  });
});
