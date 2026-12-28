import {
  asTextReference,
  detectLinkColorOnly,
  linkColorOnlyRule,
  linkTextContrast,
  restCues,
  stateAddsCue,
  type LinkTextStyle,
} from './link-color-only.js';

const style = (over: Partial<LinkTextStyle> = {}): LinkTextStyle => ({
  color: 'rgb(26, 26, 26)',
  decorated: false,
  border: false,
  boxShadow: false,
  textShadow: false,
  background: 'rgba(0, 0, 0, 0)',
  backgroundImage: false,
  fontWeight: 400,
  fontStyle: 'normal',
  fontFamily: 'system-ui, sans-serif',
  fontSize: 16,
  textTransform: 'none',
  fontVariantCaps: 'normal',
  repainted: false,
  ...over,
});

const text = style();

describe('visual/link-color-only', () => {
  it('has rule metadata', () => {
    expect(linkColorOnlyRule.id).toBe('visual/link-color-only');
    expect(linkColorOnlyRule.wcag).toEqual(['1.4.1']);
  });

  describe('restCues', () => {
    it('finds no cue when only the color differs', () => {
      expect(restCues(style({ color: 'rgb(31, 95, 158)' }), text, false)).toEqual([]);
    });

    it('counts an underline only when the text around it has none', () => {
      expect(restCues(style({ decorated: true }), text, false)).toEqual(['underline']);
      expect(restCues(style({ decorated: true }), style({ decorated: true }), false)).toEqual([]);
    });

    it('counts a border, bold weight, italics and an icon', () => {
      expect(restCues(style({ border: true }), text, false)).toEqual(['border']);
      expect(restCues(style({ fontWeight: 700 }), text, false)).toEqual(['weight']);
      expect(restCues(style({ fontStyle: 'italic' }), text, false)).toEqual(['style']);
      expect(restCues(style(), text, true)).toEqual(['icon']);
    });

    it('counts a semibold step as a weak cue, and ignores smaller differences', () => {
      expect(restCues(style({ fontWeight: 600 }), text, false)).toEqual(['weight-step']);
      expect(restCues(style({ fontWeight: 450 }), text, false)).toEqual([]);
    });

    it('counts a background in a color format it cannot parse as painted', () => {
      expect(restCues(style({ background: 'oklch(0.9 0.1 90)' }), text, false)).toEqual([
        'background',
      ]);
    });

    it('lists weak cues: font, size, case, shadow, background, background image', () => {
      expect(restCues(style({ fontFamily: 'Georgia, serif' }), text, false)).toEqual(['font']);
      expect(restCues(style({ fontSize: 20 }), text, false)).toEqual(['size']);
      expect(restCues(style({ textTransform: 'uppercase' }), text, false)).toEqual(['case']);
      expect(restCues(style({ boxShadow: true }), text, false)).toEqual(['shadow']);
      expect(restCues(style({ background: 'rgb(255, 255, 0)' }), text, false)).toEqual([
        'background',
      ]);
      expect(restCues(style({ backgroundImage: true }), text, false)).toEqual(['background-image']);
    });

    it('treats font stacks that differ only in quotes and spaces as the same font', () => {
      expect(
        restCues(
          style({ fontFamily: '"Times New Roman",Times' }),
          style({ fontFamily: "'Times New Roman', Times" }),
          false,
        ),
      ).toEqual([]);
    });
  });

  describe('stateAddsCue', () => {
    it('is false for a color change only', () => {
      expect(stateAddsCue(style(), style({ color: 'rgb(8, 87, 63)' }))).toBe(false);
    });

    it('is true for an underline, an outline or a background on hover or focus', () => {
      expect(stateAddsCue(style(), style({ decorated: true }))).toBe(true);
      expect(stateAddsCue(style(), style({ border: true }))).toBe(true);
      expect(stateAddsCue(style(), style({ background: 'rgb(186, 39, 16)' }))).toBe(true);
    });
  });

  describe('asTextReference', () => {
    it("drops a block's border, shadow and background, which are not on the letters", () => {
      const block = style({ border: true, boxShadow: true, background: 'rgb(240, 240, 240)' });
      const link = style({ border: true, color: 'rgb(31, 95, 158)' });
      expect(restCues(link, block, false)).toEqual([]);
      expect(restCues(link, asTextReference(block), false)).toEqual(['border']);
    });
  });

  describe('linkTextContrast', () => {
    it('measures the link color against the text color', () => {
      const r = linkTextContrast(style({ color: 'rgb(31, 95, 158)' }), text);
      expect(r).toBeGreaterThan(2.6);
      expect(r).toBeLessThan(2.7);
    });

    it('takes the highest ratio over several references', () => {
      const link = style({ color: 'rgb(31, 95, 158)' });
      const r = linkTextContrast(link, text, style({ color: 'rgb(0, 0, 0)' }));
      expect(r).toBeGreaterThan(2.9);
    });

    it('is undefined for translucent colors, opacity or filters', () => {
      expect(linkTextContrast(style({ color: 'rgba(31, 95, 158, 0.5)' }), text)).toBeUndefined();
      expect(linkTextContrast(style({ repainted: true }), text)).toBeUndefined();
    });
  });

  describe('detectLinkColorOnly', () => {
    it('is a violation for a link in a sentence told apart only by a color under 3:1', () => {
      expect(detectLinkColorOnly({ inSentence: true, cues: [[]], ratio: 2.6 })).toEqual({
        pass: false,
        tier: 'violation',
        kind: 'low-contrast',
      });
    });

    it('is a violation under 3:1 even when hover and focus add an underline (F73)', () => {
      // The cue must show at rest: people have to find the link before they can hover or focus it.
      expect(
        detectLinkColorOnly({ inSentence: true, cues: [[]], ratio: 2.6, hover: true, focus: true }),
      ).toEqual({ pass: false, tier: 'violation', kind: 'low-contrast' });
    });

    it('asks a person when a 3:1 link is underlined on hover but focus adds no cue (G183)', () => {
      expect(
        detectLinkColorOnly({
          inSentence: true,
          cues: [[]],
          ratio: 3.3,
          hover: true,
          focus: false,
        }),
      ).toEqual({ pass: false, tier: 'needs-review', kind: 'no-state-cue' });
    });

    it('asks a person when the link is on a line of its own', () => {
      expect(detectLinkColorOnly({ inSentence: false, cues: [[]], ratio: 2.6 })).toEqual({
        pass: false,
        tier: 'needs-review',
        kind: 'low-contrast',
      });
    });

    it('asks a person when the link looks exactly like the text', () => {
      expect(detectLinkColorOnly({ inSentence: true, cues: [[]], ratio: 1 })).toEqual({
        pass: false,
        tier: 'needs-review',
        kind: 'same-style',
      });
    });

    it('asks a person when the colors cannot be compared', () => {
      expect(detectLinkColorOnly({ inSentence: true, cues: [[]], ratio: undefined })).toEqual({
        pass: false,
        tier: 'needs-review',
        kind: 'unmeasured',
      });
    });

    it('asks a person when a 3:1 link adds no cue on hover or focus (G183)', () => {
      expect(
        detectLinkColorOnly({
          inSentence: true,
          cues: [[]],
          ratio: 3.3,
          hover: false,
          focus: true,
        }),
      ).toEqual({ pass: false, tier: 'needs-review', kind: 'no-state-cue' });
    });

    it('passes a 3:1 link with a cue on hover and focus (G183)', () => {
      expect(
        detectLinkColorOnly({ inSentence: true, cues: [[]], ratio: 3.3, hover: true, focus: true }),
      ).toEqual({ pass: true, cues: [] });
    });

    it('asks a person when hover adds no cue, even if focus could not be measured', () => {
      expect(
        detectLinkColorOnly({ inSentence: true, cues: [[]], ratio: 3.6, hover: false }),
      ).toEqual({ pass: false, tier: 'needs-review', kind: 'no-state-cue' });
    });

    it('says nothing when one state has a cue and the other was not measured', () => {
      expect(
        detectLinkColorOnly({ inSentence: true, cues: [[]], ratio: 3.6, hover: true }),
      ).toBeUndefined();
    });

    it('says nothing about a 3:1 link when neither state was measured', () => {
      expect(detectLinkColorOnly({ inSentence: true, cues: [[]], ratio: 3.3 })).toBeUndefined();
    });

    it('passes a link with a strong cue, whatever its color', () => {
      expect(
        detectLinkColorOnly({ inSentence: true, cues: [['underline'], ['underline']], ratio: 1 }),
      ).toEqual({
        pass: true,
        cues: ['underline'],
      });
    });

    it('passes only on a strong cue that holds against every reference', () => {
      // A bold link next to a bold label: bold against the body text, not against the label.
      expect(
        detectLinkColorOnly({ inSentence: true, cues: [['weight'], []], ratio: 2.6 }),
      ).toBeUndefined();
    });

    it('says nothing about a link with only a weak cue', () => {
      expect(
        detectLinkColorOnly({ inSentence: true, cues: [['font'], []], ratio: 1.5 }),
      ).toBeUndefined();
    });
  });
});
