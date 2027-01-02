import type { PageContext } from '@clear-a11y/browser';
import { CAPTCHA_PROVIDER_SELECTOR } from '@clear-a11y/core';
import type { CompletionImage } from '../providers/types.js';
import { fileNameOf, withoutCaptchaImages } from './alt-text.js';
import { ensureToolkit, type CaptchaImageSignals } from './page-toolkit.js';
import { isDefaultState, quote, type Candidate, type Judge, type SetMember } from './types.js';

/** Most images sent in one set request, in reading order. */
export const MAX_SET_IMAGES = 20;
/** Most screenshot crops attached to one set request. */
export const MAX_SET_CROPS = 8;
/** Largest crop sent to a model, in CSS px per side. */
const MAX_CROP = 1600;
/** Images smaller than this (either side, CSS px) are spacers or tracking pixels, not content. */
const MIN_SIDE = 8;

/** The issue kinds the prompt asks the model to name. */
export const IMAGE_SET_ISSUES = [
  'repeats-other',
  'misses-purpose',
  'should-be-decorative',
  'decorative-carries-meaning',
  'sequence-unclear',
  'other',
] as const;
export type ImageSetIssue = (typeof IMAGE_SET_ISSUES)[number];

/** One image as read from the page (deterministic, before anything is sent). */
export interface RawSetImage {
  selector: string;
  element: 'img' | 'input-image' | 'role-img';
  /** Text alternative. Empty string means marked decorative (`alt=""`). */
  alt: string;
  src: string;
  width: number;
  height: number;
  /** The enclosing link or button: its other text and where it goes. */
  control?: { kind: 'link' | 'button'; text: string; href?: string };
  caption: string;
  /** Visible text of the enclosing paragraph, list item or cell (alt text is not part of it). */
  nearbyText: string;
  heading: string;
  /** Text right before and after the image in reading order (siblings), capped. */
  textBefore: string;
  textAfter: string;
  html: string;
  /** Host-page signals for `isCaptchaImage`: CAPTCHA images are never sent (#232). Never sent itself. */
  captcha?: CaptchaImageSignals;
}

/** What the model gets for one image. `n` is its reading-order number on the page. */
export interface SetImageInput {
  n: number;
  element: RawSetImage['element'];
  alt: string;
  decorative: boolean;
  fileName: string;
  width: number;
  height: number;
  control?: RawSetImage['control'];
  caption: string;
  nearbyText: string;
  textBefore: string;
  textAfter: string;
  heading: string;
  /** Other images (by n) whose alt text is the same after normalizing case and spacing. */
  sameAltAs: number[];
  /** Number of this image's screenshot among the attached images, or 0 for none. */
  screenshot: number;
}

const normAlt = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Images worth a set review: big enough to be content. */
export function isContentImage(img: Pick<RawSetImage, 'width' | 'height'>): boolean {
  return img.width >= MIN_SIDE && img.height >= MIN_SIDE;
}

/**
 * The content images a set review judges: the first `MAX_SET_IMAGES` in page order. Calls
 * `capped` when more were found (the page reads at most `MAX_SET_IMAGES * 2`, so a full read
 * counts too): the images left out were not judged, so their findings can't look fixed.
 */
export function pickSetImages<T extends Pick<RawSetImage, 'width' | 'height'>>(
  raw: readonly T[],
  capped?: () => void,
): T[] {
  const content = raw.filter(isContentImage);
  if (raw.length >= MAX_SET_IMAGES * 2 || content.length > MAX_SET_IMAGES) capped?.();
  return content.slice(0, MAX_SET_IMAGES);
}

/**
 * Whether a page's images get a set review: at least two content images, at least one with
 * text. A single image is the per-image `alt-text` judge's job; a page of only decorative
 * images has nothing to compare.
 */
export function shouldReviewSet(images: readonly Pick<RawSetImage, 'alt'>[]): boolean {
  return images.length >= 2 && images.some((i) => i.alt.trim() !== '');
}

/** Pure: numbers the images, finds identical alts and assigns screenshot slots. */
export function buildSetInput(
  images: readonly RawSetImage[],
  croppable: readonly boolean[] = [],
): SetImageInput[] {
  let shots = 0;
  return images.map((img, i) => {
    const key = normAlt(img.alt);
    const sameAltAs = key
      ? images.flatMap((o, j) => (j !== i && normAlt(o.alt) === key ? [j + 1] : []))
      : [];
    const screenshot = croppable[i] && shots < MAX_SET_CROPS ? ++shots : 0;
    return {
      n: i + 1,
      element: img.element,
      alt: img.alt,
      decorative: img.alt.trim() === '',
      fileName: fileNameOf(img.src),
      width: img.width,
      height: img.height,
      ...(img.control ? { control: img.control } : {}),
      caption: img.caption,
      nearbyText: img.nearbyText,
      textBefore: img.textBefore,
      textAfter: img.textAfter,
      heading: img.heading,
      sameAltAs,
      screenshot,
    };
  });
}

/** Path of a link target only (no host, query or hash): enough to tell destinations apart. */
const hrefPath = (href: string | null): string | undefined => {
  if (!href) return undefined;
  try {
    const u = new URL(href, 'http://x.invalid/');
    return u.pathname.slice(0, 120);
  } catch {
    return undefined;
  }
};

async function crop(ctx: PageContext, selector: string): Promise<CompletionImage | undefined> {
  try {
    const data = await ctx.page
      .locator(selector)
      .first()
      .screenshot({ type: 'png', timeout: 1_000, animations: 'disabled' });
    if (data.byteLength > 1_500_000) return undefined;
    return { mediaType: 'image/png', data: Buffer.from(data).toString('base64') };
  } catch (err) {
    ctx.log.debug('ai alt-text-set: crop failed', { selector, error: String(err) });
    return undefined;
  }
}

const ISSUE_TEXT: Record<ImageSetIssue, string> = {
  'repeats-other': 'repeats what another image on the page already says',
  'misses-purpose': 'describes the image but not why it is on this page',
  'should-be-decorative':
    'repeats text that is already next to it, so it should be decorative (alt="")',
  'decorative-carries-meaning':
    'is marked decorative (alt="") but carries information the page does not give in text',
  'sequence-unclear': 'does not let someone who cannot see the images follow the sequence',
  other: 'does not work with the other images on the page',
};

export const issueOf = (raw: string | undefined): ImageSetIssue =>
  (IMAGE_SET_ISSUES as readonly string[]).includes(raw ?? '') ? (raw as ImageSetIssue) : 'other';

const altOf = (c: Candidate, n: number): string => {
  const images = c.input['images'] as SetImageInput[] | undefined;
  return images?.[n - 1]?.alt ?? '';
};

/**
 * Reviews the page's images together, the way an auditor reads them in order: do the alts repeat
 * each other, say why each image is there, leave decorative images silent, and let a non-sighted
 * user follow a sequence (steps, before and after, a gallery)? One request per page; each image
 * gets its own finding, or a recorded pass when judged sufficient.
 */
export const altTextSetJudge: Judge = {
  id: 'alt-text-set',
  wcag: ['1.1.1'],
  title: 'Alt texts do not work together as a set',
  promptVersion: 1,
  fix: 'Read the alt texts in order with the page text: give each image the information only it adds, say what sets similar images apart (step, angle, before or after), and use alt="" when nearby text already says it.',
  runsIn: isDefaultState,
  async select(ctx, { images, capped }) {
    await ensureToolkit(ctx.page);
    const raw = await ctx.page.evaluate(
      ({ max, provider }: { max: number; provider: string }): RawSetImage[] => {
        const h = window.__clearA11y!;
        const t = window.__clearA11yAi!;
        const els = Array.from(
          document.querySelectorAll('img[alt], input[type=image][alt], [role=img][aria-label]'),
        ).filter((el) => h.isVisible(el) && !t.hidden(el));
        const siblingText = (el: Element, dir: 'previous' | 'next'): string => {
          // Walk out of inline wrappers (a link, a figure) to the nearest sibling with text.
          let node: Element | null = el.closest('a, button, figure') ?? el;
          for (let depth = 0; node && depth < 3; depth++) {
            let sib = dir === 'previous' ? node.previousElementSibling : node.nextElementSibling;
            while (sib && !t.clean((sib as HTMLElement).innerText)) {
              sib = dir === 'previous' ? sib.previousElementSibling : sib.nextElementSibling;
            }
            if (sib) return t.clean((sib as HTMLElement).innerText, 200);
            node = node.parentElement;
          }
          return '';
        };
        return els.slice(0, max).map((el) => {
          const control = el.closest('a[href], button, [role=link], [role=button]');
          const figure = el.closest('figure');
          const alt = el.getAttribute('alt') ?? el.getAttribute('aria-label') ?? '';
          const r = el.getBoundingClientRect();
          const controlText = control ? t.clean(t.text(control).replace(alt, ''), 120) : '';
          const block = t.block(el);
          return {
            selector: h.selector(el),
            element: el.matches('img') ? 'img' : el.matches('input') ? 'input-image' : 'role-img',
            alt: t.clean(alt, 300),
            src: el.getAttribute('src') ?? '',
            width: Math.round(r.width),
            height: Math.round(r.height),
            ...(control
              ? {
                  control: {
                    kind: control.matches('a, [role=link]')
                      ? ('link' as const)
                      : ('button' as const),
                    text: controlText,
                    ...(control.getAttribute('href')
                      ? { href: control.getAttribute('href')! }
                      : {}),
                  },
                }
              : {}),
            caption: figure ? t.clean(figure.querySelector('figcaption')?.textContent, 200) : '',
            nearbyText: t.clean(block, 300),
            heading: t.headingBefore(el),
            textBefore: siblingText(el, 'previous'),
            textAfter: siblingText(el, 'next'),
            html: h.snippet(el),
            captcha: t.captchaSignals(el, provider),
          };
        });
      },
      { max: MAX_SET_IMAGES * 2, provider: CAPTCHA_PROVIDER_SELECTOR },
    );
    // CAPTCHA images never reach the model, as a crop or as text (#232). The cap counts the raw read.
    if (raw.length >= MAX_SET_IMAGES * 2) capped?.();
    const content = pickSetImages(withoutCaptchaImages(raw), capped).map(
      ({ captcha: _captcha, ...img }) => img,
    );
    if (!shouldReviewSet(content)) return [];

    for (const img of content) {
      if (img.control?.href) {
        const path = hrefPath(img.control.href);
        img.control = {
          kind: img.control.kind,
          text: img.control.text,
          ...(path ? { href: path } : {}),
        };
      }
    }
    const croppable = content.map(
      (img) => images && img.width <= MAX_CROP && img.height <= MAX_CROP,
    );
    const input = buildSetInput(content, croppable);
    const shots: CompletionImage[] = [];
    for (const [i, img] of input.entries()) {
      if (!img.screenshot) continue;
      const shot = await crop(ctx, content[i]!.selector);
      if (shot) {
        shots.push(shot);
        img.screenshot = shots.length;
      } else img.screenshot = 0;
    }
    const pageTitle = await ctx.page.title().catch(() => '');
    const mainHeading = await ctx.page
      .evaluate(() => {
        const h1 = document.querySelector('h1, [role=heading][aria-level="1"]');
        return h1 ? window.__clearA11yAi!.clean((h1 as HTMLElement).innerText, 200) : '';
      })
      .catch(() => '');
    const members: SetMember[] = content.map((img) => ({
      selector: img.selector,
      role: img.element === 'input-image' ? 'button' : 'img',
      ...(img.alt ? { name: img.alt } : {}),
      html: img.html,
    }));
    return [
      {
        selector: content[0]!.selector,
        role: 'img',
        input: { pageTitle, mainHeading, imageCount: input.length, images: input },
        members,
        ...(shots.length ? { images: shots } : {}),
      },
    ];
  },
  subject: () => 'This set of images',
  failMessage: (_c, v) =>
    `The images' alt texts do not work together: ${v.reason} Screen reader users get these texts instead of the images.`,
  question: () =>
    'Read the alt texts in page order: do they tell a screen reader user what each image adds?',
  set: {
    issues: IMAGE_SET_ISSUES,
    memberInput: (c, n) => (c.input['images'] as SetImageInput[] | undefined)?.[n - 1],
    memberSubject: (_c, _m, n) => `Image ${n} of the page's image set`,
    memberFailMessage: (c, _m, n, item) => {
      const alt = altOf(c, n);
      const what = alt ? `The alt text ${quote(alt)}` : 'This decorative image (alt="")';
      return `${what} ${ISSUE_TEXT[issueOf(item.issue)]}: ${item.reason} Screen reader users hear the alt texts in page order instead of seeing the images.`;
    },
    memberQuestion: (c, _m, n) => {
      const alt = altOf(c, n);
      return alt
        ? `Read with the other images and the text around it, does the alt text ${quote(alt)} (image ${n}) tell a screen reader user what this image adds?`
        : `Image ${n} is marked decorative (alt=""). Is that right: does the page say everything it shows?`;
    },
  },
};
