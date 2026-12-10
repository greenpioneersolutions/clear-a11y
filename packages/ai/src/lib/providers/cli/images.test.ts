import { describe, expect, it } from 'vitest';
import { imageFiles } from './images.js';

const b64 = (s: string) => Buffer.from(s).toString('base64');

describe('imageFiles', () => {
  it('returns [] for none', () => {
    expect(imageFiles(undefined)).toEqual([]);
    expect(imageFiles([])).toEqual([]);
  });
  it('maps media types to extensions and decodes data', () => {
    const out = imageFiles([
      { mediaType: 'image/png', data: b64('a') },
      { mediaType: 'image/jpeg', data: b64('b') },
      { mediaType: 'image/jpg', data: b64('c') },
      { mediaType: 'image/gif', data: b64('d') },
      { mediaType: 'IMAGE/WEBP', data: b64('e') },
      { mediaType: 'image/x-weird', data: b64('f') },
    ]);
    expect(out.map((f) => f.name)).toEqual([
      'image-0.png',
      'image-1.jpg',
      'image-2.jpg',
      'image-3.gif',
      'image-4.webp',
      'image-5.bin',
    ]);
    expect(out[0].data).toEqual(Buffer.from('a'));
    expect(out[5].data.toString()).toBe('f');
  });
});
