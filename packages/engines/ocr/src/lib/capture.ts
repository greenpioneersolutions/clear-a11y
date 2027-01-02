import type { CDPSession } from '@clear-a11y/browser';

/** A capture area in document coordinates, CSS pixels, with the scale to render it at. */
export interface OcrClip {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
}

/** Longest side of a capture sent to OCR, in device pixels. */
export const MAX_CAPTURE_SIDE = 4096;
/** Images shorter than this (CSS px) are rendered at 3x, others at 2x: small text reads better big. */
const SMALL_HEIGHT = 48;

/**
 * Pure: where and how big to capture an image for OCR. Rendered at device scale 2 (3 for images
 * under 48 CSS px tall), because Tesseract reads text poorly below about 20 pixels high, and
 * scaled down when a side would pass `MAX_CAPTURE_SIDE`. Null for an empty or off-page box.
 */
export function ocrClip(box: {
  x: number;
  y: number;
  width: number;
  height: number;
}): OcrClip | null {
  const x = Math.max(0, box.x);
  const y = Math.max(0, box.y);
  const width = box.x + box.width - x;
  const height = box.y + box.height - y;
  if (!(width >= 1 && height >= 1)) return null;
  const wanted = height < SMALL_HEIGHT ? 3 : 2;
  const fit = MAX_CAPTURE_SIDE / Math.max(width, height);
  const scale = Math.max(0.25, Math.min(wanted, fit));
  return { x, y, width, height, scale: Math.round(scale * 100) / 100 };
}

/**
 * PNG bytes of one area of the page, rendered at `clip.scale` through the DevTools protocol
 * (`Page.captureScreenshot`), so a 1x page still gives OCR 2x pixels. Nothing is saved: the
 * pixels go to OCR only. Undefined when the capture fails.
 */
export async function captureClip(
  session: Pick<CDPSession, 'send'>,
  clip: OcrClip,
): Promise<Uint8Array | undefined> {
  try {
    const shot = await session.send('Page.captureScreenshot', {
      format: 'png',
      clip,
      captureBeyondViewport: true,
      fromSurface: true,
    });
    return shot.data ? Buffer.from(shot.data, 'base64') : undefined;
  } catch {
    return undefined;
  }
}
