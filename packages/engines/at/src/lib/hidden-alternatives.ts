import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  backgroundImageContentRule,
  detectBackgroundImageContent,
  type BackgroundImageInput,
} from '../rules/background-image-content.js';
import { canvasUnlabelled, type CanvasInput } from '../rules/canvas-no-alternative.js';
import { detectIconFontName, iconFontNoNameRule } from '../rules/icon-font-no-name.js';
import {
  detectHiddenInformativeImage,
  imageHiddenInformativeRule,
  type HiddenImageInput,
} from '../rules/image-hidden-informative.js';
import { detectSvgNoName, svgNoNameRule, type SvgNoNameInput } from '../rules/svg-no-name.js';
import { atFinding, quote } from './findings.js';

/** Most findings per rule and page, so a page built from one pattern stays readable. */
const MAX_FINDINGS = 10;
/** Most findings for background images per page: one per distinct image. */
const MAX_BACKGROUND_FINDINGS = 5;

interface Located {
  selector: string;
  html: string;
}

type RawHiddenImage = HiddenImageInput & Located;
type RawSvg = SvgNoNameInput & Located;
type RawBackground = BackgroundImageInput & Located & { url: string };
interface RawIconControl extends Located {
  role: string;
  labelled: string;
  title: string;
  contents: string;
  pseudoContents: string[];
}

/**
 * A visible canvas: what it drew is read in a fresh load, for at/canvas-no-alternative (when it
 * has no name, no fallback and is not hidden) and at/image-of-text.
 */
export type CanvasCandidate = Omit<CanvasInput, 'drawnText'> &
  Located & {
    /** Inside a `<figure>`. */
    inFigure: boolean;
    /** The canvas's `id` and `class`. */
    hints: string;
  };

interface RawAlternatives {
  images: RawHiddenImage[];
  svgs: RawSvg[];
  canvases: CanvasCandidate[];
  backgrounds: RawBackground[];
  controls: RawIconControl[];
}

/**
 * Reads, in the page, the images, SVGs, canvases, CSS background images and icon-font controls
 * whose text alternative is hidden or missing although the markup is valid. Self-contained: runs
 * in the page.
 */
async function readAlternatives(max: number): Promise<RawAlternatives> {
  const h = window.__clearA11y!;
  const CONTROL =
    'a[href], button, input, select, textarea, summary, label, [role=button], [role=link], [role=menuitem], [role=tab], [role=option], [role=checkbox], [role=radio], [role=switch]';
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
  const GRAPHIC_ROLE = /^(img|image|graphics-symbol|graphics-object|graphics-document|figure)$/;
  const presentational = (el: Element) =>
    /^(none|presentation)$/.test((el.getAttribute('role') ?? '').trim().split(/\s+/)[0] ?? '');
  // Visible and on screen: not moved off the page or clipped away by a scrolling ancestor (the
  // hidden slides of a carousel).
  const shown = (el: Element) => {
    if (!h.isVisible(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.right + window.scrollX <= 0 || r.bottom + window.scrollY <= 0) return false;
    let a = el.parentElement;
    for (let i = 0; a && i < 8; a = a.parentElement, i++) {
      const cs = getComputedStyle(a);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const b = a.getBoundingClientRect();
      if (r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom) {
        return false;
      }
    }
    return true;
  };
  // The text next to an element: the first of its parent, grandparent or great-grandparent that
  // has any, short of the body.
  const nearbyOf = (el: Element) => {
    let a = el.parentElement;
    for (let i = 0; a && a !== document.body && i < 3; a = a.parentElement, i++) {
      const t = textOf(a);
      if (t) return t.slice(0, 1000);
    }
    return '';
  };
  const size = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { width: Math.round(r.width), height: Math.round(r.height) };
  };
  const located = (el: Element) => ({ selector: h.selector(el), html: h.snippet(el) });
  const inControl = (el: Element) => !!el.parentElement?.closest(CONTROL);
  // What else is in the image's main region (or, outside one, the page): its text and up to a few
  // other visible images, media, frames and controls. Read once per region.
  const OTHER_CONTENT =
    'img, svg, canvas, video, audio, iframe, object, embed, input, select, textarea, button, a[href], [role=img]';
  const regions = new Map<Element, { text: string; others: Element[] }>();
  const regionOf = (box: Element) => {
    let region = regions.get(box);
    if (!region) {
      const others: Element[] = [];
      for (const o of Array.from(box.querySelectorAll(OTHER_CONTENT))) {
        if (others.length >= 5) break;
        if (o.parentElement?.closest('svg') || o.closest('[hidden]') || !h.isVisible(o)) continue;
        if (o instanceof HTMLInputElement && o.type === 'hidden') continue;
        others.push(o);
      }
      region = { text: textOf(box).slice(0, 200), others };
      regions.set(box, region);
    }
    return region;
  };
  const aloneIn = (el: Element) => {
    const main = el.closest('main, [role=main]');
    const region = regionOf(main ?? document.body);
    return {
      scope: main ? ('main' as const) : ('page' as const),
      scopeText: region.text,
      scopeOthers: region.others.filter((o) => o !== el && !o.contains(el) && !el.contains(o))
        .length,
    };
  };

  // at/image-hidden-informative
  const images: RawHiddenImage[] = Array.from(
    document.querySelectorAll('img, [role=img][aria-label]'),
  )
    .filter((el) => !el.closest('[inert]') && !el.matches(CONTROL) && !inControl(el))
    .filter((el) => {
      const s = size(el);
      return s.width >= 12 && s.height >= 12 && shown(el);
    })
    .slice(0, max)
    .map((el) => ({
      ...located(el),
      // aria-labelledby and aria-label name an image before its alt does.
      alt:
        byIds(el.getAttribute('aria-labelledby')) ||
        clean(el.getAttribute('aria-label')) ||
        el.getAttribute('alt'),
      role: el.getAttribute('role') ?? '',
      ariaHidden: !!el.closest('[aria-hidden=true]'),
      presentationalConflict:
        el.hasAttribute('tabindex') ||
        [
          'aria-label',
          'aria-labelledby',
          'aria-describedby',
          'aria-description',
          'aria-details',
        ].some((a) => el.hasAttribute(a)),
      title: clean(el.getAttribute('title')),
      description: clean(
        `${byIds(el.getAttribute('aria-describedby'))} ${el.getAttribute('aria-description') ?? ''}`,
      ),
      nearbyText: nearbyOf(el),
      src: (el instanceof HTMLImageElement ? el.currentSrc || el.getAttribute('src') || '' : '')
        .trim()
        .slice(0, 2000),
      hints: clean(`${el.id} ${el.getAttribute('class') ?? ''}`).slice(0, 300),
      ...size(el),
      ...aloneIn(el),
    }));

  // at/svg-no-name
  const svgs: RawSvg[] = Array.from(document.querySelectorAll('svg'))
    .filter(
      (el) =>
        !el.parentElement?.closest('svg') &&
        !el.closest('[aria-hidden=true], [inert]') &&
        !el.parentElement?.closest(`${CONTROL}, [role=img]`) &&
        shown(el),
    )
    .slice(0, max)
    .map((el) => {
      const title = Array.from(el.children).find((c) => c.localName === 'title');
      return {
        ...located(el),
        ...size(el),
        hasRole: el.hasAttribute('role'),
        name:
          byIds(el.getAttribute('aria-labelledby')) ||
          clean(el.getAttribute('aria-label')) ||
          clean(title?.textContent),
        text: clean(
          Array.from(el.querySelectorAll('text, foreignObject'))
            .map((t) => t.textContent ?? '')
            .join(' '),
        ),
        // Graphics inside it with a role and a name of their own, which screen readers read.
        namedChildren: clean(
          Array.from(el.querySelectorAll('[role]'))
            .filter(
              (c) =>
                GRAPHIC_ROLE.test((c.getAttribute('role') ?? '').trim().split(/\s+/)[0] ?? '') &&
                !c.closest('[aria-hidden=true]'),
            )
            .slice(0, 50)
            .map((c) => {
              const title = Array.from(c.children).find((t) => t.localName === 'title');
              return (
                byIds(c.getAttribute('aria-labelledby')) ||
                clean(c.getAttribute('aria-label')) ||
                clean(title?.textContent)
              );
            })
            .join(' '),
        ).slice(0, 1000),
        nearbyText: nearbyOf(el),
      };
    });

  // at/canvas-no-alternative and at/image-of-text: what the canvases drew is read in a fresh load
  // with the canvas recorder (canvas-text.ts).
  const canvases: CanvasCandidate[] = Array.from(document.querySelectorAll('canvas'))
    .filter((el) => !el.closest('[inert]') && !inControl(el) && shown(el))
    .slice(0, max)
    .map((el) => {
      const figure = el.closest('figure');
      return {
        ...located(el),
        ...size(el),
        name:
          byIds(el.getAttribute('aria-labelledby')) ||
          clean(el.getAttribute('aria-label')) ||
          clean(el.getAttribute('title')),
        fallbackText: clean(el.textContent),
        hasFallbackElements: el.children.length > 0,
        hidden: !!el.closest('[aria-hidden=true]') || presentational(el),
        nearbyText: figure ? textOf(figure).slice(0, 1000) : nearbyOf(el),
        inFigure: !!figure,
        hints: clean(`${el.id} ${el.getAttribute('class') ?? ''}`).slice(0, 200),
      };
    });

  // at/background-image-content: walk the visible tree, skipping hidden subtrees.
  const layers = (value: string) => {
    const out: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < value.length; i++) {
      const c = value[i];
      if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      else if (c === ',' && depth === 0) {
        out.push(value.slice(start, i).trim());
        start = i + 1;
      }
    }
    out.push(value.slice(start).trim());
    return out;
  };
  const urlOf = (layer: string) => {
    const open = layer.indexOf('url(');
    if (open < 0) return '';
    const close = layer.indexOf(')', open);
    return layer
      .slice(open + 4, close < 0 ? undefined : close)
      .trim()
      .replace(/^["']|["']$/g, '');
  };
  const natural = (url: string) =>
    new Promise<{ w: number; h: number } | null>((resolve) => {
      const img = new Image();
      const timer = setTimeout(() => resolve(null), 1000);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img.naturalWidth > 0 ? { w: img.naturalWidth, h: img.naturalHeight } : null);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = url;
    });
  // The rendered size of one tile: `34px 34px`, `24px auto`, `auto` (the image's own size).
  const tileSize = async (sizeValue: string, url: string) => {
    if (/cover|contain|%/.test(sizeValue)) return null;
    const [w = 'auto', hgt = 'auto'] = sizeValue.split(/\s+/);
    const px = (v: string) => (v.endsWith('px') ? parseFloat(v) : null);
    const pw = px(w);
    const ph = px(hgt);
    if (pw !== null && ph !== null) return { w: pw, h: ph };
    const own = await natural(url);
    if (!own || own.h === 0) return null;
    if (pw !== null) return { w: pw, h: (pw * own.h) / own.w };
    if (ph !== null) return { w: (ph * own.w) / own.h, h: ph };
    return own;
  };
  const backgrounds: RawBackground[] = [];
  const MEDIA = 'img, svg, canvas, video, picture, iframe, object, embed';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => {
      const el = n as Element;
      if (
        el.matches(
          '[aria-hidden=true], [inert], script, style, template, noscript, svg, head, select, textarea',
        )
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return getComputedStyle(el).display === 'none'
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT;
    },
  });
  let visited = 0;
  for (let n = walker.nextNode(); n && visited < 3000; n = walker.nextNode(), visited++) {
    if (backgrounds.length >= 50) break;
    const el = n as Element;
    const cs = getComputedStyle(el);
    if (!cs.backgroundImage.includes('url(')) continue;
    if (el.matches(`${CONTROL}, li, [role=img], [role=listitem]`) || inControl(el)) continue;
    if (presentational(el) || !shown(el)) continue;
    const images = layers(cs.backgroundImage);
    const index = images.findIndex((l) => l.startsWith('url('));
    if (index < 0) continue;
    const url = urlOf(images[index] ?? '');
    if (!url) continue;
    const text = textOf(el);
    if (!text && el.querySelector(MEDIA)) continue;
    const sizes = layers(cs.backgroundSize);
    const repeats = layers(cs.backgroundRepeat);
    const sizeValue = sizes[index] ?? sizes[0] ?? 'auto';
    const repeatValue = repeats[index] ?? repeats[0] ?? 'repeat';
    const tile = text ? await tileSize(sizeValue, url) : null;
    backgrounds.push({
      ...located(el),
      ...size(el),
      url: url.startsWith('data:') ? `${url.slice(0, 40)}…` : url,
      fileName: url.startsWith('data:')
        ? ''
        : ((url.split(/[?#]/)[0] ?? '').split('/').filter(Boolean).pop() ?? ''),
      text: text.slice(0, 200),
      name:
        byIds(el.getAttribute('aria-labelledby')) ||
        clean(el.getAttribute('aria-label')) ||
        clean(el.getAttribute('title')),
      imageWidth: tile ? Math.round(tile.w) : null,
      imageHeight: tile ? Math.round(tile.h) : null,
      repeats: !repeatValue.startsWith('no-repeat'),
    });
  }

  // at/icon-font-no-name: the name as browsers build it from contents, CSS content included.
  const contentsOf = (root: Element) => {
    const parts: string[] = [];
    const pseudo: string[] = [];
    let elements = 0;
    const walk = (el: Element) => {
      if (elements++ > 20) return;
      for (const which of ['::before', '::after'] as const) {
        const c = getComputedStyle(el, which).content;
        if (c && c !== 'none' && c !== 'normal') pseudo.push(c);
      }
      for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) {
          parts.push(child.textContent ?? '');
        } else if (child instanceof Element) {
          if (child.closest('[aria-hidden=true]')) continue;
          const cs = getComputedStyle(child);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          if (child.localName === 'img') parts.push(child.getAttribute('alt') ?? '');
          else walk(child);
        }
      }
    };
    walk(root);
    return { contents: clean(parts.join(' ')), pseudoContents: pseudo };
  };
  const controls: RawIconControl[] = Array.from(
    document.querySelectorAll(
      'a[href], button, [role=button], [role=link], [role=menuitem], [role=tab]',
    ),
  )
    .filter((el) => !el.closest('[aria-hidden=true], [inert]') && shown(el))
    .slice(0, max)
    .map((el) => ({
      ...located(el),
      role:
        el.getAttribute('role') ||
        (el.localName === 'a' ? 'link' : el.localName === 'button' ? 'button' : el.localName),
      labelled: byIds(el.getAttribute('aria-labelledby')) || clean(el.getAttribute('aria-label')),
      title: clean(el.getAttribute('title')),
      ...contentsOf(el),
    }));

  return { images, svgs, canvases, backgrounds, controls };
}

const HIDDEN_BY = {
  'aria-hidden': 'aria-hidden="true" hides it from assistive technology',
  role: 'role="none" (or "presentation") removes it from the accessibility tree',
  'empty-alt': 'alt="" marks it as decoration, so screen readers skip it',
} as const;

/** The markup that hides an image, as a reviewer would see it. */
const HIDDEN_ATTR = {
  'aria-hidden': 'aria-hidden="true"',
  role: 'role="none" (or "presentation")',
  'empty-alt': 'alt=""',
} as const;

/**
 * at/image-hidden-informative, at/svg-no-name, at/background-image-content and
 * at/icon-font-no-name, read in the page as it is; and the visible canvases, whose drawn text
 * `probeCanvasText` reads in a fresh load (at/canvas-no-alternative, at/image-of-text).
 */
export async function runHiddenAlternativeChecks(
  ctx: PageContext,
  max = 300,
): Promise<{ findings: Finding[]; canvases: CanvasCandidate[] }> {
  await ensureHelpers(ctx.page);
  const raw = await ctx.page.evaluate(readAlternatives, max);
  const findings: Finding[] = [];

  let count = 0;
  for (const img of raw.images) {
    if (count >= MAX_FINDINGS) break;
    const hit = detectHiddenInformativeImage(img);
    if (!hit) continue;
    count++;
    if (hit.reason === 'hidden-lone-image') {
      const where = hit.alone === 'main' ? 'the main region' : 'the page';
      const size = `${img.width} × ${img.height} px`;
      findings.push(
        atFinding(ctx, imageHiddenInformativeRule, {
          selector: img.selector,
          role: 'img',
          confidence: 0.5,
          message: `This ${size} image is the only content of ${where}, but ${HIDDEN_BY[hit.hiddenBy]}. Screen reader users find ${where} empty, so whatever the image shows, they miss it. An image that carries the whole page is rarely decoration.`,
          question: `This ${size} image is the only content of ${where}, and ${HIDDEN_ATTR[hit.hiddenBy]} hides it from screen readers. Does the image show information people need, such as text, a chart or what the page is about?`,
          evidence: {
            html: img.html,
            data: {
              reason: hit.reason,
              hiddenBy: hit.hiddenBy,
              alone: hit.alone,
              width: img.width,
              height: img.height,
              ...(hit.text ? { file: hit.text } : {}),
            },
          },
        }),
      );
      continue;
    }
    if (hit.reason === 'empty-alt-logo') {
      const what = hit.logoBy === 'class' ? 'class or id' : 'file name';
      findings.push(
        atFinding(ctx, imageHiddenInformativeRule, {
          selector: img.selector,
          role: 'img',
          confidence: 0.4,
          message: `This image's ${what} ${quote(hit.text)} says it is a logo, but ${HIDDEN_BY['empty-alt']}, and no text beside it names the brand. If the logo tells people who made, sponsors or certifies something, screen reader users miss it.`,
          question: `The ${what} ${quote(hit.text)} suggests this image is a logo. It has alt="" and no text beside it names the brand. Does the logo tell people something they need, such as who runs, sponsors or certifies this page?`,
          evidence: {
            html: img.html,
            data: {
              reason: hit.reason,
              hiddenBy: hit.hiddenBy,
              logoBy: hit.logoBy,
              logo: hit.text,
            },
          },
        }),
      );
      continue;
    }
    const hidden = hit.reason === 'hidden-with-alt';
    const source = hit.reason === 'empty-alt-with-title' ? 'title' : 'description';
    findings.push(
      atFinding(ctx, imageHiddenInformativeRule, {
        selector: img.selector,
        role: 'img',
        name: hit.text,
        confidence: hidden ? 0.6 : 0.55,
        message: hidden
          ? `This image has the text alternative ${quote(hit.text)}, but ${HIDDEN_BY[hit.hiddenBy]}. Screen reader users don't hear it, so if the image carries information, they miss it.`
          : `This image has the ${source} ${quote(hit.text)}, but ${HIDDEN_BY[hit.hiddenBy]} and the ${source} with it. Screen reader users get nothing, and a title only shows to mouse users who hover.`,
        question: hidden
          ? `The author wrote ${quote(hit.text)} for this image and then hid it from screen readers. Does the image carry information people need?`
          : `This image is hidden from screen readers but has the ${source} ${quote(hit.text)}. Does the image carry information that belongs in its alt text?`,
        evidence: {
          html: img.html,
          data: { reason: hit.reason, hiddenBy: hit.hiddenBy, text: hit.text },
        },
      }),
    );
  }

  count = 0;
  for (const svg of raw.svgs) {
    if (count >= MAX_FINDINGS) break;
    if (!detectSvgNoName(svg)) continue;
    count++;
    findings.push(
      atFinding(ctx, svgNoNameRule, {
        selector: svg.selector,
        confidence: 0.5,
        message: `This inline SVG (${svg.width} × ${svg.height} px) has no role, no accessible name and no text, and nothing hides it. Screen readers skip it or announce an unnamed graphic, so if it shows information (a logo, a chart, a picture that matters), their users miss it.`,
        question: `This ${svg.width} × ${svg.height} px SVG has no text alternative. Does it show information or identify something (a logo, a chart, a status), rather than being decoration?`,
        evidence: { html: svg.html, data: { width: svg.width, height: svg.height } },
      }),
    );
  }

  // One finding per image: a background used on many elements is one thing to fix.
  const byUrl = new Map<string, RawBackground[]>();
  for (const bg of raw.backgrounds) {
    if (!detectBackgroundImageContent(bg)) continue;
    byUrl.set(bg.url, [...(byUrl.get(bg.url) ?? []), bg]);
  }
  for (const els of [...byUrl.values()].slice(0, MAX_BACKGROUND_FINDINGS)) {
    const bg = els[0]!;
    const kind = detectBackgroundImageContent(bg)!;
    const many =
      els.length > 1 ? ` (and ${els.length - 1} more element(s) with the same image)` : '';
    findings.push(
      atFinding(ctx, backgroundImageContentRule, {
        selector: bg.selector,
        confidence: kind === 'only-content' ? 0.45 : 0.5,
        message:
          kind === 'only-content'
            ? `This ${bg.width} × ${bg.height} px element${many} shows a CSS background image and has no text and no accessible name. CSS images have no text alternative, so if the picture carries information, screen reader users and people whose browser drops background images (high contrast modes, reader modes) miss it.`
            : `A ${bg.imageWidth} × ${bg.imageHeight} px CSS background image sits beside the text ${quote(bg.text, 60)}${many}. CSS images have no text alternative, so if the icon means something (a warning, a status, "new"), screen reader users and people using high contrast modes miss it.`,
        question:
          kind === 'only-content'
            ? `This element's only content is a CSS background image. Does the image show information people need, rather than decoration?`
            : `Does the icon beside ${quote(bg.text, 60)} add meaning the text doesn't say (a warning, a status, a category)?`,
        evidence: {
          html: bg.html,
          data: {
            kind,
            image: bg.url,
            ...(bg.imageWidth !== null ? { imageSize: `${bg.imageWidth}x${bg.imageHeight}` } : {}),
            elements: els.slice(0, 10).map((e) => e.selector),
          },
        },
      }),
    );
  }

  count = 0;
  for (const control of raw.controls) {
    if (count >= MAX_FINDINGS) break;
    const icons = detectIconFontName(control);
    if (!icons) continue;
    count++;
    findings.push(
      atFinding(ctx, iconFontNoNameRule, {
        selector: control.selector,
        role: control.role,
        confidence: 0.8,
        message: `This ${control.role}'s only name is the icon-font character ${icons.join(', ')}, a private-use code point with no meaning. Screen readers announce "${control.role}" and nothing useful, and voice control users have no word to say.`,
        evidence: { html: control.html, data: { codePoints: icons } },
      }),
    );
  }

  return {
    findings,
    // Unlabelled canvases first: at/canvas-no-alternative keeps its 10 even on a page of charts.
    canvases: [
      ...raw.canvases.filter((c) => canvasUnlabelled(c)),
      ...raw.canvases.filter((c) => !canvasUnlabelled(c)),
    ].slice(0, MAX_FINDINGS * 2),
  };
}
