import {
  altTextSuspicion,
  altTextSuspiciousRule,
  altTextSuspiciousWcag,
  detectAltTextSuspicious,
} from './alt-text-suspicious.js';

describe('at/alt-text-suspicious', () => {
  it('has rule metadata', () => {
    expect(altTextSuspiciousRule.id).toBe('at/alt-text-suspicious');
    expect(altTextSuspiciousRule.wcag).toEqual(['1.1.1', '4.1.2']);
    expect(altTextSuspiciousRule.tier).toBe('likely');
  });

  it("cites 4.1.2 only when the alt text is a link's or button's name", () => {
    expect(altTextSuspiciousWcag(null)).toEqual(['1.1.1']);
    expect(altTextSuspiciousWcag('link')).toEqual(['1.1.1', '4.1.2']);
    expect(altTextSuspiciousWcag('button')).toEqual(['1.1.1', '4.1.2']);
  });

  it('detects file names, URLs and placeholder words', () => {
    expect(altTextSuspicion({ alt: 'IMG_2041.jpg' })).toBe('file-name');
    expect(altTextSuspicion({ alt: 'DSC01234' })).toBe('file-name');
    expect(altTextSuspicion({ alt: 'hero-banner_v2', src: '/img/hero-banner_v2.webp' })).toBe(
      'file-name',
    );
    expect(altTextSuspicion({ alt: 'https://cdn.example.com/a.png' })).toBe('url');
    expect(altTextSuspicion({ alt: 'www.example.com/team' })).toBe('url');
    for (const alt of [
      'image',
      'Photo',
      'picture 3',
      'graphic',
      'spacer',
      'Logo',
      'img1',
      'untitled',
    ]) {
      expect(altTextSuspicion({ alt }), alt).toBe('placeholder');
    }
  });

  it('does not flag the correct pattern', () => {
    for (const alt of [
      'Five team members standing in front of the Ghent office',
      'Blue trail running shoe, side view',
      'Acme Corporation',
      'Photo of the river at dusk',
      'Chart: sales doubled in 2025',
      'Team',
    ]) {
      expect(detectAltTextSuspicious({ alt, src: '/img/team-2025.jpg' }), alt).toBe(false);
    }
    expect(detectAltTextSuspicious({ alt: '' })).toBe(false);
    // A one-word name that happens to equal a plain file stem is not flagged.
    expect(detectAltTextSuspicious({ alt: 'Team', src: '/team.jpg' })).toBe(false);
  });

  it('keeps quiet when words match a well-named file (#191)', () => {
    // ACT 23a2a8 and qt1vmo passed examples: alt="W3C logo" on w3c-logo.png.
    expect(altTextSuspicion({ alt: 'W3C logo', src: '/shared/w3c-logo.png' })).toBeUndefined();
    expect(
      altTextSuspicion({ alt: 'Red wool jacket', src: '/img/red-wool-jacket.jpg' }),
    ).toBeUndefined();
    expect(altTextSuspicion({ alt: 'T-shirt', src: '/img/t-shirt.jpg' })).toBeUndefined();
    expect(
      altTextSuspicion({ alt: 'Annual report 2025', src: '/img/annual-report-2025.jpg' }),
    ).toBeUndefined();
    expect(altTextSuspicion({ alt: 'Ghent office', src: '/img/ghent_office.jpg' })).toBeUndefined();
  });

  it('flags alt text that keeps the shape of a file name (#191)', () => {
    expect(altTextSuspicion({ alt: 'red-wool-jacket', src: '/img/red-wool-jacket.jpg' })).toBe(
      'file-name',
    );
    expect(altTextSuspicion({ alt: 'banner 20250512', src: '/img/banner-20250512.jpg' })).toBe(
      'file-name',
    );
    expect(altTextSuspicion({ alt: 'ghent_office', src: '/img/ghent_office.jpg' })).toBe(
      'file-name',
    );
    for (const alt of [
      'IMG_20260512_143022',
      'PXL_20260512_143022123',
      'DSCN0042',
      'Screenshot 2026-05-12 at 14.30.22',
      'My holiday photo.JPG',
      'images/team.png',
      'hero_banner',
      'bbc-blocks-dark.png',
    ]) {
      expect(altTextSuspicion({ alt }), alt).toBe('file-name');
    }
    // A sentence that happens to end in an extension-like word is not a file name.
    expect(
      altTextSuspicion({ alt: 'Our team at the summer party in Ghent with the new office.png' }),
    ).toBeUndefined();
  });

  it('flags placeholder text, and "click" or "button" on image buttons only (#191)', () => {
    for (const alt of ['image description', 'alt tag', 'Insert alt text', '-', '*', '...']) {
      expect(altTextSuspicion({ alt }), alt).toBe('placeholder');
    }
    for (const alt of ['click', 'Click here', 'button', 'Image button']) {
      expect(altTextSuspicion({ alt, kind: 'image-button' }), alt).toBe('placeholder');
      expect(altTextSuspicion({ alt, kind: 'img' }), alt).toBeUndefined();
    }
    expect(altTextSuspicion({ alt: 'Search', kind: 'image-button' })).toBeUndefined();
    expect(altTextSuspicion({ alt: 'Submit order', kind: 'image-button' })).toBeUndefined();
  });

  it('stays fast on long adversarial text', () => {
    const start = Date.now();
    for (const alt of [
      `IMG_${'1'.repeat(50_000)}x`,
      `${'a_'.repeat(25_000)} `,
      `${'-'.repeat(50_000)}a`,
      `Screenshot ${'1 at '.repeat(10_000)}x`,
      `${'a.'.repeat(25_000)}jpg x`,
    ]) {
      altTextSuspicion({ alt, src: `/img/${alt.slice(0, 100)}.png` });
    }
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
