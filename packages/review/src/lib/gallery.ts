import { instanceKey, type Finding } from '@clear-a11y/core';
import { IMAGE_OF_TEXT_QUESTION } from '@clear-a11y/engine-at/images-of-text';
import type { ReviewSession, Verdict } from './schema.js';
import { applyVerdict, inScope } from './session.js';

/**
 * Image galleries (#210 item 5): one question per page for images that may show text (1.4.5).
 *
 * `at/image-of-text` asks a `needs-review` question for each image it suspects. On a page built
 * from pictures of words (image navigation, image buttons, banners) that is many questions that
 * all need the same look: is this a picture of words that could be real text, or a logo or text
 * whose look is essential? So the guided review shows every candidate on the page view at once,
 * each with its crop and what the engine read, and the tester marks the ones that are images of
 * text. Each image still gets its own verdict (marked: `confirmed`, not marked: `rejected`), so
 * the JSON, the audit report and calibration stay one answer per finding (ADR 0019).
 *
 * It reuses the group machinery (#177) instead of a new one: the queue holds the gallery's first
 * image as the representative and hides the rest, and each image's verdict points to the gallery
 * through `Verdict.group` (key `gallery:...`, `applied: false`: the tester saw it). The same image
 * on other pages (same instance key) gets the answer too, as a group verdict does
 * (`applied: true`), so a site banner is answered once; a later gallery that shows it again
 * starts from that answer and can change it.
 *
 * Trust rules (as for groups):
 * - A gallery answer never changes a finding or its tier, and never removes one.
 * - Saving a gallery again replaces the verdicts it gave and the ones it copied to other pages.
 * - A copied verdict never replaces a verdict the image already has.
 * - Skip never spreads: skipping a gallery marks its own images skipped and withdraws what it
 *   copied, and leaves other pages' answers alone.
 */

/** Rules whose questions are asked as one gallery per page view. */
export const GALLERY_RULES: ReadonlySet<string> = new Set(['at/image-of-text']);

/** Prefix of a gallery's key, so it never collides with an instance key. */
export const GALLERY_KEY_PREFIX = 'gallery:';

/** The one question of an images-of-text gallery: context first, the question last. */
export const GALLERY_QUESTION =
  'Logos, brand names and text whose particular look is essential are allowed. Which of these images show words that could be real text styled with CSS?';

/** Characters kept of an image's description in the gallery. */
const MAX_CAPTION = 240;

/** True for a finding whose question is asked in its page's gallery. Pure. */
export function isGalleryFinding(f: Pick<Finding, 'ruleId'>): boolean {
  return GALLERY_RULES.has(f.ruleId);
}

/** The gallery a finding belongs to: its rule on its page, viewport and state. Pure. */
export function galleryKey(f: Pick<Finding, 'ruleId' | 'page'>): string {
  return `${GALLERY_KEY_PREFIX}${f.ruleId}|${f.page.url}|${f.page.viewport}|${f.page.state}`;
}

/** True for the key of a gallery (as opposed to an instance key). Pure. */
export function isGalleryKey(key: string | undefined): boolean {
  return !!key?.startsWith(GALLERY_KEY_PREFIX);
}

/** The candidates of one rule on one page view, asked as one question. */
export interface PageGallery {
  key: string;
  ruleId: string;
  url: string;
  viewport: string;
  state: string;
  /** In review order; the first is the representative the queue shows. */
  findings: Finding[];
}

/**
 * The galleries of `findings` (in review order), in the order their first image comes. A page
 * view with one candidate still gets a gallery of one, so every image of text is asked the same
 * way. Pure.
 */
export function pageGalleries(findings: readonly Finding[]): PageGallery[] {
  const out = new Map<string, PageGallery>();
  for (const f of findings) {
    if (!isGalleryFinding(f)) continue;
    const key = galleryKey(f);
    let g = out.get(key);
    if (!g) {
      g = {
        key,
        ruleId: f.ruleId,
        url: f.page.url,
        viewport: f.page.viewport,
        state: f.page.state,
        findings: [],
      };
      out.set(key, g);
    }
    g.findings.push(f);
  }
  return [...out.values()];
}

/** True while an image of the gallery has no verdict. Pure. */
export function galleryPending(gallery: PageGallery, session: ReviewSession): boolean {
  return gallery.findings.some((f) => !session.verdicts[f.id]);
}

/**
 * What the gallery says about one image: the engine's description of what it seems to show (the
 * finding's question without the shared ending), else its message. Page text, shown as text. Pure.
 */
export function galleryCaption(f: Pick<Finding, 'question' | 'message'>): string {
  const q = (f.question ?? '').trim();
  const shows = q.endsWith(IMAGE_OF_TEXT_QUESTION)
    ? q.slice(0, q.length - IMAGE_OF_TEXT_QUESTION.length).trim()
    : '';
  const text = (shows || f.message).replace(/\s+/g, ' ').trim();
  return text.length > MAX_CAPTION ? `${text.slice(0, MAX_CAPTION - 1)}…` : text;
}

export interface GalleryAnswerInput {
  /** Ids of the images the tester marked as text that could be real text. Others: not. */
  marked: readonly string[];
  note?: string;
  /** Time the gallery was on screen; counted once, on the representative. */
  timeSpentMs?: number;
  now?: Date;
}

export interface GalleryResult {
  session: ReviewSession;
  /** What happened, for the tester (shown with the next item). */
  notice?: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Verdicts without the ones gallery `key` copied to other pages. */
function withoutCopies(verdicts: ReviewSession['verdicts'], key: string) {
  const out: ReviewSession['verdicts'] = {};
  let removed = 0;
  for (const [id, v] of Object.entries(verdicts)) {
    if (v.group?.key === key && v.group.applied && !v.carried) removed++;
    else out[id] = v;
  }
  return { verdicts: out, removed };
}

/**
 * Records a gallery answer: every image of the gallery gets its own verdict (marked: `confirmed`,
 * the rest: `rejected`), pointing to the gallery. The same image elsewhere in scope (same rule
 * and instance key) that has no verdict yet gets the same one, marked as copied. Ids in `marked`
 * that aren't in the gallery are ignored (the page is untrusted). Pure.
 */
export function applyGalleryAnswer(
  session: ReviewSession,
  gallery: PageGallery,
  input: GalleryAnswerInput,
): GalleryResult {
  const now = input.now ?? new Date();
  const inGallery = new Set(gallery.findings.map((f) => f.id));
  const marked = new Set(input.marked.filter((id) => inGallery.has(id)));
  const note = input.note?.trim();
  let next: ReviewSession = {
    ...session,
    verdicts: withoutCopies(session.verdicts, gallery.key).verdicts,
  };
  gallery.findings.forEach((f, i) => {
    next = applyVerdict(next, {
      findingId: f.id,
      verdict: marked.has(f.id) ? 'confirmed' : 'rejected',
      ...(note ? { note } : {}),
      ...(i === 0 && input.timeSpentMs ? { timeSpentMs: input.timeSpentMs } : {}),
      group: { key: gallery.key, applied: false },
      now,
    });
  });
  // The same image on other pages: the answer reaches it, as a group verdict would (#177).
  const answer = new Map(gallery.findings.map((f) => [instanceKey(f), f] as const));
  const verdicts = { ...next.verdicts };
  const pages = new Set<string>();
  let copied = 0;
  for (const f of inScope(session)) {
    if (inGallery.has(f.id) || f.ruleId !== gallery.ruleId || verdicts[f.id]) continue;
    const from = answer.get(instanceKey(f));
    const given = from ? verdicts[from.id] : undefined;
    if (!given) continue;
    const v: Verdict = {
      findingId: f.id,
      verdict: given.verdict,
      ...(note ? { note } : {}),
      decidedAt: now.toISOString(),
      timeSpentMs: 0,
      source: 'live',
      group: { key: gallery.key, applied: true },
    };
    verdicts[f.id] = v;
    copied++;
    pages.add(f.page.url);
  }
  const n = gallery.findings.length;
  const m = marked.size;
  const saved =
    n === 1
      ? m
        ? 'Saved: the image is marked as text that could be real text.'
        : 'Saved: the image is not marked as text that could be real text.'
      : `Saved: ${m} of ${n} images marked as text that could be real text.`;
  const spread = copied
    ? ` The same ${copied === 1 ? 'image' : 'images'} on ${plural(pages.size, 'other page')} got your answer.`
    : '';
  return { session: { ...next, verdicts }, notice: `${saved}${spread}` };
}

/**
 * Skips a gallery: its images without a verdict, and those it answered before, are marked
 * skipped; what it copied to other pages is withdrawn. Images answered in another page's gallery
 * keep that answer. Pure.
 */
export function skipGallery(
  session: ReviewSession,
  gallery: PageGallery,
  input: { note?: string; timeSpentMs?: number; now?: Date } = {},
): GalleryResult {
  const now = input.now ?? new Date();
  const note = input.note?.trim();
  let next: ReviewSession = {
    ...session,
    verdicts: withoutCopies(session.verdicts, gallery.key).verdicts,
  };
  let first = true;
  for (const f of gallery.findings) {
    const v = next.verdicts[f.id];
    const own = !v || (v.group?.key === gallery.key && !v.group.applied && !v.carried);
    if (!own) continue;
    next = applyVerdict(next, {
      findingId: f.id,
      verdict: 'skipped',
      ...(note ? { note } : {}),
      ...(first && input.timeSpentMs ? { timeSpentMs: input.timeSpentMs } : {}),
      group: { key: gallery.key, applied: false },
      now,
    });
    first = false;
  }
  return { session: next, notice: 'Gallery skipped.' };
}

/** One image of a gallery, as the panel shows it (without its crop, taken on the live page). */
export interface GalleryImageView {
  findingId: string;
  /** 1-based number in the gallery. */
  n: number;
  selector: string;
  /** What the engine read: "This image draws the words "Sale"." */
  caption: string;
  /** Checked when the panel opens: its verdict so far is `confirmed`. */
  marked: boolean;
  /** Where its verdict so far came from, when the tester didn't give it in this gallery. */
  answered?: string;
}

/** The images of a gallery with their answers so far. `shortUrl` names other pages. Pure. */
export function galleryImages(
  gallery: PageGallery,
  session: ReviewSession,
  shortUrl: (url: string) => string = (u) => u,
): GalleryImageView[] {
  const pageOfGallery = new Map<string, string>();
  for (const f of session.findings) {
    if (isGalleryFinding(f)) pageOfGallery.set(galleryKey(f), f.page.url);
  }
  return gallery.findings.map((f, i) => {
    const v = session.verdicts[f.id];
    const key = v?.group?.key;
    let answered: string | undefined;
    if (v?.carried) answered = 'Answered in an earlier review. Change it here if it is wrong.';
    else if (v && key !== gallery.key && v.verdict !== 'skipped') {
      const where = isGalleryKey(key) ? pageOfGallery.get(key as string) : undefined;
      answered = where
        ? `Answered for the same image on ${shortUrl(where)}. Change it here if it differs.`
        : 'Answered before. Change it here if it is wrong.';
    }
    return {
      findingId: f.id,
      n: i + 1,
      selector: f.target.selector,
      caption: galleryCaption(f),
      marked: v?.verdict === 'confirmed',
      ...(answered ? { answered } : {}),
    };
  });
}
