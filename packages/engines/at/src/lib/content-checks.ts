import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { altTextSuspicion, altTextSuspiciousRule } from '../rules/alt-text-suspicious.js';
import {
  altTextInstruction,
  altTextInstructionsRule,
  type AltSource,
} from '../rules/alt-text-instructions.js';
import {
  complexImageNoLongDescriptionRule,
  detectComplexImageNoLongDescription,
  type ComplexImageInput,
} from '../rules/complex-image-no-long-description.js';
import {
  findGenericLinkGroups,
  linkTextGenericRule,
  type LinkInfo,
} from '../rules/link-text-generic.js';
import { atFinding, quote } from './findings.js';

/** Max elements read per check, so huge pages stay fast. */
const MAX_ELEMENTS = 300;

interface RawImage {
  selector: string;
  alt: string;
  src: string;
  html: string;
}

interface RawAltSources {
  selector: string;
  html: string;
  sources: [AltSource, string][];
}

interface RawComplexImage extends ComplexImageInput {
  selector: string;
  html: string;
}

/** Most complex-image findings per page, so a dashboard of charts stays readable. */
const MAX_COMPLEX_FINDINGS = 10;

const SOURCE_TEXT: Record<AltSource, string> = {
  alt: 'alt text',
  'aria-label': 'aria-label',
  'svg-title': 'SVG title',
};

const SUSPICION_TEXT = {
  'file-name': 'a file name',
  url: 'a URL',
  placeholder: 'a placeholder word',
} as const;

/**
 * Deterministic text-alternative and link-text checks. These are the patterns code can decide
 * on its own (file names, instructions to an AI, charts with only a short alt); the open-ended
 * judgment ("is this alt text meaningful?") belongs to the AI layer.
 */
export async function runContentChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const findings: Finding[] = [];

  // at/alt-text-suspicious
  const images = await ctx.page.evaluate((max: number): RawImage[] => {
    const h = window.__clearA11y!;
    return Array.from(
      document.querySelectorAll('img[alt], input[type=image][alt], [role=img][aria-label]'),
    )
      .filter((el) => h.isVisible(el) && !el.closest('[aria-hidden=true], [inert]'))
      .slice(0, max)
      .map((el) => ({
        selector: h.selector(el),
        alt: el.getAttribute('alt') ?? el.getAttribute('aria-label') ?? '',
        src: el.getAttribute('src') ?? '',
        html: h.snippet(el),
      }));
  }, MAX_ELEMENTS);
  for (const img of images) {
    const why = altTextSuspicion(img);
    if (!why) continue;
    findings.push(
      atFinding(ctx, altTextSuspiciousRule, {
        selector: img.selector,
        role: 'img',
        name: img.alt,
        confidence: why === 'placeholder' ? 0.8 : 0.9,
        message: `The alt text ${quote(img.alt)} is ${SUSPICION_TEXT[why]}, not a description. Screen reader users hear it instead of learning what the image shows.`,
        evidence: { html: img.html, data: { alt: img.alt, reason: why } },
      }),
    );
  }

  // at/alt-text-instructions: every image a screen reader can reach, whatever its size (a 1px
  // image with an instruction still reaches screen readers and AI agents).
  const altSources = await ctx.page.evaluate((max: number): RawAltSources[] => {
    const h = window.__clearA11y!;
    const rendered = (el: Element) =>
      el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    return Array.from(
      document.querySelectorAll(
        'img[alt], input[type=image][alt], area[alt], [role=img][aria-label], svg',
      ),
    )
      .filter(
        (el) =>
          !el.closest('[aria-hidden=true], [inert]') &&
          // The children of an image are presentational: only the outer image is read.
          !el.parentElement?.closest('[role=img]') &&
          !/^(presentation|none)$/.test(el.getAttribute('role') ?? '') &&
          (el.localName === 'area' || rendered(el)),
      )
      .map((el) => {
        const sources: [AltSource, string][] = [];
        const alt = el.getAttribute('alt');
        if (alt) sources.push(['alt', alt]);
        const label = el.getAttribute('aria-label');
        if (label) sources.push(['aria-label', label]);
        if (el.localName === 'svg') {
          const title = Array.from(el.children).find((c) => c.localName === 'title');
          if (title?.textContent) sources.push(['svg-title', title.textContent]);
        }
        return { el, sources };
      })
      .filter((img) => img.sources.length > 0)
      .slice(0, max)
      .map(({ el, sources }) => ({ selector: h.selector(el), html: h.snippet(el), sources }));
  }, MAX_ELEMENTS);
  for (const img of altSources) {
    for (const [source, text] of img.sources) {
      const snippet = altTextInstruction({ text });
      if (!snippet) continue;
      findings.push(
        atFinding(ctx, altTextInstructionsRule, {
          selector: img.selector,
          role: 'img',
          name: text,
          confidence: 0.7,
          message: `The image's ${SOURCE_TEXT[source]} ${quote(text)} reads like instructions to an AI ("${snippet}"), not a description of the image. Screen reader users hear the instruction instead of learning what the image shows, and AI checkers and agents reading the page may be steered by it.`,
          question: `Is the ${SOURCE_TEXT[source]} ${quote(text)} written to instruct an AI rather than to describe the image?`,
          evidence: { html: img.html, data: { text, source, instruction: snippet } },
        }),
      );
      break;
    }
  }

  // at/complex-image-no-long-description
  const complex = await ctx.page.evaluate((max: number): RawComplexImage[] => {
    const h = window.__clearA11y!;
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const textOf = (el: Element | null | undefined) =>
      clean((el as HTMLElement | null)?.innerText ?? el?.textContent);
    const byIds = (ids: string | null) =>
      clean(
        (ids ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .map((id) => textOf(document.getElementById(id)))
          .join(' '),
      );
    const nameOf = (el: Element) => {
      const svgTitle =
        el.localName === 'svg'
          ? Array.from(el.children).find((c) => c.localName === 'title')?.textContent
          : '';
      return (
        byIds(el.getAttribute('aria-labelledby')) ||
        clean(el.getAttribute('aria-label')) ||
        clean(el.getAttribute('alt')) ||
        clean(svgTitle)
      );
    };
    // The element that stands for the image in the layout: its figure, or the wrappers that hold
    // nothing but the image (`<p><img></p>`).
    const placeOf = (el: Element): Element => {
      const figure = el.closest('figure');
      if (figure) return figure;
      let place = el;
      while (
        place.parentElement &&
        !/^(body|main|article|section|td|th|li)$/.test(place.parentElement.localName) &&
        place.parentElement.children.length === 1 &&
        !clean(place.parentElement.textContent)
      ) {
        place = place.parentElement;
      }
      return place;
    };
    return Array.from(
      document.querySelectorAll(
        'img[alt], [role=img], svg, canvas[aria-label], canvas[aria-labelledby]',
      ),
    )
      .filter(
        (el) =>
          h.isVisible(el) &&
          !el.closest('[aria-hidden=true], [inert], a[href], button, [role=link], [role=button]') &&
          !el.parentElement?.closest('[role=img]') &&
          !/^(presentation|none)$/.test(el.getAttribute('role') ?? '') &&
          // Icons and thumbnails are too small to be the chart itself.
          el.getBoundingClientRect().width >= 100 &&
          el.getBoundingClientRect().height >= 60,
      )
      .slice(0, max)
      .map((el) => {
        const place = placeOf(el);
        const prev = place.previousElementSibling;
        const next = place.nextElementSibling;
        const after = next?.nextElementSibling ?? null;
        const near = [prev, next, after].filter((n): n is Element => !!n);
        const scope = place === el ? near : [place, ...near];
        const has = (sel: string) => scope.some((n) => n.matches(sel) || !!n.querySelector(sel));
        const figcaption = place.localName === 'figure' ? place.querySelector('figcaption') : null;
        const details = el.getAttribute('aria-details');
        return {
          selector: h.selector(el),
          html: h.snippet(el),
          alt: nameOf(el),
          src: el.getAttribute('src') ?? '',
          title: clean(el.getAttribute('title')),
          describedBy: clean(
            `${byIds(el.getAttribute('aria-describedby'))} ${el.getAttribute('aria-description') ?? ''}`,
          ),
          figcaption: textOf(figcaption),
          hasAriaDetails: !!(details && document.getElementById(details)),
          hasLongdesc: el.hasAttribute('longdesc'),
          hasNearbyTable: has('table'),
          hasNearbyDetails: has('details'),
          nearbyLinks: scope
            .flatMap((n) => [
              ...(n.matches('a[href]') ? [n] : []),
              ...Array.from(n.querySelectorAll('a[href]')),
            ])
            .slice(0, 10)
            .map((a) => ({ text: textOf(a), href: a.getAttribute('href') ?? '' })),
          nearbyText: [...(place === el ? [] : [place]), ...near].map((n) =>
            textOf(n).slice(0, 1000),
          ),
        };
      });
  }, MAX_ELEMENTS);
  let complexCount = 0;
  for (const img of complex) {
    if (complexCount >= MAX_COMPLEX_FINDINGS) break;
    const hit = detectComplexImageNoLongDescription(img);
    if (!hit) continue;
    complexCount++;
    findings.push(
      atFinding(ctx, complexImageNoLongDescriptionRule, {
        selector: img.selector,
        role: 'img',
        name: img.alt,
        confidence: hit.from === 'text' ? 0.6 : 0.45,
        message: `This image looks like ${/^[aeiou]/.test(hit.kind) ? 'an' : 'a'} ${hit.kind} (from its ${hit.from === 'text' ? 'text alternative' : 'file name'}), but its text alternative ${quote(img.alt)} only names it, and nothing near it describes it in full: no data table, no long description or link to one, no aria-describedby. Screen reader users learn what the image is, not what it shows.`,
        question: `Does the text alternative ${quote(img.alt)}, with what is near the image, give everyone the information this ${hit.kind} shows?`,
        evidence: {
          html: img.html,
          data: {
            alt: img.alt,
            kind: hit.kind,
            kindFrom: hit.from,
            words: hit.words,
            ...(img.figcaption ? { figcaption: img.figcaption } : {}),
          },
        },
      }),
    );
  }

  // at/link-text-generic
  const links = await ctx.page.evaluate((max: number): LinkInfo[] => {
    const h = window.__clearA11y!;
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const byIds = (ids: string | null) =>
      clean(
        (ids ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' '),
      );
    const nameOf = (el: Element) =>
      byIds(el.getAttribute('aria-labelledby')) ||
      clean(el.getAttribute('aria-label')) ||
      clean(
        `${(el as HTMLElement).innerText ?? ''} ${Array.from(el.querySelectorAll('img[alt]'))
          .map((i) => i.getAttribute('alt'))
          .join(' ')}`,
      ) ||
      clean(el.getAttribute('title'));
    const headings = Array.from(
      document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role=heading]'),
    );
    const headingBefore = (el: Element) => {
      let found = '';
      for (const hd of headings) {
        if (hd.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) {
          found = clean((hd as HTMLElement).innerText);
        }
      }
      return found;
    };
    return Array.from(document.querySelectorAll('a[href], [role=link]'))
      .filter((el) => h.isVisible(el) && !el.closest('[aria-hidden=true], [inert]'))
      .slice(0, max)
      .map((el) => {
        const name = nameOf(el);
        const block = el.closest(
          'p, li, td, th, dd, dt, figcaption, caption, [role=listitem], [role=cell]',
        );
        const blockText = block
          ? clean((block as HTMLElement).innerText).replace(
              clean((el as HTMLElement).innerText),
              '',
            )
          : '';
        return {
          selector: h.selector(el),
          name,
          href: (el as HTMLAnchorElement).href ?? el.getAttribute('href') ?? '',
          blockText: clean(blockText),
          heading: headingBefore(el),
          description: byIds(el.getAttribute('aria-describedby')),
        };
      });
  }, MAX_ELEMENTS);
  for (const group of findGenericLinkGroups(links)) {
    for (const link of group.links) {
      findings.push(
        atFinding(ctx, linkTextGenericRule, {
          selector: link.selector,
          role: 'link',
          name: link.name,
          confidence: 0.85,
          message: `${group.links.length} links are all named ${quote(link.name)} but go to ${group.hrefs.length} different places, and nothing around them tells them apart. Screen reader users listing the links hear the same words each time.`,
          evidence: {
            data: {
              linkText: link.name,
              destinations: group.hrefs,
              context: link.blockText || link.heading,
              links: group.links.map((l) => l.selector),
            },
          },
        }),
      );
    }
  }
  return findings;
}
