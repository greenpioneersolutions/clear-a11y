import type { CompletionImage } from '../types.js';

function ext(mediaType: string): string {
  switch (mediaType.toLowerCase()) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/gif':
      return 'gif';
    case 'image/webp':
      return 'webp';
    default:
      return 'bin';
  }
}

/** Jail files for a request's images: `image-<i>.<ext>` with the decoded bytes. */
export function imageFiles(
  images: CompletionImage[] | undefined,
): { name: string; data: Buffer }[] {
  return (images ?? []).map((img, i) => ({
    name: `image-${i}.${ext(img.mediaType)}`,
    data: Buffer.from(img.data, 'base64'),
  }));
}
