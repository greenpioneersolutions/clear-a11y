import {
  backgroundImageContentRule,
  detectBackgroundImageContent,
  meaningWords,
  type BackgroundImageInput,
} from './background-image-content.js';

const element = (more: Partial<BackgroundImageInput>): BackgroundImageInput => ({
  text: '',
  name: '',
  width: 120,
  height: 80,
  imageWidth: null,
  imageHeight: null,
  repeats: false,
  fileName: 'map.png',
  ...more,
});

describe('at/background-image-content', () => {
  it('has rule metadata', () => {
    expect(backgroundImageContentRule.id).toBe('at/background-image-content');
    expect(backgroundImageContentRule.wcag).toEqual(['1.1.1']);
    expect(backgroundImageContentRule.tier).toBe('needs-review');
  });

  it('detects a background image that is the only content (F3)', () => {
    expect(detectBackgroundImageContent(element({}))).toBe('only-content');
    expect(detectBackgroundImageContent(element({ width: 24, height: 24 }))).toBe('only-content');
  });

  it('detects a meaningful icon beside text (GDS)', () => {
    expect(
      detectBackgroundImageContent(
        element({
          text: "Taking too much of your pension money in early retirement could mean you don't have enough for later.",
          width: 480,
          imageWidth: 34,
          imageHeight: 34,
          fileName: 'important.png',
        }),
      ),
    ).toBe('icon-beside-text');
    expect(meaningWords('icon-warning.svg')).toEqual(['warning']);
    expect(meaningWords('status_error.png')).toEqual(['status', 'error']);
  });

  it('does not flag the correct pattern', () => {
    // Named, or too small to be content.
    expect(detectBackgroundImageContent(element({ name: 'Map of the campus' }))).toBeNull();
    expect(detectBackgroundImageContent(element({ width: 16, height: 16 }))).toBeNull();
    const text = { text: 'Opening hours', width: 400 };
    // Decoration behind or beside text: photos, patterns, ornaments, bullets.
    expect(detectBackgroundImageContent(element({ ...text }))).toBeNull();
    expect(
      detectBackgroundImageContent(
        element({
          ...text,
          imageWidth: 24,
          imageHeight: 24,
          repeats: true,
          fileName: 'warning.png',
        }),
      ),
    ).toBeNull();
    expect(
      detectBackgroundImageContent(
        element({ ...text, imageWidth: 23, imageHeight: 24, fileName: 'headline_middle.png' }),
      ),
    ).toBeNull();
    expect(
      detectBackgroundImageContent(
        element({ ...text, imageWidth: 8, imageHeight: 8, fileName: 'warning.png' }),
      ),
    ).toBeNull();
    expect(
      detectBackgroundImageContent(
        element({ ...text, imageWidth: 400, imageHeight: 300, fileName: 'warning.png' }),
      ),
    ).toBeNull();
    expect(
      detectBackgroundImageContent(
        element({ ...text, width: 40, imageWidth: 34, imageHeight: 34, fileName: 'warning.png' }),
      ),
    ).toBeNull();
    expect(meaningWords('headline_middle.png')).toEqual([]);
    expect(meaningWords('newsletter-bg.png')).toEqual([]);
    expect(meaningWords('')).toEqual([]);
    // The text already says what the icon means.
    expect(
      detectBackgroundImageContent(
        element({
          text: 'Warning: the path is closed after dark.',
          width: 400,
          imageWidth: 24,
          imageHeight: 24,
          fileName: 'warning.svg',
        }),
      ),
    ).toBeNull();
  });
});
