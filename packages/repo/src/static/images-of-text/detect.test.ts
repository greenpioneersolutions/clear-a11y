import {
  detectSourceImageOfText,
  fileNameOf,
  fileNameSaysIcon,
  imagePath,
  resolveSvgFile,
  type SourceImageInput,
} from './detect.js';

const image = (over: Partial<SourceImageInput>): SourceImageInput => ({
  alt: 'Shoes',
  title: '',
  fileName: 'shoe.jpg',
  svgText: '',
  soleContentOf: null,
  linkedHome: false,
  firstInHeader: false,
  inFigure: false,
  hints: '',
  ...over,
});
const signal = (over: Partial<SourceImageInput>) => detectSourceImageOfText(image(over))?.signal;

describe('detectSourceImageOfText', () => {
  it('reports an SVG file that draws words', () => {
    expect(
      detectSourceImageOfText(image({ fileName: 'free-returns.svg', svgText: ' Free  returns ' })),
    ).toEqual({ signal: 'svg-text', text: 'Free returns' });
    expect(signal({ fileName: 'mark.svg', svgText: '1' })).toBeUndefined();
  });

  it('reports the only content of a link, button or heading with a text file name', () => {
    expect(signal({ alt: 'Boots', fileName: 'nav_boots.gif', soleContentOf: 'link' })).toBe(
      'sole-content',
    );
    expect(signal({ alt: undefined, fileName: 'btn-subscribe.png', soleContentOf: 'button' })).toBe(
      'sole-content',
    );
    // A short label on a wide, short image: the written size says it is a line of words.
    expect(signal({ alt: 'New arrivals', soleContentOf: 'heading', width: 400, height: 60 })).toBe(
      'sole-content',
    );
    // Without a file name that says text or a written size, it may be an icon.
    expect(
      signal({ alt: 'Search', fileName: 'search.svg', soleContentOf: 'button' }),
    ).toBeUndefined();
    // A square image in a link isn't a line of words.
    expect(
      signal({
        alt: 'Boots',
        fileName: 'nav_boots.gif',
        soleContentOf: 'link',
        width: 60,
        height: 60,
      }),
    ).toBeUndefined();
  });

  it('reports a sentence alt on the only content of a heading or button, or on a banner', () => {
    const sentence = 'Free delivery on every order over twenty pounds this week.';
    expect(signal({ alt: sentence, soleContentOf: 'heading' })).toBe('sentence-alt');
    expect(signal({ alt: sentence, width: 900, height: 200 })).toBe('sentence-alt');
    // A sentence on a photo in a card link is a description, not printed words.
    expect(signal({ alt: sentence, soleContentOf: 'link' })).toBeUndefined();
    expect(
      signal({ alt: 'Picture of a woman hiking a trail at sunrise.', soleContentOf: 'heading' }),
    ).toBeUndefined();
  });

  it('reports a file name that says it is text unless the written size is not wide', () => {
    expect(signal({ alt: '', fileName: 'heading-offers.png' })).toBe('file-name');
    expect(signal({ alt: 'Sale', fileName: 'textimage.jpg', width: 600, height: 100 })).toBe(
      'file-name',
    );
    expect(
      signal({ alt: 'Sale', fileName: 'heading-offers.png', width: 300, height: 300 }),
    ).toBeUndefined();
  });

  it.each<Partial<SourceImageInput>>([
    { alt: 'Trail Shop logo', fileName: 'heading-logo.png' },
    { fileName: 'site-logo.svg', svgText: 'Trail Shop' },
    { fileName: 'title.png', hints: 'navbar-brand' },
    { fileName: 'heading-chart.png' },
    { fileName: 'btn-close.svg', soleContentOf: 'button' },
    { fileName: 'nav-arrow.png', soleContentOf: 'link' },
    { fileName: 'title-bg.jpg' },
    { fileName: 'title-divider.svg', alt: '' },
    { fileName: 'heading.png', inFigure: true },
    { fileName: 'heading.png', firstInHeader: true },
    { fileName: 'nav-home.png', alt: 'Trail Shop', linkedHome: true, soleContentOf: 'link' },
    { fileName: 'heading.png', width: 8, height: 8 },
    { fileName: 'banner.png', alt: '' },
    { fileName: 'promo.png', alt: 'Promo' },
  ])('leaves out %o', (over) => {
    expect(detectSourceImageOfText(image(over))).toBeNull();
  });

  it('keeps an image linked home when its alt is "Home"', () => {
    expect(
      signal({ fileName: 'nav-home.png', alt: 'Home', linkedHome: true, soleContentOf: 'link' }),
    ).toBe('sole-content');
  });
});

describe('fileNameSaysIcon', () => {
  it('reads icon and decoration words', () => {
    expect(fileNameSaysIcon('btn-close.svg')).toBe(true);
    expect(fileNameSaysIcon('navIcon.png')).toBe(true);
    expect(fileNameSaysIcon('btn-subscribe.png')).toBe(false);
  });
});

describe('imagePath and fileNameOf', () => {
  it('keeps the path of an image file and drops query and hash', () => {
    expect(imagePath('/img/btn-buy.png?v=2#x')).toBe('/img/btn-buy.png');
    expect(imagePath('@/assets/heading.SVG')).toBe('@/assets/heading.SVG');
    expect(fileNameOf('/img/btn-buy.png')).toBe('btn-buy.png');
    expect(fileNameOf('btn-buy.png')).toBe('btn-buy.png');
  });

  it.each([
    'data:image/svg+xml,<svg></svg>',
    'DATA:image/png;base64,AAAA',
    'javascript:alert(1)//.png',
    'vbscript:x.png',
    'https://cdn.example.com/btn.png',
    '/api/image',
    '',
  ])('ignores %s', (src) => {
    expect(imagePath(src)).toBeUndefined();
  });

  it('stays fast on a long source', () => {
    const start = Date.now();
    imagePath(`${'/'.repeat(100_000)}a.png`);
    imagePath(`a${'?'.repeat(100_000)}`);
    expect(Date.now() - start).toBeLessThan(500);
  });
});

describe('resolveSvgFile', () => {
  const files = [
    '/repo/apps/shop/public/img/promo.svg',
    '/repo/apps/blog/public/img/promo.svg',
    '/repo/apps/shop/src/assets/heading.svg',
    '/repo/apps/shop/src/components/badge.svg',
  ];

  it('resolves a relative path from the template file', () => {
    expect(resolveSvgFile('./badge.svg', '/repo/apps/shop/src/components/Card.tsx', files)).toBe(
      '/repo/apps/shop/src/components/badge.svg',
    );
    expect(
      resolveSvgFile('../assets/heading.svg', '/repo/apps/shop/src/components/Card.tsx', files),
    ).toBe('/repo/apps/shop/src/assets/heading.svg');
    expect(resolveSvgFile('./missing.svg', '/repo/apps/shop/src/Card.tsx', files)).toBeUndefined();
  });

  it('matches a public path or an alias by its end, nearest the template first', () => {
    expect(resolveSvgFile('/img/promo.svg', '/repo/apps/blog/src/Post.tsx', files)).toBe(
      '/repo/apps/blog/public/img/promo.svg',
    );
    expect(resolveSvgFile('/img/promo.svg', '/repo/apps/shop/src/Home.tsx', files)).toBe(
      '/repo/apps/shop/public/img/promo.svg',
    );
    expect(resolveSvgFile('@/assets/heading.svg', '/repo/apps/shop/src/App.vue', files)).toBe(
      '/repo/apps/shop/src/assets/heading.svg',
    );
    expect(resolveSvgFile('/img/promo.png', '/repo/apps/shop/src/Home.tsx', files)).toBeUndefined();
  });

  it('reads Windows paths', () => {
    expect(
      resolveSvgFile('./badge.svg', 'C:\\repo\\src\\Card.tsx', ['C:\\repo\\src\\badge.svg']),
    ).toBe('C:\\repo\\src\\badge.svg');
  });
});
