import { detectIconFontName, iconFontNoNameRule } from './icon-font-no-name.js';

const control = (more: Partial<Parameters<typeof detectIconFontName>[0]>) => ({
  labelled: '',
  title: '',
  contents: '',
  pseudoContents: [] as string[],
  ...more,
});

describe('at/icon-font-no-name', () => {
  it('has rule metadata', () => {
    expect(iconFontNoNameRule.id).toBe('at/icon-font-no-name');
    expect(iconFontNoNameRule.wcag).toEqual(['1.1.1']);
    expect(iconFontNoNameRule.tier).toBe('likely');
  });

  it('detects a name made only of private-use characters', () => {
    // Font Awesome inserts its glyph with CSS: content: "\f07a".
    expect(detectIconFontName(control({ pseudoContents: ['"\\f07a"'] }))).toEqual(['U+F07A']);
    // The glyph written in the HTML.
    expect(detectIconFontName(control({ contents: '\ue8b6' }))).toEqual(['U+E8B6']);
    expect(
      detectIconFontName(control({ contents: ' \ue8b6 \ue8b6 ', pseudoContents: ['none'] })),
    ).toEqual(['U+E8B6']);
  });

  it('does not flag the correct pattern', () => {
    // A real name from aria-label, title, visually hidden text or a CSS alternative.
    expect(
      detectIconFontName(control({ labelled: 'Basket', pseudoContents: ['"\\f07a"'] })),
    ).toBeNull();
    expect(detectIconFontName(control({ title: 'Basket', contents: '\uf07a' }))).toBeNull();
    expect(
      detectIconFontName(control({ contents: 'Basket', pseudoContents: ['"\\f07a"'] })),
    ).toBeNull();
    expect(detectIconFontName(control({ pseudoContents: ['"\\f07a" / "Basket"'] }))).toBeNull();
    // Hidden with an empty alternative, or no icon at all: an empty name is axe's to report.
    expect(detectIconFontName(control({ pseudoContents: ['"\\f07a" / ""'] }))).toBeNull();
    expect(detectIconFontName(control({}))).toBeNull();
    // A Material Icons ligature is a word.
    expect(detectIconFontName(control({ contents: 'search' }))).toBeNull();
  });
});
