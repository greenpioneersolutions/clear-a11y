import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  confidenceWithPixels,
  detectImageOfText,
  IMAGE_OF_TEXT_QUESTION,
  imageOfTextRule,
  PIXEL_TEXT_MIN,
  pixelTextCandidate,
  type ImageOfTextHit,
  type ImageOfTextInput,
} from '../rules/image-of-text.js';
import { atFinding, quote } from './findings.js';
import { MAX_SCORE_PIXELS, textLikelihood, type TextLikelihood } from './pixel-text.js';
import { decodeSvgDataUri, svgTextOf } from './svg-text.js';

/** Most at/image-of-text findings per page, so a page built from images of text stays readable. */
const MAX_FINDINGS = 10;
/** Most images whose pixels are scored per page: markup hits to rank, and banners no markup caught. */
const MAX_SCORED_HITS = 10;
const MAX_PIXEL_CANDIDATES = 6;
/** Time allowed for reading the pixels of all scored images on a page, in milliseconds. */
const PIXEL_BUDGET_MS = 3000;

/** One image as read in the page. `source` is an SVG data: URI or fetched SVG markup, or "". */
export interface RawImageOfText extends Omit<ImageOfTextInput, 'svgText' | 'siteNames'> {
  selector: string;
  html: string;
  /** The image's URL, shortened for data: URIs. */
  url: string;
  /** SVG markup, or an SVG data: URI, to read drawn words from; "" otherwise. */
  source: string;
}

interface RawImages {
  images: RawImageOfText[];
  siteNames: string[];
}

/**
 * Reads, in the page, every visible `<img>`, `<input type="image">`, SVG `<object>`, SVG
 * `<image>` and textless element with a CSS background image, with what tells whether it shows
 * text: its alt, file name and size, whether it is a link's, button's or heading's only content,
 * whether it is a logo (linked home, first in the header), and the markup of SVG sources
 * (same-origin files are fetched, at most 10, each within 1.5 s). Self-contained: runs in the page.
 */
async function readImagesOfText(max: number): Promise<RawImages> {
  const h = window.__clearA11y!;
  const CONTAINER =
    'a[href], button, [role=button], [role=link], h1, h2, h3, h4, h5, h6, [role=heading]';
  const MEDIA = 'img, object, canvas, video, iframe, embed, input[type=image]';
  const MAX_MARKUP = 100_000;
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const textOf = (el: Element | null | undefined) =>
    !el ? '' : clean(el instanceof HTMLElement ? el.innerText : el.textContent);
  const byIds = (ids: string | null) =>
    clean(
      (ids ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' '),
    );
  const shown = (el: Element) => {
    if (!h.isVisible(el)) return false;
    const r = el.getBoundingClientRect();
    return r.right + window.scrollX > 0 && r.bottom + window.scrollY > 0;
  };
  // The text of the nearest ancestor (up to three levels) that has text. The body's text is the
  // whole page, so at the body only the elements next to the image's branch are read: an image
  // placed straight in <body> beside "Welcome to our website" (ACT 0va7u6, Failed Example 4).
  const SKIP_SIBLING = /^(script|style|template|noscript)$/;
  const besideOf = (child: Element) =>
    [child.previousElementSibling, child.nextElementSibling]
      .filter((s): s is Element => !!s && !SKIP_SIBLING.test(s.localName))
      .map(textOf)
      .filter(Boolean)
      .join(' ');
  const nearbyOf = (el: Element) => {
    let child = el;
    let a = el.parentElement;
    for (let i = 0; a && i < 3; child = a, a = a.parentElement, i++) {
      const t = a === document.body ? besideOf(child) : textOf(a);
      if (t) return t.slice(0, 1000);
      if (a === document.body) break;
    }
    return '';
  };
  const fileOf = (url: string) => {
    if (!url || url.startsWith('data:')) return '';
    const last = (url.split(/[?#]/)[0] ?? '').split('/').filter(Boolean).pop() ?? '';
    try {
      return decodeURIComponent(last);
    } catch {
      return last;
    }
  };
  const isHome = (link: Element | null) => {
    if (!(link instanceof HTMLAnchorElement)) return false;
    try {
      const u = new URL(link.href, location.href);
      if (!/^https?:$/.test(u.protocol) || u.origin !== location.origin) return false;
      const last = u.pathname.split('/').pop() ?? '';
      return /^(|index\.html?|home|home\.html?|default\.html?)$/i.test(last) && !u.hash;
    } catch {
      return false;
    }
  };
  const headerImages = new Set<Element>();
  for (const header of Array.from(document.querySelectorAll('header, [role=banner]'))) {
    if (header.closest('article, section, aside, nav') && header.localName === 'header') {
      continue;
    }
    const first = header.querySelector('img, svg, object, input[type=image]');
    if (first) headerImages.add(first);
  }
  // The link, button or heading whose only content is this element, if any.
  const soleContentOf = (el: Element): ImageOfTextInput['soleContentOf'] => {
    const container = el.parentElement?.closest(CONTAINER);
    if (!container) return null;
    if (textOf(container)) return null;
    const media = Array.from(container.querySelectorAll(`${MEDIA}, svg`)).filter(
      (m) => !m.parentElement?.closest('svg'),
    );
    if (media.length !== 1) return null;
    const role = container.getAttribute('role');
    if (role === 'heading' || /^h[1-6]$/.test(container.localName)) return 'heading';
    if (role === 'button' || container.localName === 'button') return 'button';
    return 'link';
  };
  const hintsOf = (el: Element) => {
    const control = el.closest('a, button');
    return clean(
      [el, control]
        .filter((e): e is Element => !!e)
        .map((e) => `${e.id} ${e.getAttribute('class') ?? ''}`)
        .join(' '),
    ).slice(0, 200);
  };

  const svgUrl = (url: string, type: string) =>
    /\.svgz?($|[?#])/i.test(url) || /svg/i.test(type) || /^data:image\/svg\+xml/i.test(url);
  const fetched = new Map<string, Promise<string>>();
  const markupOf = (url: string): Promise<string> => {
    if (/^data:/i.test(url)) return Promise.resolve(url.slice(0, MAX_MARKUP * 2));
    let u: URL;
    try {
      u = new URL(url, location.href);
    } catch {
      return Promise.resolve('');
    }
    if (u.origin !== location.origin) return Promise.resolve('');
    const known = fetched.get(u.href);
    if (known) return known;
    if (fetched.size >= 10) return Promise.resolve('');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const read = fetch(u.href, { signal: controller.signal })
      .then((res) => (res.ok ? res.text() : ''))
      .then((t) => (t.includes('<svg') ? t.slice(0, MAX_MARKUP) : ''))
      .catch(() => '')
      .finally(() => clearTimeout(timer));
    fetched.set(u.href, read);
    return read;
  };

  const out: Array<Promise<RawImageOfText>> = [];
  const add = (
    el: Element,
    target: Element,
    element: ImageOfTextInput['element'],
    url: string,
    type: string,
    alt: string | null,
    title: string,
  ) => {
    const r = el.getBoundingClientRect();
    const link = el.closest('a[href]');
    const base = {
      selector: h.selector(target),
      html: h.snippet(target),
      element,
      url: url.startsWith('data:') ? `${url.slice(0, 40)}…` : url,
      alt,
      title,
      fileName: fileOf(url),
      width: Math.round(r.width),
      height: Math.round(r.height),
      soleContentOf: element === 'input-image' ? ('button' as const) : soleContentOf(target),
      linkedHome: isHome(link),
      firstInHeader: headerImages.has(target),
      inFigure: !!el.closest('figure'),
      hints: hintsOf(target),
      nearbyText: nearbyOf(target),
    };
    out.push(
      (svgUrl(url, type) ? markupOf(url) : Promise.resolve('')).then((source) => ({
        ...base,
        source,
      })),
    );
  };
  const nameOf = (el: Element) =>
    byIds(el.getAttribute('aria-labelledby')) || clean(el.getAttribute('aria-label'));

  // <img> and <input type="image">.
  for (const el of Array.from(document.querySelectorAll('img, input[type=image]'))) {
    if (out.length >= max) break;
    if (el.closest('[inert]') || !shown(el)) continue;
    const img = el as HTMLImageElement | HTMLInputElement;
    const url = (img instanceof HTMLImageElement && img.currentSrc) || img.src || '';
    if (!url) continue;
    const alt = nameOf(el) || (el.hasAttribute('alt') ? el.getAttribute('alt') : null);
    add(
      el,
      el,
      el.localName === 'input' ? 'input-image' : 'img',
      url,
      '',
      alt,
      clean(el.getAttribute('title')),
    );
  }
  // <object> with an SVG.
  for (const el of Array.from(document.querySelectorAll('object[data]'))) {
    if (out.length >= max) break;
    const obj = el as HTMLObjectElement;
    if (el.closest('[inert]') || !shown(el) || !svgUrl(obj.data, obj.type)) continue;
    add(el, el, 'object', obj.data, obj.type, nameOf(el) || null, clean(el.getAttribute('title')));
  }
  // SVG <image> in inline SVG: the finding points at the outer <svg>.
  for (const el of Array.from(document.querySelectorAll('svg image'))) {
    if (out.length >= max) break;
    const svg = el.closest('svg');
    let outer = svg;
    while (outer?.parentElement?.closest('svg')) outer = outer.parentElement.closest('svg');
    if (!outer || outer.closest('[inert]') || !shown(el)) continue;
    const href = el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '';
    if (!href) continue;
    let url = href;
    try {
      url = new URL(href, location.href).href;
    } catch {
      // Keep the attribute as written.
    }
    const title = Array.from(outer.children).find((c) => c.localName === 'title');
    const ownTitle = Array.from(el.children).find((c) => c.localName === 'title');
    add(
      el,
      outer,
      'svg-image',
      url,
      '',
      nameOf(outer) || clean(title?.textContent) || clean(ownTitle?.textContent) || null,
      '',
    );
  }
  // Elements whose only content is a CSS background image.
  let visited = 0;
  let backgrounds = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => {
      const el = n as Element;
      if (el.matches('[inert], script, style, template, noscript, svg, head, select, textarea')) {
        return NodeFilter.FILTER_REJECT;
      }
      return getComputedStyle(el).display === 'none'
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = walker.nextNode(); n && visited < 3000; n = walker.nextNode(), visited++) {
    if (out.length >= max || backgrounds >= 20) break;
    const el = n as Element;
    const bg = getComputedStyle(el).backgroundImage;
    if (!bg.includes('url(')) continue;
    if (textOf(el) || el.querySelector(`${MEDIA}, svg`) || !shown(el)) continue;
    const open = bg.indexOf('url(');
    const close = bg.indexOf(')', open);
    const url = bg
      .slice(open + 4, close < 0 ? undefined : close)
      .trim()
      .replace(/^["']|["']$/g, '');
    if (!url) continue;
    backgrounds++;
    add(el, el, 'background', url, '', nameOf(el) || null, clean(el.getAttribute('title')));
  }

  // The site's name, to leave out images of it (a logo with no "logo" in its alt).
  const siteNames = [
    clean(document.querySelector('meta[property="og:site_name"]')?.getAttribute('content')),
    clean(document.querySelector('meta[name="application-name"]')?.getAttribute('content')),
    ...document.title.split(/\s+[|·•–—-]\s+|:\s+/).map(clean),
  ].filter((s) => s.length > 0 && s.length <= 60);

  return { images: await Promise.all(out), siteNames };
}

interface RawPixels {
  width: number;
  height: number;
  /** RGBA bytes, base64. */
  data: string;
}

/**
 * Reads the pixels of each `<img>` or `<input type="image">` as drawn at its rendered size
 * (averaged down to at most `maxPixels`), through a canvas. Returns null for an image that
 * isn't loaded in time or that the page may not read (a cross-origin image taints the canvas).
 * Self-contained: runs in the page.
 */
async function readImagePixels(args: {
  selectors: string[];
  maxPixels: number;
  budgetMs: number;
}): Promise<Array<RawPixels | null>> {
  const deadline = Date.now() + args.budgetMs;
  const one = async (selector: string): Promise<RawPixels | null> => {
    let el: Element | null = null;
    try {
      el = document.querySelector(selector);
    } catch {
      return null;
    }
    let img: HTMLImageElement;
    if (el instanceof HTMLImageElement) img = el;
    else if (el instanceof HTMLInputElement && el.type === 'image' && el.src) {
      img = new Image();
      img.src = el.src;
    } else return null;
    const r = el.getBoundingClientRect();
    const scale = Math.max(1, Math.sqrt((r.width * r.height) / args.maxPixels));
    const width = Math.floor(r.width / scale);
    const height = Math.floor(r.height / scale);
    if (width < 8 || height < 8) return null;
    const left = deadline - Date.now();
    if (left <= 0) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        img.decode(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), left);
        }),
      ]);
    } catch {
      // Not loaded in time, or broken.
    } finally {
      clearTimeout(timer);
    }
    if (!img.complete || img.naturalWidth === 0) return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    if (!c) return null;
    let data: Uint8ClampedArray;
    try {
      c.drawImage(img, 0, 0, width, height);
      data = c.getImageData(0, 0, width, height).data;
    } catch {
      return null;
    }
    let bin = '';
    for (let i = 0; i < data.length; i += 0x8000) {
      bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
    }
    return { width, height, data: btoa(bin) };
  };
  const out: Array<RawPixels | null> = [];
  for (const selector of args.selectors) out.push(await one(selector));
  return out;
}

/** Scores the pixels of the given images; a selector maps to null when they couldn't be read. */
async function scorePixels(
  ctx: PageContext,
  selectors: string[],
): Promise<Map<string, TextLikelihood | null>> {
  const scores = new Map<string, TextLikelihood | null>();
  if (selectors.length === 0) return scores;
  let raw: Array<RawPixels | null> = [];
  try {
    raw = await ctx.page.evaluate(readImagePixels, {
      selectors,
      maxPixels: MAX_SCORE_PIXELS,
      budgetMs: PIXEL_BUDGET_MS,
    });
  } catch (err) {
    ctx.log.debug(`engine-at: could not read image pixels on ${ctx.url}: ${String(err)}`);
  }
  selectors.forEach((selector, i) => {
    const px = raw[i];
    scores.set(
      selector,
      px
        ? textLikelihood({
            width: px.width,
            height: px.height,
            data: Buffer.from(px.data, 'base64'),
          })
        : null,
    );
  });
  return scores;
}

const CONTAINER_NAME = { link: 'link', button: 'button', heading: 'heading' } as const;

function describe(img: RawImageOfText, hit: ImageOfTextHit): { message: string; shows: string } {
  const size = `${img.width} × ${img.height} px`;
  const alt = img.alt ? ` (alt text ${quote(img.alt, 60)})` : '';
  const restyle =
    "Text in a picture can't be enlarged without blurring, recoloured, respaced, reflowed or translated, so people with low vision who change how text looks get none of it.";
  switch (hit.signal) {
    case 'svg-text':
      return {
        message: `This ${size} image is an SVG picture that draws the words ${quote(hit.text, 80)}${alt}. ${restyle}`,
        shows: `This image draws the words ${quote(hit.text, 80)}.`,
      };
    case 'sole-content': {
      const box = CONTAINER_NAME[img.soleContentOf ?? 'link'];
      return {
        message: `This short, wide ${size} image is the only content of a ${box}${alt}. A picture standing in for a ${box}'s words is usually a picture of those words. ${restyle}`,
        shows: `This ${size} image is all there is of a ${box}${alt}, so it probably shows the ${box}'s words.`,
      };
    }
    case 'sentence-alt':
      return {
        message: `This banner-shaped ${size} image has a printed sentence as its alt text, ${quote(hit.text, 80)}, which suggests the image shows that sentence. ${restyle}`,
        shows: `This banner-shaped image's alt text is the sentence ${quote(hit.text, 80)}.`,
      };
    case 'file-name':
      return {
        message: `This ${size} image's file name, ${quote(img.fileName, 60)}, says it is text (a heading, a button, navigation or a text image)${alt}. ${restyle}`,
        shows: `This image's file name, ${quote(img.fileName, 60)}, says it shows text.`,
      };
    case 'repeats-nearby':
      return {
        message: `This ${size} image is marked as decoration (alt=""), and its file name, ${quote(img.fileName, 60)}, repeats the words next to it. It is probably a picture of those words. ${restyle}`,
        shows: `This decorative image is named ${quote(img.fileName, 60)}, like the words next to it.`,
      };
    case 'pixel-text':
      return {
        message: `This banner-shaped ${size} image's pixels look like printed words${alt}: a few colours in two strong tones, and lines of thin strokes with gaps between letters and words. ${restyle}`,
        shows: `This image's pixels look like a line of printed words${alt}.`,
      };
    case 'canvas-text':
      return { message: restyle, shows: '' };
  }
}

/** The confidence for each signal: drawn words are known; shapes and names only suggest them. */
const CONFIDENCE: Record<ImageOfTextHit['signal'], number> = {
  'svg-text': 0.7,
  'canvas-text': 0.65,
  'sole-content': 0.5,
  'sentence-alt': 0.45,
  'file-name': 0.4,
  'repeats-nearby': 0.4,
  'pixel-text': 0.5,
};

/**
 * at/image-of-text for images, SVG pictures and CSS background images (1.4.5). Canvases are read
 * with the canvas recorder in the button probe's fresh load (`probeCanvasText`).
 *
 * The pixels of the `<img>` and `<input type="image">` elements found are scored with
 * `textLikelihood` (#210, item 2): the score raises or lowers a markup signal's confidence, so the
 * likeliest images of text come first, and asks about a banner that no markup signal caught only
 * when its alt reads like the words shown and its pixels look like printed words (`pixel-text`).
 * The tier is always `needs-review`.
 */
export async function runImageOfTextChecks(ctx: PageContext, max = 300): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const raw = await ctx.page.evaluate(readImagesOfText, max);
  const found: Array<{ img: RawImageOfText; hit: ImageOfTextHit }> = [];
  const pixelOnly: RawImageOfText[] = [];
  const seen = new Set<string>();
  for (const img of raw.images) {
    if (seen.has(img.selector)) continue;
    const markup = img.source.startsWith('data:') ? decodeSvgDataUri(img.source) : img.source;
    const input: ImageOfTextInput = {
      ...img,
      svgText: markup ? svgTextOf(markup) : '',
      siteNames: raw.siteNames,
    };
    const hit = detectImageOfText(input);
    if (hit) {
      seen.add(img.selector);
      found.push({ img, hit });
    } else if (pixelOnly.length < MAX_PIXEL_CANDIDATES && pixelTextCandidate(input)) {
      seen.add(img.selector);
      pixelOnly.push(img);
    }
  }

  const readable = (img: RawImageOfText) => img.element === 'img' || img.element === 'input-image';
  const scores = await scorePixels(ctx, [
    ...found
      .filter((f) => readable(f.img))
      .slice(0, MAX_SCORED_HITS)
      .map((f) => f.img.selector),
    ...pixelOnly.map((img) => img.selector),
  ]);
  for (const img of pixelOnly) {
    const score = scores.get(img.selector);
    if (score && score.score >= PIXEL_TEXT_MIN)
      found.push({ img, hit: { signal: 'pixel-text', text: img.alt ?? '' } });
  }

  const findings: Finding[] = [];
  for (const { img, hit } of found) {
    const pixels = scores.get(img.selector) ?? null;
    const { message, shows } = describe(img, hit);
    findings.push(
      atFinding(ctx, imageOfTextRule, {
        selector: img.selector,
        // A pixel-text finding already rests on the score: it isn't counted twice.
        confidence:
          hit.signal === 'pixel-text'
            ? CONFIDENCE[hit.signal]
            : confidenceWithPixels(CONFIDENCE[hit.signal], pixels?.score ?? null),
        message,
        question: `${shows} ${IMAGE_OF_TEXT_QUESTION}`,
        evidence: {
          html: img.html,
          data: {
            signal: hit.signal,
            element: img.element,
            image: img.url,
            width: img.width,
            height: img.height,
            ...(hit.text ? { text: hit.text } : {}),
            ...(img.soleContentOf ? { soleContentOf: img.soleContentOf } : {}),
            ...(pixels ? { pixelScore: pixels.score, pixels: pixels.features } : {}),
          },
        },
      }),
    );
  }
  // The likeliest images of text first, so the cap keeps them.
  return findings.sort((a, b) => b.confidence - a.confidence).slice(0, MAX_FINDINGS);
}
