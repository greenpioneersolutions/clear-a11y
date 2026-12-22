import { detectNoVisibleLabel, isPictureOfWords, noVisibleLabelRule } from './no-visible-label.js';

describe('voice/no-visible-label', () => {
  it('has rule metadata', () => {
    expect(noVisibleLabelRule.id).toBe('voice/no-visible-label');
    expect(noVisibleLabelRule.tier).toBe('needs-review');
    // An icon-only control shows no text, so 2.5.3 Label in Name does not apply (#205).
    expect(noVisibleLabelRule.wcag).toEqual(['2.4.6']);
  });

  it('flags an icon-only button whose name is not a conventional icon word', () => {
    expect(detectNoVisibleLabel({ role: 'button', name: 'Size guide', visibleLabel: '' })).toBe(
      true,
    );
    expect(detectNoVisibleLabel({ role: 'link', name: 'Compare prices', visibleLabel: '⇄' })).toBe(
      true,
    );
  });

  it('does not flag visible labels, conventional icons, unnamed controls or fields', () => {
    expect(
      detectNoVisibleLabel({ role: 'button', name: 'Size guide', visibleLabel: 'Size guide' }),
    ).toBe(false);
    expect(detectNoVisibleLabel({ role: 'button', name: 'Close search', visibleLabel: '×' })).toBe(
      false,
    );
    expect(detectNoVisibleLabel({ role: 'button', name: 'Bold', visibleLabel: 'B' })).toBe(false);
    expect(detectNoVisibleLabel({ role: 'link', name: 'GitHub', visibleLabel: '' })).toBe(false);
    expect(detectNoVisibleLabel({ role: 'button', name: '', visibleLabel: '' })).toBe(false);
    expect(detectNoVisibleLabel({ role: 'textbox', name: 'Search', visibleLabel: '' })).toBe(false);
    // A digit is a label people say: pager links, calendar days.
    expect(detectNoVisibleLabel({ role: 'link', name: 'Page 2', visibleLabel: '2' })).toBe(false);
    expect(detectNoVisibleLabel({ role: 'button', name: 'June 3', visibleLabel: '3' })).toBe(false);
  });

  it('does not flag a visible letter the name says, as on an A-Z index (GDS)', () => {
    for (const letter of ['a', 'j', 'z'])
      expect(detectNoVisibleLabel({ role: 'link', name: letter, visibleLabel: letter })).toBe(
        false,
      );
    expect(detectNoVisibleLabel({ role: 'link', name: 'Letter A', visibleLabel: 'A' })).toBe(false);
    expect(detectNoVisibleLabel({ role: 'link', name: 'É', visibleLabel: 'é' })).toBe(false);
  });

  it('still asks about a letter the name does not say, and about symbols', () => {
    // An "i" in a circle reads as an icon when the name is something else.
    expect(
      detectNoVisibleLabel({ role: 'button', name: 'Pricing details', visibleLabel: 'i' }),
    ).toBe(true);
    expect(detectNoVisibleLabel({ role: 'link', name: 'Compare prices', visibleLabel: '⇄' })).toBe(
      true,
    );
  });

  it('does not flag a picture shaped like a line of words (image buttons, nav graphics, logos)', () => {
    // alphagov submit.png (131x41), image-of-text.html nav links (120x32) and gift button (160x40),
    // the W3C BAD logo link (443x86).
    for (const picture of [
      { width: 131, height: 41 },
      { width: 120, height: 32 },
      { width: 160, height: 40 },
      { width: 443, height: 86 },
    ]) {
      expect(
        detectNoVisibleLabel({ role: 'button', name: 'Submit order', visibleLabel: '', picture }),
      ).toBe(false);
    }
  });

  it('still flags an icon-shaped picture', () => {
    for (const picture of [
      { width: 24, height: 24 },
      { width: 32, height: 32 },
      { width: 36, height: 20 },
    ]) {
      expect(
        detectNoVisibleLabel({ role: 'button', name: 'Size guide', visibleLabel: '', picture }),
      ).toBe(true);
    }
  });

  it('reads a picture as words only when it is wide, short and big enough', () => {
    expect(isPictureOfWords({ width: 131, height: 41 })).toBe(true);
    expect(isPictureOfWords({ width: 40, height: 20 })).toBe(true);
    expect(isPictureOfWords({ width: 39, height: 12 })).toBe(false); // too narrow
    expect(isPictureOfWords({ width: 30, height: 10 })).toBe(false); // too short to read
    expect(isPictureOfWords({ width: 600, height: 240 })).toBe(false); // a banner or photo
    expect(isPictureOfWords({ width: 48, height: 48 })).toBe(false); // square: an icon
    expect(isPictureOfWords({ width: 0, height: 0 })).toBe(false);
  });
});
