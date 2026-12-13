import {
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

    it('does not count a small weight step', () => {
      expect(restCues(style({ fontWeight: 500 }), text, false)).toEqual([]);
    });

    it('lists weak cues: font, size, case, shadow, background, background image', () => {
      expect(restCues(style({ fontFamily: 'Georgia, serif' }), text, false)).toEqual(['font']);
      expect(restCues(style({ fontSize: 20 }), text, false)).toEqual(['size']);
      expect(restCues(style({ textTransform: 'uppercase' }), text, false)).toEqual(['case']);
      expect(restCues(style({ boxShadow: true }), text, false)).toEqual(['shadow']);
      expect(restCues(style({ background: 'rgb(255, 255, 0)' }), text, false)).toEqual([
        'background',
      ]);
      expect(restCues(style({ backgroundImage: true }), text, false)).toEqual([
        'background-image',
      ]);
    });

    it('treats font stacks that differ only in quotes and spaces as the same font', () => {
      expect(
        restCues(style({ fontFamily: '"Times New Roman",Times' }), style({ fontFamily: "'Times New Roman', Times" }), false),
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

  describe('linkTextContrast', () => {
    it('measures the link color against the text color', () => {
      const r = linkTextContrast(style({ color: 'rgb(31, 95, 158)' }), text);
      expect(r).toBeGreaterThan(2.6);
      expect(r).toBeLessThan(2.7);
    });

    it('is undefined for translucent colors, opacity or filters', () => {
      expect(linkTextContrast(style({ color: 'rgba(31, 95, 158, 0.5)' }), text)).toBeUndefined();
      expect(linkTextContrast(style({ repainted: true }), text)).toBeUndefined();
    });
  });

  describe('detectLinkColorOnly', () => {
    it('is a violation for a link in a sentence told apart only by a color under 3:1', () => {
      expect(detectLinkColorOnly({ sameLine: true, cues: [], ratio: 2.6 })).toEqual({
        pass: false,
        tier: 'violation',
        kind: 'low-contrast',
      });
    });

    it('asks a person when the link is on a line of its own', () => {
      expect(detectLinkColorOnly({ sameLine: false, cues: [], ratio: 2.6 })).toEqual({
        pass: false,
        tier: 'needs-review',
        kind: 'low-contrast',
      });
    });

    it('asks a person when the link looks exactly like the text', () => {
      expect(detectLinkColorOnly({ sameLine: true, cues: [], ratio: 1 })).toEqual({
        pass: false,
        tier: 'needs-review',
        kind: 'same-style',
      });
    });

    it('asks a person when the colors cannot be compared', () => {
      expect(detectLinkColorOnly({ sameLine: true, cues: [], ratio: undefined })).toEqual({
        pass: false,
        tier: 'needs-review',
        kind: 'unmeasured',
      });
    });

    it('asks a person when a 3:1 link adds no cue on hover or focus (G183)', () => {
      expect(
        detectLinkColorOnly({ sameLine: true, cues: [], ratio: 3.3, hover: false, focus: true }),
      ).toEqual({ pass: false, tier: 'needs-review', kind: 'no-state-cue' });
    });

    it('passes a 3:1 link with a cue on hover and focus (G183)', () => {
      expect(
        detectLinkColorOnly({ sameLine: true, cues: [], ratio: 3.3, hover: true, focus: true }),
      ).toEqual({ pass: true, cues: [] });
    });

    it('says nothing about a 3:1 link whose hover was not measured', () => {
      expect(detectLinkColorOnly({ sameLine: true, cues: [], ratio: 3.3 })).toBeUndefined();
    });

    it('passes a link with a strong cue, whatever its color', () => {
      expect(detectLinkColorOnly({ sameLine: true, cues: ['underline'], ratio: 1 })).toEqual({
        pass: true,
        cues: ['underline'],
      });
    });

    it('says nothing about a link with only a weak cue', () => {
      expect(detectLinkColorOnly({ sameLine: true, cues: ['font'], ratio: 1.5 })).toBeUndefined();
    });
  });
});
