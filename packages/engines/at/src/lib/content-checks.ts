import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  altTextSuspicion,
  altTextSuspiciousRule,
  altTextSuspiciousWcag,
  type ControlNamedByImage,
} from '../rules/alt-text-suspicious.js';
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
import { judgeLinkPurpose, linkPurposeUnclearRule } from '../rules/link-purpose-unclear.js';
import {
  findSameNameDifferentDestinationGroups,
  linkSameNameDifferentDestinationRule,
  withScriptedDestinations,
} from '../rules/link-same-name-different-destination.js';
import {
  closeContext,
  findGenericLinkGroups,
  linkTextGenericRule,
  normalizeLinkText,
  withTableHeaders,
  type LinkInfo,
  type LinkParagraph,
  type RawLink,
  type RawLinks,
} from '../rules/link-text-generic.js';
import { atFinding, quote } from './findings.js';
import { runInstructionNameChecks } from './instruction-names.js';

/** Max elements read per check, so huge pages stay fast. */
const MAX_ELEMENTS = 300;

interface RawImage {
  selector: string;
  alt: string;
  src: string;
  kind: 'img' | 'image-button';
  html: string;
  /** The control whose name the alt is, if any (see `controlNamedByImage`). */
  names: ControlNamedByImage;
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

/** A link as read in the page, with a scripted link's inline handler (see scriptedDestination). */
type ScriptedRawLink = RawLink & { onclick?: string };

/** The links read in the page, and the page's base URL to resolve scripted destinations against. */
interface ScriptedRawLinks extends RawLinks {
  links: ScriptedRawLink[];
  baseUrl: string;
}

/** The context a link finding reports: its close context, else the heading before it. */
const contextOf = (link: LinkInfo) => closeContext(link) || normalizeLinkText(link.heading);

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
    const CONTROL = 'a[href], button, [role=button], [role=link]';
    const MEDIA = 'img, svg, canvas, object, embed, video, iframe, input[type=image], [role=img]';
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    // The link or button this image names: the image is its only content and nothing else
    // (aria-label, aria-labelledby) names it, so the alt is the control's name.
    const namesOf = (el: Element): ControlNamedByImage => {
      if (el.localName === 'input') {
        return el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')
          ? null
          : 'button';
      }
      const control = el.parentElement?.closest(CONTROL);
      if (!control) return null;
      if (control.hasAttribute('aria-label') || control.hasAttribute('aria-labelledby')) {
        return null;
      }
      const text = control instanceof HTMLElement ? control.innerText : control.textContent;
      if (clean(text)) return null;
      const media = Array.from(control.querySelectorAll(MEDIA)).filter(
        (m) => !m.parentElement?.closest('svg, [role=img]'),
      );
      if (media.length !== 1 || media[0] !== el) return null;
      const role = control.getAttribute('role');
      return role === 'button' || (!role && control.localName === 'button') ? 'button' : 'link';
    };
    return Array.from(
      document.querySelectorAll('img[alt], input[type=image][alt], [role=img][aria-label]'),
    )
      .filter((el) => h.isVisible(el) && !el.closest('[aria-hidden=true], [inert]'))
      .slice(0, max)
      .map((el) => ({
        selector: h.selector(el),
        alt: el.getAttribute('alt') ?? el.getAttribute('aria-label') ?? '',
        src: el.getAttribute('src') ?? '',
        kind: el.localName === 'input' ? ('image-button' as const) : ('img' as const),
        html: h.snippet(el),
        names: namesOf(el),
      }));
  }, MAX_ELEMENTS);
  for (const img of images) {
    const why = altTextSuspicion(img);
    if (!why) continue;
    const control = img.names
      ? ` It is also the name of the ${img.names} the image stands for, so they don't learn what the ${img.names} does.`
      : '';
    findings.push(
      atFinding(ctx, altTextSuspiciousRule, {
        selector: img.selector,
        role: 'img',
        name: img.alt,
        wcag: altTextSuspiciousWcag(img.names),
        confidence: why === 'placeholder' ? 0.8 : 0.9,
        message: `The alt text ${quote(img.alt)} is ${SUSPICION_TEXT[why]}, not a description. Screen reader users hear it instead of learning what the image shows.${control}`,
        evidence: {
          html: img.html,
          data: { alt: img.alt, reason: why, ...(img.names ? { names: img.names } : {}) },
        },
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

  // Link purpose (2.4.4): at/link-text-generic, at/link-same-name-different-destination and
  // at/link-purpose-unclear read the same links and the context Understanding 2.4.4 accepts.
  const read = await ctx.page.evaluate((max: number): ScriptedRawLinks => {
    const h = window.__clearA11y!;
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    // SVG elements have no innerText; their text content is what is read.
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
    const contentName = (el: Element) =>
      clean(
        `${textOf(el)} ${Array.from(el.querySelectorAll('img[alt]'))
          .map((i) => i.getAttribute('alt'))
          .join(' ')}`,
      );
    const headings = Array.from(
      document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role=heading]'),
    );
    const headingBefore = (el: Element) => {
      let found = '';
      for (const hd of headings) {
        if (hd.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) {
          found = textOf(hd);
        }
      }
      return found;
    };
    // Text inside the link hidden from everyone: display:none, visibility:hidden or `hidden`.
    // Scripts, styles and SVG parts (an SVG <title> is display:none) are not text on the page.
    const hiddenTextOf = (el: Element) => {
      const parts: string[] = [];
      const walk = (node: Element) => {
        for (const child of Array.from(node.children)) {
          if (!(child instanceof HTMLElement)) continue;
          if (/^(script|style|template|noscript)$/.test(child.localName)) continue;
          const cs = getComputedStyle(child);
          if (child.hidden || cs.display === 'none' || cs.visibility === 'hidden') {
            const t = clean(child.textContent);
            if (t) parts.push(t);
          } else {
            walk(child);
          }
        }
      };
      walk(el);
      return clean(parts.join(' '));
    };
    // Text of a list item other than `inner` (the part of it holding the link) and nested lists.
    const isList = (n: Node) => n instanceof Element && n.matches('ul, ol, [role=list]');
    const ownText = (item: Element, inner: Element): string =>
      Array.from(item.childNodes)
        .filter((n) => n !== inner && !isList(n))
        .map((n) =>
          n instanceof Element
            ? n.contains(inner)
              ? ownText(n, inner)
              : textOf(n)
            : clean(n.textContent),
        )
        .join(' ');
    // The list item a link's paragraph sits in, when the paragraph isn't the list item itself
    // (a search result: its title, and each section link in a paragraph of its own). Understanding
    // 2.4.4 counts the whole list item as the link's context. Not across a table cell.
    const itemOf = (block: Element | null) => {
      if (!block || block.matches('li, [role=listitem], td, th, [role=cell]')) return null;
      const item = block.parentElement?.closest('li, [role=listitem]') ?? null;
      const cell = block.parentElement?.closest('td, th, [role=cell]');
      return item && !(cell && item.contains(cell)) ? item : null;
    };
    // Own text of the list items the link's list item is nested in ("Products" above a nested
    // "Overview").
    const parentItemsOf = (from: Element | null) => {
      const out: string[] = [];
      let inner = from;
      let item = from?.parentElement?.closest('li, [role=listitem]') ?? null;
      while (inner && item && out.length < 3) {
        const own = clean(ownText(item, inner));
        if (own) out.unshift(own);
        inner = item;
        item = item.parentElement?.closest('li, [role=listitem]') ?? null;
      }
      return out.join(' ');
    };
    // The paragraph a link sits in: its block, or else the element around it (past inline
    // wrappers) that holds text of its own, such as a <div> written as a paragraph. ACT fd3a94
    // counts the whole paragraph as each of its links' context.
    const hasOwnText = (e: Element) =>
      Array.from(e.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && clean(n.textContent));
    const paragraphOf = (el: Element, block: Element | null): Element | null => {
      if (block) return block;
      let p = el.parentElement;
      let ownText = false;
      for (let hops = 0; p && p !== document.body && p !== document.documentElement; hops++) {
        if (hops >= 5) return null;
        ownText ||= hasOwnText(p);
        if (getComputedStyle(p).display !== 'inline') return ownText ? p : null;
        p = p.parentElement;
      }
      return null;
    };
    // Text between two links of one paragraph (or its start), image alt text included. Undefined
    // when the range can't be read.
    const textBetween = (para: Element, from: Element | null, to: Element) => {
      try {
        const range = document.createRange();
        if (from) range.setStartAfter(from);
        else range.setStart(para, 0);
        range.setEndBefore(to);
        const part = range.cloneContents();
        const alts = Array.from(part.querySelectorAll('img[alt]'))
          .map((i) => i.getAttribute('alt') ?? '')
          .join(' ');
        return clean(`${part.textContent ?? ''} ${alts}`).slice(0, 200);
      } catch {
        return undefined;
      }
    };
    const paragraphs = new Map<Element, { id: number; count: number; last: Element | null }>();
    const destination = (el: Element) => {
      const raw =
        el.getAttribute('href') ?? el.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      if (raw === null) return '';
      try {
        return new URL(raw, document.baseURI).href;
      } catch {
        return raw;
      }
    };
    // Tables the links sit in, read once each as rows of header and data cells.
    const tables = new Map<HTMLTableElement, number>();
    const tableRows: RawLinks['tables'] = [];
    const tableIndex = (t: HTMLTableElement) => {
      const known = tables.get(t);
      if (known !== undefined) return known;
      const rows = Array.from(t.rows)
        .slice(0, 200)
        .map((row) => {
          const cells = Array.from(row.cells);
          const kinds = cells.map((c) => {
            const role = c.getAttribute('role') ?? '';
            const header =
              role === 'columnheader' ||
              role === 'rowheader' ||
              (c.tagName === 'TH' && !/^(cell|gridcell|presentation|none)$/.test(role));
            return { c, role, header };
          });
          const allHeaders = kinds.length > 0 && kinds.every((k) => k.header);
          const section = row.parentElement?.tagName ?? '';
          return kinds.map(({ c, role, header }) => {
            const scope = (c.getAttribute('scope') ?? '').toLowerCase();
            const axis: 'col' | 'row' =
              role === 'columnheader' || scope === 'col' || scope === 'colgroup'
                ? 'col'
                : role === 'rowheader' || scope === 'row' || scope === 'rowgroup'
                  ? 'row'
                  : section === 'THEAD' || allHeaders
                    ? 'col'
                    : 'row';
            return {
              kind: header ? ('header' as const) : ('data' as const),
              axis,
              text: textOf(c),
              control: false,
              colspan: Math.max(1, c.colSpan || 1),
              rowspan: Math.max(1, c.rowSpan || 1),
            };
          });
        });
      tableRows.push(rows);
      tables.set(t, tableRows.length - 1);
      return tableRows.length - 1;
    };
    const cellOf = (el: Element): RawLink['cell'] => {
      const cell = el.closest('td, th');
      const table = cell?.closest('table');
      if (!(cell instanceof HTMLTableCellElement) || !table) return undefined;
      if (/^(presentation|none)$/.test(table.getAttribute('role') ?? '')) return undefined;
      const rowEl = cell.parentElement;
      if (!(rowEl instanceof HTMLTableRowElement)) return undefined;
      const row = Array.from(table.rows).indexOf(rowEl);
      if (row < 0 || row >= 200) return undefined;
      return {
        table: tableIndex(table),
        row,
        index: Array.from(rowEl.cells).indexOf(cell),
        headers: byIds(cell.getAttribute('headers')),
      };
    };
    // `*|href` also finds SVG links written with xlink:href.
    const links = Array.from(document.querySelectorAll('a[*|href], [role=link]'))
      .filter((el) => h.isVisible(el) && !el.closest('[aria-hidden=true], [inert]'))
      .slice(0, max)
      .map((el): ScriptedRawLink => {
        const labelled =
          byIds(el.getAttribute('aria-labelledby')) || clean(el.getAttribute('aria-label'));
        const fromContents = contentName(el);
        const title = clean(el.getAttribute('title'));
        const name = labelled || fromContents || title;
        const block = el.closest(
          'p, li, td, th, dd, dt, figcaption, caption, [role=listitem], [role=cell]',
        );
        const item = itemOf(block);
        const blockText = block
          ? `${textOf(block).replace(textOf(el), '')} ${item ? ownText(item, block) : ''}`
          : '';
        const para = paragraphOf(el, block);
        let paragraph: LinkParagraph | undefined;
        if (para) {
          const entry = paragraphs.get(para) ?? { id: paragraphs.size, count: 0, last: null };
          paragraphs.set(para, entry);
          const before = textBetween(para, entry.last, el);
          paragraph = {
            id: entry.id,
            index: entry.count,
            text: clean(textOf(para).replace(textOf(el), '')).slice(0, 300),
            ...(before !== undefined ? { before } : {}),
          };
          entry.count++;
          entry.last = el;
        }
        const href = destination(el);
        // A scripted link's inline handler, read for a literal destination outside the page.
        const onclick =
          el.getAttribute('role') === 'link' && !href
            ? (el.getAttribute('onclick') ?? '').slice(0, 2000)
            : '';
        const description = clean(
          `${byIds(el.getAttribute('aria-describedby'))} ${clean(el.getAttribute('aria-description'))} ${title && title !== name ? title : ''}`,
        );
        const cell = cellOf(el);
        return {
          selector: h.selector(el),
          name,
          lang: clean(el.closest('[lang]')?.getAttribute('lang')),
          nameFrom: labelled ? 'attribute' : 'contents',
          href,
          blockText: clean(blockText),
          parentItems: parentItemsOf(item ?? block),
          heading: headingBefore(el),
          description,
          hiddenText: labelled ? '' : hiddenTextOf(el),
          ...(paragraph ? { paragraph } : {}),
          ...(cell ? { cell } : {}),
          ...(onclick ? { onclick } : {}),
        };
      });
    return { links, tables: tableRows, baseUrl: document.baseURI };
  }, MAX_ELEMENTS);
  const links = withTableHeaders({
    tables: read.tables,
    links: withScriptedDestinations(read.links, read.baseUrl),
  });

  // at/link-text-generic and at/link-same-name-different-destination
  const grouped = new Set<LinkInfo>();
  for (const group of findGenericLinkGroups(links)) {
    for (const link of group.links) {
      grouped.add(link);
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
              context: contextOf(link),
              links: group.links.map((l) => l.selector),
            },
          },
        }),
      );
    }
  }
  for (const group of findSameNameDifferentDestinationGroups(links)) {
    const [first] = group.links;
    if (!first) continue;
    findings.push(
      atFinding(ctx, linkSameNameDifferentDestinationRule, {
        selector: first.selector,
        role: 'link',
        name: first.name,
        confidence: 0.5,
        message: `${group.links.length} links are all named ${quote(first.name)}, ${group.sharedParagraph ? 'share one paragraph' : 'have the same context'}, and go to ${group.hrefs.length} different URLs. If those pages serve different purposes, screen reader users listing the links can't tell which link is which.`,
        question: `Do the ${group.links.length} links named ${quote(first.name)} lead to pages that serve the same purpose?`,
        evidence: {
          data: {
            linkText: first.name,
            destinations: group.hrefs,
            context: contextOf(first),
            links: group.links.map((l) => l.selector),
            ...(group.sharedParagraph ? { sharedParagraph: group.sharedParagraph } : {}),
          },
        },
      }),
    );
  }

  // at/link-purpose-unclear
  for (const link of links) {
    const verdict = judgeLinkPurpose(link, grouped.has(link));
    if (!verdict) continue;
    const where = verdict.context
      ? `Its context (${quote(verdict.context, 60)}) may or may not say where it goes.`
      : 'Nothing around it says where it goes: no sentence, list item, table header, description or heading.';
    const what =
      verdict.reason === 'hidden-text'
        ? `The link reads ${quote(link.name)}; the words that would explain it (${quote(link.hiddenText ?? '', 60)}) are hidden from everyone with display:none or visibility:hidden, so screen readers skip them too.`
        : verdict.reason === 'symbols'
          ? `The link's name ${quote(link.name)} has no letters or digits, so it says nothing about where the link goes.`
          : `The link ${quote(link.name)} is generic text that says nothing about where it goes.`;
    findings.push(
      atFinding(ctx, linkPurposeUnclearRule, {
        selector: link.selector,
        role: 'link',
        name: link.name,
        tier: verdict.tier,
        confidence: verdict.tier === 'likely' ? 0.8 : 0.5,
        message: `${what} ${where} Screen reader users listing or tabbing through links hear only the name.`,
        ...(verdict.tier === 'needs-review'
          ? {
              question: `Can you tell where the link ${quote(link.name)} goes from its sentence, list item, table headers or heading?`,
            }
          : {}),
        evidence: {
          data: {
            linkText: link.name,
            reason: verdict.reason,
            destination: link.href,
            ...(verdict.context ? { context: verdict.context } : {}),
            ...(link.hiddenText ? { hiddenText: link.hiddenText } : {}),
          },
        },
      }),
    );
  }

  // at/name-instructions: control names and descriptions written for an AI (#189, #205).
  findings.push(...(await runInstructionNameChecks(ctx)));
  return findings;
}
