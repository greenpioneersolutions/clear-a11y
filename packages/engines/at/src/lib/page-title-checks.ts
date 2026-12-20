import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  describeTitleProblem,
  pageTitleDefaultRule,
  titleProblem,
  titleProblemConfidence,
} from '../rules/page-title-default.js';
import {
  detectSiteNameOnlyTitle,
  pageTitleSiteNameOnlyRule,
  type HomeLink,
} from '../rules/page-title-site-name-only.js';
import { detectMultipleTitles, pageTitleMultipleRule } from '../rules/page-title-multiple.js';
import { atFinding, quote } from './findings.js';

/** Characters of the page's visible text read to compare titles with. */
const MAX_TEXT_CHARS = 3000;

/** What the page-title checks read from the page. */
export interface RawTitleRead {
  url: string;
  /** `document.title`: the title browsers use. */
  title: string;
  /** The text of every HTML `<title>` element in document order (SVG titles left out). */
  titles: string[];
  /** The first visible level-1 heading that isn't only a logo link. */
  h1?: string;
  /** The first visible heading of any level inside `<main>`. */
  mainHeading?: string;
  homeLinks: HomeLink[];
  /** The start of the page's visible text. */
  text: string;
}

/**
 * Page title (2.4.2), the checks one page view can settle: a title that is a default or
 * placeholder (at/page-title-default), more than one `<title>` where a later one fits the page
 * better (at/page-title-multiple), and a title that names only the site on a page that isn't the
 * home page (at/page-title-site-name-only). A missing or empty title is engine-static's
 * (`static/document-title`). Titles compared across pages and routes belong to `runner`; whether
 * a title describes its page in other words is a judgment for the AI layer.
 */
export async function runPageTitleChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const read = await ctx.page.evaluate(readTitles, MAX_TEXT_CHARS);
  return judgeTitleRead(ctx, read);
}

/** Turns a page read into findings. Exported for tests. */
export function judgeTitleRead(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  read: RawTitleRead,
): Finding[] {
  const findings: Finding[] = [];
  const title = read.title.replace(/\s+/g, ' ').trim();
  const html = `<title>${title}</title>`;

  const multiple = detectMultipleTitles({
    titles: read.titles,
    pageText: [read.h1, read.mainHeading, read.text].filter(Boolean).join(' '),
  });
  if (multiple) {
    findings.push(
      atFinding(ctx, pageTitleMultipleRule, {
        selector: 'title',
        confidence: multiple.compared ? 0.6 : 0.4,
        message: `The page has ${read.titles.length} <title> elements. Browsers and screen readers use the first, ${quote(multiple.used)}, but a later one, ${quote(multiple.better)}, ${multiple.compared ? 'fits the page better' : 'says something else'}. People hear and see the first.`,
        question: `Does ${quote(multiple.used)} say what this page is about? If not, remove it so ${quote(multiple.better)} (or a better title) is the only one.`,
        evidence: {
          html,
          data: {
            titles: read.titles,
            used: multiple.used,
            better: multiple.better,
            ...(multiple.compared
              ? { usedSharedWords: multiple.usedFit, betterSharedWords: multiple.betterFit }
              : {}),
          },
        },
      }),
    );
  }

  const problem = titleProblem(title);
  if (problem) {
    findings.push(
      atFinding(ctx, pageTitleDefaultRule, {
        selector: 'title',
        confidence: titleProblemConfidence(problem.kind),
        message: `The page title ${quote(title)} is ${describeTitleProblem(problem)}. Screen readers announce it first, and it is what people see in the browser tab, history and bookmarks, so it doesn't tell them what this page is.`,
        evidence: {
          html,
          data: {
            title,
            kind: problem.kind,
            matched: problem.matched,
            ...(read.h1 ? { h1: read.h1 } : {}),
          },
        },
        ...(read.h1
          ? {
              fix: `${pageTitleDefaultRule.fix} Here the main heading suggests something like "${read.h1.replace(/\s+/g, ' ').trim()}" followed by the site name.`,
            }
          : {}),
      }),
    );
    // A default title says nothing about the page: comparing it with the heading adds nothing.
    return findings;
  }

  // A later title that fits better already says the title browsers use is off: one finding is enough.
  if (multiple) return findings;

  const siteOnly = detectSiteNameOnlyTitle({
    title,
    url: read.url,
    homeLinks: read.homeLinks,
    ...(read.h1 ? { h1: read.h1 } : {}),
    ...(read.mainHeading ? { mainHeading: read.mainHeading } : {}),
  });
  if (siteOnly) {
    const heading = quote(siteOnly.heading);
    findings.push(
      atFinding(ctx, pageTitleSiteNameOnlyRule, {
        selector: 'title',
        confidence: 0.6,
        message:
          siteOnly.basis === 'site-name'
            ? `The page title ${quote(title)} is only the site name, but this isn't the home page: its main heading is ${heading}. Every page titled with the site name sounds the same when a screen reader announces it, and looks the same in browser tabs and history.`
            : `The page title ${quote(title)} is only the site part of the main heading ${heading}, and leaves out the words that say what this page is. Screen readers announce the title first, and it is what people see in browser tabs and history.`,
        question: `Does the title ${quote(title)} say what this page is, so someone could tell it apart from the site's other pages?`,
        fix: `${pageTitleSiteNameOnlyRule.fix} Here, something like "${siteOnly.heading}" would say what the page is.`,
        evidence: {
          html,
          data: {
            basis: siteOnly.basis,
            title,
            heading: siteOnly.heading,
            ...(siteOnly.siteName ? { siteName: siteOnly.siteName } : {}),
          },
        },
      }),
    );
  }
  return findings;
}

/**
 * Runs in the page. Reads every HTML `<title>` (SVG `<title>` elements name graphics, not the
 * page), the first `<h1>` that isn't only a logo link, the first heading in `<main>`, the links
 * to the home page (a link to `/`, `rel="home"`, or a link marked or drawn as the logo) and the
 * start of the visible text.
 */
function readTitles(maxChars: number): RawTitleRead {
  const h = window.__clearA11y!;
  const XHTML = 'http://www.w3.org/1999/xhtml';
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const titles = [...document.getElementsByTagName('title')]
    .filter((t) => t.namespaceURI === XHTML)
    .map((t) => clean(t.textContent));

  const LOGO = /logo|brand/i;
  const isRoot = (href: string) => {
    try {
      const u = new URL(href);
      return u.origin === location.origin && /^\/(?:index\.\w+)?$/.test(u.pathname) && !u.search;
    } catch {
      return false;
    }
  };
  const linkName = (a: HTMLAnchorElement) => {
    const label = clean(a.getAttribute('aria-label'));
    if (label) return label;
    const text = clean(a.textContent);
    if (text) return text;
    return clean(
      [...a.querySelectorAll('img[alt], [role=img][aria-label], svg[aria-label]')]
        .map((i) => i.getAttribute('alt') ?? i.getAttribute('aria-label'))
        .join(' '),
    );
  };
  const isLogo = (a: HTMLAnchorElement) =>
    LOGO.test(`${a.id} ${a.className}`) ||
    [...a.querySelectorAll('img, svg')].some((i) =>
      LOGO.test(
        `${i.id} ${i.getAttribute('class') ?? ''} ${i.getAttribute('alt') ?? ''} ${i.getAttribute('src') ?? ''}`,
      ),
    );
  const homeAnchors = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].filter(
    (a) => a.relList.contains('home') || isRoot(a.href) || isLogo(a),
  );
  const homeLinks = homeAnchors
    .map((a) => ({ name: linkName(a), href: a.href }))
    .filter((l) => l.name);

  const headingText = (el: Element) => clean(el.getAttribute('aria-label') || el.textContent);
  /** A heading that is only a home link (a logo in an `<h1>`) names the site, not the page. */
  const onlyHomeLink = (el: Element) =>
    homeAnchors.some((a) => el.contains(a) && clean(a.textContent) === clean(el.textContent));
  const h1 = [...document.querySelectorAll('h1, [role=heading][aria-level="1"]')].find(
    (el) => h.isVisible(el) && headingText(el) && !onlyHomeLink(el),
  );
  const main = document.querySelector('main, [role=main]');
  const mainHeading = main
    ? [...main.querySelectorAll('h1, h2, h3, h4, h5, h6, [role=heading]')].find(
        (el) => h.isVisible(el) && headingText(el) && !onlyHomeLink(el),
      )
    : undefined;

  return {
    url: location.href,
    title: document.title,
    titles,
    ...(h1 ? { h1: headingText(h1) } : {}),
    ...(mainHeading ? { mainHeading: headingText(mainHeading) } : {}),
    homeLinks,
    text: clean(document.body?.innerText).slice(0, maxChars),
  };
}
