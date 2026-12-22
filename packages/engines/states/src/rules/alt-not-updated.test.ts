import {
  altNotUpdatedRule,
  detectAltNotUpdated,
  isPlaybackControl,
  pictureKey,
  type ImageRead,
} from './alt-not-updated.js';

const read = (src: string, alt = 'Red wool jacket, front', more: Partial<ImageRead> = {}) => ({
  src,
  alt,
  shown: true,
  loaded: true,
  ...more,
});

describe('states/alt-not-updated', () => {
  it('has rule metadata', () => {
    expect(altNotUpdatedRule.id).toBe('states/alt-not-updated');
    expect(altNotUpdatedRule.wcag).toEqual(['1.1.1']);
    expect(altNotUpdatedRule.tier).toBe('needs-review');
  });

  it('detects a new picture that kept the old alt text (F20)', () => {
    expect(detectAltNotUpdated(read('/img/jacket-front.jpg'), read('/img/jacket-back.jpg'))).toBe(
      true,
    );
    expect(detectAltNotUpdated(read('/img/slide-1.jpg'), read('/img/slide-2.jpg'))).toBe(true);
  });

  it('does not flag the correct pattern', () => {
    // The alt changed with the picture.
    expect(
      detectAltNotUpdated(
        read('/img/jacket-front.jpg'),
        read('/img/jacket-back.jpg', 'Red wool jacket, back'),
      ),
    ).toBe(false);
    // Same picture, another size or cache key.
    expect(detectAltNotUpdated(read('/img/shoe-400w.jpg'), read('/img/shoe-800w.jpg'))).toBe(false);
    expect(detectAltNotUpdated(read('/img/shoe.jpg?v=1'), read('/img/shoe.jpg?v=2'))).toBe(false);
    expect(detectAltNotUpdated(read('/img/logo.png'), read('/img/logo@2x.png'))).toBe(false);
    // A lazy image loading its real source.
    expect(
      detectAltNotUpdated(
        read('data:image/gif;base64,R0lGOD', 'Shoe', { loaded: false }),
        read('/img/shoe.jpg', 'Shoe'),
      ),
    ).toBe(false);
    // A paused animation shows a still frame of the same picture.
    expect(
      detectAltNotUpdated(read('/animated/loop-forever.gif'), read('/animated/still.gif')),
    ).toBe(false);
    expect(detectAltNotUpdated(read('/video/intro.gif'), read('/video/intro-poster.jpg'))).toBe(
      false,
    );
    // Decorative images, unchanged images, and images that went away.
    expect(detectAltNotUpdated(read('/a.jpg', ''), read('/b.jpg', ''))).toBe(false);
    expect(detectAltNotUpdated(read('/a.jpg'), read('/a.jpg'))).toBe(false);
    expect(detectAltNotUpdated(read('/a.jpg'), read('/b.jpg', undefined, { shown: false }))).toBe(
      false,
    );
  });

  it('recognises controls that pause or play an animation', () => {
    expect(isPlaybackControl('Pause animation')).toBe(true);
    expect(isPlaybackControl('Play')).toBe(true);
    expect(isPlaybackControl('Next slide')).toBe(false);
    expect(isPlaybackControl('Red')).toBe(false);
  });

  it('keeps the parts of a path that name the picture', () => {
    expect(pictureKey('https://cdn.example.com/img/Shoe-800w.JPG?x=1#y')).toBe(
      'https://cdn.example.com/img/shoe.jpg',
    );
    expect(pictureKey('/img/slide-2.jpg')).toBe('/img/slide-2.jpg');
    expect(pictureKey('/img/photo-400x300.webp')).toBe('/img/photo.webp');
    expect(pictureKey(`/img/${'1'.repeat(50_000)}x.jpg`)).toContain('/img/');
  });
});
