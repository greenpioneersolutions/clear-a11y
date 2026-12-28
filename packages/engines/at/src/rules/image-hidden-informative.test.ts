import {
  brandNamedNearby,
  brandWords,
  decorativeFileName,
  detectHiddenInformativeImage,
  imageHiddenInformativeRule,
  logoFileName,
  logoHint,
  loneImage,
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
  src: '',
  hints: '',
  // Size 0 keeps the lone-image check out of the tests that aren't about it.
  width: 0,
  height: 0,
  scope: 'main',
  scopeText: '',
  scopeOthers: 0,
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

  describe('logos marked as decoration', () => {
    const ACT_LOGO = '/WAI/content-assets/wcag-act-rules/test-assets/shared/w3c-logo.png';

    it('reads "logo" as a whole word in the file name or path', () => {
      expect(logoFileName('logo.png')).toBe('logo.png');
      expect(logoFileName(ACT_LOGO)).toBe('w3c-logo.png');
      expect(logoFileName('../img/acme_logo.png')).toBe('acme_logo.png');
      expect(logoFileName('/assets/AcmeLogo.svg')).toBe('AcmeLogo.svg');
      expect(logoFileName('/img/LOGO.PNG')).toBe('LOGO.PNG');
      expect(logoFileName('https://cdn.example.com/brand/logo@2x.png?v=3#top')).toBe('logo@2x.png');
      expect(logoFileName('/static/logo2x.webp')).toBe('logo2x.webp');
      expect(logoFileName('/images/logos/fernway.png')).toBe('fernway.png');
      expect(logoFileName('/images/partner%20logo.png')).toBe('partner%20logo.png');
    });

    it('does not read other words, hosts or data URIs as a logo', () => {
      expect(logoFileName('logout.png')).toBeNull();
      expect(logoFileName('/img/catalogue.jpg')).toBeNull();
      expect(logoFileName('/icons/logon.gif')).toBeNull();
      expect(logoFileName('/img/acmelogo.png')).toBeNull();
      expect(logoFileName('/img/background.png')).toBeNull();
      expect(logoFileName('https://logo.example.com/acme.png')).toBeNull();
      expect(logoFileName('//logo.example.com/acme.png')).toBeNull();
      expect(logoFileName('/img/photo.png?ref=logo')).toBeNull();
      expect(logoFileName("data:image/svg+xml,%3Csvg id='logo'%3E%3C/svg%3E")).toBeNull();
      expect(logoFileName('')).toBeNull();
      expect(logoFileName('/')).toBeNull();
    });

    it('reads a long hostile src quickly and correctly', () => {
      const hostile = `/${'a-'.repeat(50_000)}${'/'.repeat(20_000)}${'.'.repeat(20_000)}x`;
      expect(logoFileName(hostile)).toBeNull();
      expect(logoFileName(`${'aA'.repeat(50_000)}-logo.png`)).toBe(
        `${'aA'.repeat(50_000)}-logo.png`.slice(-500).slice(0, 120),
      );
      expect(brandWords(`${'v2-'.repeat(50_000)}logo.png`)).toEqual([]);
      expect(brandNamedNearby(`${'v2-'.repeat(20_000)}logo.png`, 'x '.repeat(50_000))).toBe(true);
    });

    it('picks the brand words out of a logo file name', () => {
      expect(brandWords('fernway-logo-white.svg')).toEqual(['fernway']);
      expect(brandWords('w3c-logo.png')).toEqual(['w3c']);
      expect(brandWords('QuillPressLogo.svg')).toEqual(['quill', 'press']);
      expect(brandWords('logo.png')).toEqual([]);
      expect(brandWords('logo-200x80-v2@2x.png')).toEqual([]);
    });

    it('treats text beside the logo as its name when it says the brand', () => {
      expect(brandNamedNearby('fernway-logo.svg', 'Fernway Trust')).toBe(true);
      expect(brandNamedNearby('fernway-logo.svg', 'Our partners')).toBe(false);
      // No brand in the file name: any words beside it may be the name.
      expect(brandNamedNearby('logo.svg', 'Brightwater Bakery')).toBe(true);
      expect(brandNamedNearby('logo.svg', '')).toBe(false);
      // Brand words split from camel case still match the name written as one word.
      expect(brandNamedNearby('QuillPressLogo.svg', 'QuillPress Books')).toBe(true);
      expect(brandNamedNearby('QuillPressLogo.svg', 'Quill Press Books')).toBe(true);
    });

    it('reads "logo" as a whole word in an id or class', () => {
      expect(logoHint('logo')).toBe('logo');
      expect(logoHint('partner cert-logo')).toBe('cert-logo');
      expect(logoHint('siteLogo')).toBe('siteLogo');
      expect(logoHint('header__logo--small')).toBe('header__logo--small');
      expect(logoHint('logout-icon')).toBeNull();
      expect(logoHint('catalogue hero')).toBeNull();
      expect(logoHint('')).toBeNull();
      expect(logoHint(`${'a-'.repeat(50_000)} logo`)).toBeNull();
    });

    it('asks about an image whose class says logo only when no text is near it', () => {
      expect(
        detectHiddenInformativeImage(
          image({ alt: '', src: '/img/trust-mark.svg', hints: 'cert-mark cert-logo' }),
        ),
      ).toEqual({
        reason: 'empty-alt-logo',
        text: 'cert-logo',
        hiddenBy: 'empty-alt',
        logoBy: 'class',
      });
      // Any text beside it may be the name: no brand in the file name to look for.
      expect(
        detectHiddenInformativeImage(
          image({ alt: '', src: '/img/mark.svg', hints: 'logo', nearbyText: 'Brightwater Bakery' }),
        ),
      ).toBeNull();
      // A file name that says logo decides, whatever the class says.
      expect(
        detectHiddenInformativeImage(
          image({
            alt: '',
            src: '/img/brightwater-logo.svg',
            hints: 'logo',
            nearbyText: 'Brightwater Bakery',
          }),
        ),
      ).toBeNull();
      expect(
        detectHiddenInformativeImage(image({ alt: '', src: '/img/mark.svg', hints: 'logout' })),
      ).toBeNull();
      expect(
        detectHiddenInformativeImage(
          image({ alt: '', src: '/img/mark.svg', hints: 'logo', ariaHidden: true }),
        ),
      ).toBeNull();
    });

    it('asks about a visible logo with alt="" and no name beside it (ACT e88epe, failed 1)', () => {
      expect(detectHiddenInformativeImage(image({ alt: '', src: ACT_LOGO }))).toEqual({
        reason: 'empty-alt-logo',
        text: 'w3c-logo.png',
        hiddenBy: 'empty-alt',
        logoBy: 'file-name',
      });
      expect(
        detectHiddenInformativeImage(
          image({ alt: '', src: '/partners/fernway-logo.svg', nearbyText: 'Our partners' }),
        ),
      ).toMatchObject({ reason: 'empty-alt-logo', text: 'fernway-logo.svg' });
      // Whitespace-only alt is alt="" to browsers (ACT 23a2a8, failed example 4).
      expect(detectHiddenInformativeImage(image({ alt: ' ', src: ACT_LOGO }))).toMatchObject({
        reason: 'empty-alt-logo',
      });
    });

    it('stays quiet when the logo is named, doubly hidden or not a logo', () => {
      // The company name is beside it.
      expect(
        detectHiddenInformativeImage(
          image({ alt: '', src: 'brightwater-logo.svg', nearbyText: 'Brightwater Bakery' }),
        ),
      ).toBeNull();
      expect(
        detectHiddenInformativeImage(
          image({ alt: '', src: 'logo.svg', nearbyText: 'Brightwater Bakery' }),
        ),
      ).toBeNull();
      // aria-hidden or a presentational role says decoration a second time.
      expect(
        detectHiddenInformativeImage(image({ alt: '', src: ACT_LOGO, ariaHidden: true })),
      ).toBeNull();
      expect(
        detectHiddenInformativeImage(image({ alt: '', src: ACT_LOGO, role: 'none' })),
      ).toBeNull();
      // No alt at all, or alt text: other rules' territory (ACT 23a2a8).
      expect(
        detectHiddenInformativeImage(
          image({ src: ACT_LOGO, role: 'none', presentationalConflict: true }),
        ),
      ).toBeNull();
      expect(detectHiddenInformativeImage(image({ alt: 'W3C logo', src: ACT_LOGO }))).toBeNull();
      // Decorative images whose names aren't logos (ACT e88epe passed 1, 23a2a8).
      expect(
        detectHiddenInformativeImage(image({ alt: '', src: '/shared/fireworks.jpg' })),
      ).toBeNull();
      expect(
        detectHiddenInformativeImage(image({ alt: '', src: '/img/background.png' })),
      ).toBeNull();
      expect(detectHiddenInformativeImage(image({ alt: '', src: '/img/logout.png' }))).toBeNull();
    });
  });

  describe('a hidden image that is the only content of the main region or page', () => {
    const GDS = '../assets/test_images/bbc-blocks-dark.png';
    // The GDS "image that conveys information has an empty alt attribute" page: an 84 x 24 image
    // alone in <main>, with the page heading outside it.
    const lone = (more: Partial<HiddenImageInput>) =>
      image({ alt: '', src: GDS, width: 84, height: 24, ...more });

    it('reads decorative file names as whole words', () => {
      expect(decorativeFileName('../assets/test_images/spacer.gif')).toBe(true);
      expect(decorativeFileName('/shared/background.png')).toBe(true);
      expect(decorativeFileName('/img/hero-bg.jpg')).toBe(true);
      expect(decorativeFileName('/img/page_divider.svg')).toBe(true);
      expect(decorativeFileName('/img/LoadingSpinner.svg')).toBe(true);
      expect(decorativeFileName('https://cdn.example.com/a/spacer.gif?v=2')).toBe(true);
      expect(decorativeFileName(GDS)).toBe(false);
      expect(decorativeFileName('/img/bgcolor-chart.png')).toBe(false);
      expect(decorativeFileName('/img/lined-paper.png')).toBe(false);
      expect(decorativeFileName('https://spacer.example.com/chart.png')).toBe(false);
      expect(decorativeFileName('/img/chart.png?bg=1')).toBe(false);
      expect(decorativeFileName('data:image/png;base64,spacer')).toBe(false);
      expect(decorativeFileName('')).toBe(false);
    });

    it('reads a long hostile src quickly and correctly', () => {
      expect(decorativeFileName(`/${'a-'.repeat(50_000)}${'.'.repeat(20_000)}x`)).toBe(false);
      expect(decorativeFileName(`/${'aA'.repeat(50_000)}-spacer.gif`)).toBe(true);
      expect(
        loneImage({
          width: 100,
          height: 100,
          src: `/${'/'.repeat(50_000)}${'x-'.repeat(50_000)}`,
          scope: 'main',
          scopeText: ' '.repeat(50_000),
          scopeOthers: 0,
        }),
      ).toBe('main');
    });

    it('finds an image that is all there is in the main region or on the page', () => {
      const base = { width: 84, height: 24, src: GDS, scopeText: '', scopeOthers: 0 };
      expect(loneImage({ ...base, scope: 'main' })).toBe('main');
      expect(loneImage({ ...base, scope: 'page' })).toBe('page');
      // Punctuation alone says nothing.
      expect(loneImage({ ...base, scope: 'main', scopeText: '| –' })).toBe('main');
      // Words or other content beside it: the image is part of the page, not all of it.
      expect(
        loneImage({ ...base, scope: 'main', scopeText: 'We are here. And you are there.' }),
      ).toBeNull();
      expect(loneImage({ ...base, scope: 'main', scopeOthers: 1 })).toBeNull();
    });

    it('needs an image big enough to show something, with a source not named as decoration', () => {
      const base = { src: GDS, scope: 'main' as const, scopeText: '', scopeOthers: 0 };
      expect(loneImage({ ...base, width: 48, height: 24 })).toBe('main');
      expect(loneImage({ ...base, width: 24, height: 48 })).toBe('main');
      expect(loneImage({ ...base, width: 100, height: 1 })).toBeNull();
      expect(loneImage({ ...base, width: 300, height: 6 })).toBeNull();
      expect(loneImage({ ...base, width: 47, height: 47 })).toBeNull();
      expect(loneImage({ ...base, width: 32, height: 23 })).toBeNull();
      expect(loneImage({ ...base, width: 100, height: 100, src: '' })).toBeNull();
      expect(loneImage({ ...base, width: 100, height: 100, src: '/img/spacer.gif' })).toBeNull();
      expect(
        loneImage({ ...base, width: 300, height: 50, src: '/shared/background.png' }),
      ).toBeNull();
    });

    it('asks about the GDS image with alt="" alone in <main>', () => {
      expect(detectHiddenInformativeImage(lone({}))).toEqual({
        reason: 'hidden-lone-image',
        text: 'bbc-blocks-dark.png',
        hiddenBy: 'empty-alt',
        alone: 'main',
      });
      expect(detectHiddenInformativeImage(lone({ scope: 'page' }))).toMatchObject({
        reason: 'hidden-lone-image',
        alone: 'page',
      });
    });

    it('asks about a lone image hidden with aria-hidden or a presentational role', () => {
      expect(detectHiddenInformativeImage(lone({ alt: null, ariaHidden: true }))).toMatchObject({
        reason: 'hidden-lone-image',
        hiddenBy: 'aria-hidden',
      });
      expect(detectHiddenInformativeImage(lone({ alt: '', ariaHidden: true }))).toMatchObject({
        reason: 'hidden-lone-image',
        hiddenBy: 'aria-hidden',
      });
      expect(detectHiddenInformativeImage(lone({ alt: null, role: 'none' }))).toMatchObject({
        reason: 'hidden-lone-image',
        hiddenBy: 'role',
      });
    });

    it('lets the more specific reasons win', () => {
      // GDS "empty alt and non-empty title": the title is the better evidence.
      expect(detectHiddenInformativeImage(lone({ title: 'BBC' }))).toMatchObject({
        reason: 'empty-alt-with-title',
      });
      expect(
        detectHiddenInformativeImage(lone({ src: '/shared/w3c-logo.png', width: 72, height: 48 })),
      ).toMatchObject({ reason: 'empty-alt-logo' });
    });

    it('stays quiet on spacers, exposed images and images with text around them', () => {
      // GDS "spacer image found": a 100 x 1 spacer between two sentences.
      expect(
        detectHiddenInformativeImage(
          lone({
            src: '../assets/test_images/spacer.gif',
            width: 100,
            height: 1,
            scopeText: 'We are here. And you are there.',
          }),
        ),
      ).toBeNull();
      // ACT e88epe passed example 1: decorative fireworks beside "Happy new year!".
      expect(
        detectHiddenInformativeImage(
          lone({
            src: '/shared/fireworks.jpg',
            width: 260,
            height: 260,
            scope: 'page',
            scopeText: 'Happy new year!',
          }),
        ),
      ).toBeNull();
      // ACT 23a2a8 passed example 6: role="presentation" with no source, a CSS background.
      expect(
        detectHiddenInformativeImage(lone({ alt: null, role: 'presentation', src: '' })),
      ).toBeNull();
      // ACT 23a2a8: a focusable role="none" image is exposed, and no alt is another rule's job.
      expect(
        detectHiddenInformativeImage(
          lone({ alt: null, role: 'none', presentationalConflict: true }),
        ),
      ).toBeNull();
      expect(detectHiddenInformativeImage(lone({ alt: null }))).toBeNull();
      // Alt text: screen readers hear it.
      expect(detectHiddenInformativeImage(lone({ alt: 'BBC' }))).toBeNull();
      // Alt text that says decoration, hidden: the author agrees with the markup.
      expect(detectHiddenInformativeImage(lone({ alt: 'ignore me', role: 'none' }))).toBeNull();
    });
  });
});
