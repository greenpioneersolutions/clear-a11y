import type { FocusStop, Rect } from '@clear-a11y/core';

/**
 * Evidence captured with an issue a tester logs (#182): a screenshot crop of the element with a
 * margin, a screenshot of the visible page, the keyboard path to the element, its
 * accessibility-tree snippet and what the virtual screen reader says for it and its neighbours.
 * Pure functions only: `evidence-capture.ts` does the browser I/O.
 *
 * The screenshots are user data. They are stored as data URIs inside the session folder's files
 * (`session.json`, `audit.json`, `audit.html`) and nowhere else, never in fixture drafts.
 */

/** Largest screenshot kept, decoded bytes. Element crops are small; a bigger one is dropped. */
export const MAX_EVIDENCE_IMAGE_BYTES = 1_000_000;
/** Most stops kept in a logged issue's focus path (the last ones, ending at the element). */
export const MAX_LOGGED_FOCUS_STOPS = 50;
/** Most lines and characters kept from the element's accessibility-tree snippet. */
export const MAX_AX_LINES = 40;
export const MAX_AX_CHARS = 4000;
/**
 * Most lines and characters kept from the virtual screen reader's reading around the element
 * (engine-at `formatSpokenAround`: up to 3 lines before, 11 for the element, 3 after).
 */
export const MAX_ANNOUNCEMENT_LINES = 20;
export const MAX_ANNOUNCEMENT_CHARS = 3000;
/**
 * Longest wait for the virtual screen reader, which reads the page from the top to the element:
 * when an issue is logged, and when the tester asks for a reading in the overlay (#398).
 */
export const ANNOUNCEMENT_TIMEOUT_MS = 15_000;
/** Margin around the element in its screenshot crop, CSS pixels. */
export const CROP_MARGIN = 24;
/** Longest accessible name kept for a focus stop. */
const MAX_STOP_NAME = 80;
const MAX_STOP_SELECTOR = 500;

/** Base64 PNG or JPEG data URI. Linear: one character class, no nested quantifiers. */
const IMAGE_DATA_URI = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Decoded size of a base64 payload. */
function base64Bytes(payload: string): number {
  const pad = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
  return Math.floor((payload.length * 3) / 4) - pad;
}

/** True for a well-formed PNG or JPEG data URI no bigger than `MAX_EVIDENCE_IMAGE_BYTES`. */
export function isEvidenceImage(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  // Bound the input before the regex: base64 is 4/3 of the bytes, plus the header.
  if (value.length > Math.ceil((MAX_EVIDENCE_IMAGE_BYTES * 4) / 3) + 64) return false;
  if (!IMAGE_DATA_URI.test(value)) return false;
  return base64Bytes(value.slice(value.indexOf(',') + 1)) <= MAX_EVIDENCE_IMAGE_BYTES;
}

export interface EncodedImage {
  mime: 'image/png' | 'image/jpeg';
  data: Uint8Array;
}

/**
 * The first image that fits the size limit, as a data URI (callers pass PNG first, then a JPEG
 * fallback). Undefined when none fits.
 */
export function imageDataUri(candidates: readonly EncodedImage[]): string | undefined {
  for (const c of candidates) {
    if (!c.data.byteLength || c.data.byteLength > MAX_EVIDENCE_IMAGE_BYTES) continue;
    return `data:${c.mime};base64,${Buffer.from(c.data).toString('base64')}`;
  }
  return undefined;
}

/** How focus reached an element: a key press, a pointer (which starts a new path), or neither. */
export type FocusVia = 'key' | 'pointer' | 'other';

/**
 * Which part of the overlay's focus trail is the keyboard path to the chosen element. `via` is the
 * trail up to and including the chosen element's last visit (the overlay starts a new trail at
 * every click on the page). A path exists only when the element itself was reached by a key; it is
 * the last `max` stops. Returns the index of the first stop, or undefined when there is no path.
 */
export function keyboardPathStart(
  via: readonly FocusVia[],
  max = MAX_LOGGED_FOCUS_STOPS,
): number | undefined {
  if (!via.length || via[via.length - 1] !== 'key') return undefined;
  return Math.max(0, via.length - Math.max(1, max));
}

/** A focus stop as read from the page (untrusted text). */
export interface RawFocusStop {
  selector: string;
  name?: string;
  role?: string;
  /** Page coordinates when the issue was logged. */
  rect?: Rect;
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const finite = (r: Rect) =>
  [r.x, r.y, r.width, r.height].every((n) => typeof n === 'number' && Number.isFinite(n));

/**
 * Focus stops in `evidence.focusPath` form: numbered from 0, names and selectors clipped, empty
 * selectors dropped, and a stop that repeats the one before it (focus left and came back without
 * moving anywhere else on the page) kept once.
 */
export function toFocusStops(raw: readonly RawFocusStop[]): FocusStop[] {
  const out: FocusStop[] = [];
  for (const s of raw) {
    const selector = clip(s.selector.trim(), MAX_STOP_SELECTOR);
    if (!selector) continue;
    if (out[out.length - 1]?.selector === selector) continue;
    const name = s.name?.replace(/\s+/g, ' ').trim();
    const role = s.role?.trim();
    out.push({
      index: out.length,
      selector,
      ...(name ? { name: clip(name, MAX_STOP_NAME) } : {}),
      ...(role ? { role: clip(role, 40) } : {}),
      ...(s.rect && finite(s.rect)
        ? {
            rect: {
              x: Math.round(s.rect.x),
              y: Math.round(s.rect.y),
              width: Math.round(s.rect.width),
              height: Math.round(s.rect.height),
            },
          }
        : {}),
    });
  }
  return out.slice(-MAX_LOGGED_FOCUS_STOPS).map((s, index) => ({ ...s, index }));
}

/**
 * The element's accessibility-tree snippet (Playwright's ARIA snapshot of its subtree), cut to
 * `MAX_AX_LINES` lines and `MAX_AX_CHARS` characters, with a last line saying how much was cut.
 * Undefined when empty.
 */
export function clipAxSnapshot(
  text: string | undefined,
  maxLines = MAX_AX_LINES,
  maxChars = MAX_AX_CHARS,
): string | undefined {
  if (!text) return undefined;
  const all = text.slice(0, maxChars * 2).split('\n');
  while (all.length && !all[all.length - 1]?.trim()) all.pop();
  if (!all.length) return undefined;
  const kept: string[] = [];
  let size = 0;
  for (const line of all) {
    if (kept.length >= maxLines || size + line.length + 1 > maxChars) break;
    kept.push(line);
    size += line.length + 1;
  }
  if (!kept.length) kept.push(clip(all[0] ?? '', maxChars));
  const cut = all.length - kept.length;
  const truncated = cut > 0 || text.length > maxChars * 2;
  return truncated
    ? `${kept.join('\n')}\n… (${cut > 0 ? `${cut} more lines` : 'cut'})`
    : kept.join('\n');
}

/** Evidence of a logged issue, as `createManualFinding` takes it. Every part is optional. */
export interface LoggedEvidence {
  /** Data URI of the element with a margin. */
  screenshot?: string;
  /** Data URI of the visible part of the page. */
  viewportScreenshot?: string;
  /** The keyboard path to the element, ending at it. */
  focusPath?: FocusStop[];
  /** The element's accessibility-tree snippet. */
  axTree?: string;
  /**
   * What engine-at's virtual screen reader says for the element and the items just before and
   * after it, one stop per line ("Before: link, Home", "This element: button, Menu"). Stored as
   * `evidence.announcement`.
   */
  announcement?: string;
}

/**
 * Checks and normalizes captured evidence before it is stored. Screenshots must be PNG or JPEG
 * data URIs within the size limit; the focus path, tree text and announcement are clipped. Parts
 * that fail are dropped, never stored half-valid.
 */
export function assembleEvidence(input: LoggedEvidence): LoggedEvidence {
  const focusPath = input.focusPath?.length ? toFocusStops(input.focusPath) : [];
  const axTree = clipAxSnapshot(input.axTree);
  const announcement = clipAxSnapshot(
    input.announcement,
    MAX_ANNOUNCEMENT_LINES,
    MAX_ANNOUNCEMENT_CHARS,
  );
  return {
    ...(isEvidenceImage(input.screenshot) ? { screenshot: input.screenshot } : {}),
    ...(isEvidenceImage(input.viewportScreenshot)
      ? { viewportScreenshot: input.viewportScreenshot }
      : {}),
    ...(focusPath.length ? { focusPath } : {}),
    ...(axTree ? { axTree } : {}),
    ...(announcement ? { announcement } : {}),
  };
}
