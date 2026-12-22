import {
  detectHiddenInformativeImage,
  imageHiddenInformativeRule,
  type HiddenImageInput,
} from './image-hidden-informative.js';

const image = (more: Partial<HiddenImageInput>): HiddenImageInput => ({
  alt: null,
  role: '',
  ariaHidden: false,
  presentationalConflict: false,
  title: '',
  description: '',
  nearbyText: '',
  ...more,
});

describe('at/image-hidden-informative', () => {
  it('has rule metadata', () => {
    expect(imageHiddenInformativeRule.id).toBe('at/image-hidden-informative');
    expect(imageHiddenInformativeRule.wcag).toEqual(['1.1.1']);
    expect(imageHiddenInformativeRule.tier).toBe('needs-review');
  });

  it('detects alt text hidden with aria-hidden or a presentational role (ACT e88epe)', () => {
    expect(detectHiddenInformativeImage(image({ alt: 'W3C logo', ariaHidden: true }))).toEqual({
      reason: 'hidden-with-alt',
      text: 'W3C logo',
      hiddenBy: 'aria-hidden',
    });
    expect(detectHiddenInformativeImage(image({ alt: 'W3C logo', role: 'none' }))).toMatchObject({
      reason: 'hidden-with-alt',
      hiddenBy: 'role',
    });
    expect(
      detectHiddenInformativeImage(image({ alt: 'Sales rose 40%', role: 'presentation' })),
    ).toMatchObject({ hiddenBy: 'role' });
  });

  it('detects alt="" with a title or a description (GDS)', () => {
    expect(detectHiddenInformativeImage(image({ alt: '', title: 'BBC' }))).toEqual({
      reason: 'empty-alt-with-title',
      text: 'BBC',
      hiddenBy: 'empty-alt',
    });
    expect(
      detectHiddenInformativeImage(image({ alt: '', description: 'Opening hours: 9 to 5' })),
    ).toMatchObject({ reason: 'empty-alt-with-description' });
    // A presentational role and no alt hide it the same way.
    expect(
      detectHiddenInformativeImage(image({ role: 'none', title: 'Floor plan' })),
    ).toMatchObject({ reason: 'empty-alt-with-title', hiddenBy: 'role' });
  });

  it('does not flag the correct pattern', () => {
    // Exposed images.
    expect(detectHiddenInformativeImage(image({ alt: 'W3C logo' }))).toBeNull();
    expect(detectHiddenInformativeImage(image({ title: 'W3C logo' }))).toBeNull();
    // role="none" is ignored on a focusable image or one with a global ARIA attribute.
    expect(
      detectHiddenInformativeImage(
        image({ alt: 'W3C logo', role: 'none', presentationalConflict: true }),
      ),
    ).toBeNull();
    // Decorative images, and text the author marked as decoration (ACT e88epe, GDS).
    expect(detectHiddenInformativeImage(image({ alt: '' }))).toBeNull();
    expect(detectHiddenInformativeImage(image({ alt: '', ariaHidden: true }))).toBeNull();
    expect(
      detectHiddenInformativeImage(image({ alt: 'ignore me', role: 'none', nearbyText: 'Hi' })),
    ).toBeNull();
    expect(
      detectHiddenInformativeImage(image({ alt: 'Decorative line clipart', role: 'presentation' })),
    ).toBeNull();
    // Text already said next to the image.
    expect(
      detectHiddenInformativeImage(
        image({ alt: 'Acme', ariaHidden: true, nearbyText: 'Acme Corporation, since 1970' }),
      ),
    ).toBeNull();
    expect(
      detectHiddenInformativeImage(
        image({ alt: '', title: 'Download the report', nearbyText: 'Download the report (PDF)' }),
      ),
    ).toBeNull();
    // A title of punctuation only says nothing.
    expect(detectHiddenInformativeImage(image({ alt: '', title: '-' }))).toBeNull();
  });
});
