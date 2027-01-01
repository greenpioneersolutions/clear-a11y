/**
 * The website's map (#216): the marketing pages beside the docs, and the docs pages the shared
 * header and footer link to. Paths are relative to the site's base path ('' is the site root), so
 * they work under `/` and under `/clear-a11y/` alike.
 *
 * The marketing layout, the placeholder pages and the docs dogfood scan all read this list, so a
 * page added here gets its navigation link and its zero-findings scan in one change. Until the
 * exact-match check of ADR 0033 exists (#225), every marketing page is held to zero findings of
 * any tier, like the docs.
 */

export interface SitePage {
  /** Path under the base path, with a trailing slash ('' is the site root). */
  path: string;
  /** Link text in the header and footer. */
  label: string;
  /**
   * The first part of the page's <title>, unique across the site, and its h1 (the home page's h1
   * is its hero headline instead).
   */
  title: string;
  /** Meta description, and the card text on the home page. */
  description: string;
}

export interface MarketingPage extends SitePage {
  /** What the finished page will hold, in one plain paragraph (shown while it is a placeholder). */
  summary: string;
  /** The docs page that covers the same ground today. */
  docs: { path: string; label: string; text: string };
}

export const HOME: SitePage = {
  path: '',
  label: 'Home',
  title: 'Clear A11Y: accessibility testing that works like a person does',
  description:
    'Open-source accessibility testing that presses the keys, zooms the page and reads the accessibility tree, then shows you the evidence.',
};

/** The marketing pages after the home page, in navigation order. */
export const MARKETING_PAGES: readonly MarketingPage[] = [
  {
    path: 'why-it-matters/',
    label: 'Why it matters now',
    title: 'Why it matters now',
    description: 'What is at stake when a website or app shuts disabled people out.',
    summary:
      'This page will set out what is at stake when a website or app has accessibility barriers: who gets shut out, what the law asks of organisations, and why finding barriers late costs more than finding them early. Every figure on it will name its source and the date it was checked.',
    docs: {
      path: 'blog/top-25-wcag-failures/',
      label: 'Top 25 WCAG failures',
      text: 'lists the barriers accessibility audits find most often, and how to fix each one.',
    },
  },
  {
    path: 'how-it-works/',
    label: 'How it works',
    title: 'How it works',
    description: 'How Clear A11Y tests a page and how its pieces fit together.',
    summary:
      'This page will explain how Clear A11Y approaches testing and how its pieces fit together: the engines that press Tab, open menus, zoom the page and read the accessibility tree; the trust tier every finding carries; and the places you can run it, from the command line to pull requests and coding agents.',
    docs: {
      path: 'concepts/architecture/',
      label: 'Architecture',
      text: 'describes the engines, the runner and how findings are produced.',
    },
  },
  {
    path: 'vision/',
    label: 'Vision',
    title: 'Vision',
    description: 'Where Clear A11Y is going.',
    summary:
      'This page will describe where Clear A11Y is going: one engine for live websites, source code and native apps, and a goal of finding 80% or more of what a human accessibility audit finds, proven by measuring against real audits rather than claimed.',
    docs: {
      path: 'concepts/coverage/',
      label: 'How coverage is measured',
      text: 'explains the method behind that goal and shows where the numbers stand today.',
    },
  },
  {
    path: 'what-we-believe/',
    label: 'What we believe',
    title: 'What we believe',
    description: 'Dated essays on how accessibility testing should work.',
    summary:
      'This page will collect short, dated essays on how we think accessibility testing should work, starting with the failures that audits find most often and what it takes to catch them.',
    docs: {
      path: 'blog/top-25-wcag-failures/',
      label: 'Top 25 WCAG failures',
      text: 'is the first of these, published in the docs for now.',
    },
  },
  {
    path: 'scan-this-page/',
    label: 'Scan this page',
    title: 'Scan this page',
    description: 'How this site demonstrates Clear A11Y on its own pages.',
    summary:
      'The marketing pages of this site will carry a few real, common accessibility problems on purpose, so you can watch Clear A11Y find them. This page will list each one, where it is and why it is there, show the latest report of this site, and explain how to run the same scan yourself. None are planted yet: today these pages are held to the same bar as the docs, zero findings of any tier.',
    docs: {
      path: 'architecture/adr/0033-website-demo-target/',
      label: 'ADR 0033',
      text: 'records the decision and the guardrails: every planted problem is disclosed, realistic, and never makes the content unusable.',
    },
  },
];

/**
 * An essay in What we believe (#223, #224): a page in the marketing layout, set with the essay
 * layout. Essays are not marketing pages under ADR 0033: they carry no planted problems and stay
 * in the docs dogfood scan's zero-findings list, like the docs.
 */
export interface EssayPage extends SitePage {
  /** The line under the title. */
  dek: string;
  /** First published, ISO (2027-01-01). */
  date: string;
  /** Who wrote it. Essays are the project's public voice: a maintainer approves each one. */
  author: string;
  /** Topics, shown on the essay, in the index and as categories in the feed. */
  tags: readonly string[];
}

/** The essays in What we believe, newest first. */
export const ESSAYS: readonly EssayPage[] = [
  {
    path: 'what-we-believe/top-25-accessibility-failures/',
    label: 'The accessibility failures audits find most',
    title: 'The accessibility failures audits find most',
    description:
      'The WCAG success criteria accessibility audits fail most often, what it takes to catch each kind, and where Clear A11Y stands.',
    dek: 'Most of them are the ones a rules scanner can’t see. Here is the list, what it takes to catch each kind, and where Clear A11Y stands on every one.',
    date: '2027-01-01',
    author: 'The Clear A11Y maintainers',
    tags: ['WCAG', 'Testing'],
  },
  {
    path: 'what-we-believe/deterministic-first/',
    label: 'Deterministic first, AI second, people decide',
    title: 'Deterministic first, AI second, people decide',
    description:
      'The three principles behind Clear A11Y, in plain language: measure what code can measure, ask AI only for judgment, and let people make the final call.',
    dek: 'Three principles decide how Clear A11Y tests a page, and why you can trust what it tells you.',
    date: '2027-01-01',
    author: 'The Clear A11Y maintainers',
    tags: ['Principles', 'AI', 'Trust'],
  },
  {
    path: 'what-we-believe/what-automation-still-misses/',
    label: 'What automation still misses',
    title: 'What automation still misses',
    description:
      'Where rules scanners and AI fall short in accessibility testing, what recent research says about closing the gap, and what still needs a person.',
    dek: 'Rules scanners and AI both fall short in predictable places. Here is where, what the research says about closing the gap, and what still needs a person.',
    date: '2027-01-01',
    author: 'The Clear A11Y maintainers',
    tags: ['Testing', 'AI', 'Research'],
  },
];

/** The essay at `path`; throws at build time for a path that isn't in the list. */
export function essayPage(path: string): EssayPage {
  const page = ESSAYS.find((p) => p.path === path);
  if (!page) throw new Error(`No essay at "${path}" in src/site/pages.ts.`);
  return page;
}

/** Docs pages the shared header and footer link to. */
export const DOCS_LINKS = {
  home: { path: 'docs/', label: 'Docs' },
  start: { path: 'getting-started/', label: 'Getting started' },
  cli: { path: 'guides/cli/', label: 'CLI guide' },
  rules: { path: 'reference/rules/', label: 'Rules reference' },
  coverage: { path: 'concepts/coverage/', label: 'How coverage is measured' },
  contributing: { path: 'contributing/', label: 'Contributing' },
  design: { path: 'contributing/design-system/', label: 'Design system' },
} as const;

/** Every page that uses the marketing layout: the home page and the marketing pages. */
export const SITE_PAGES: readonly SitePage[] = [HOME, ...MARKETING_PAGES];

/** The page's <title>: its own title, then the site name (the home title already has it). */
export const documentTitle = (page: SitePage): string =>
  page === HOME ? page.title : `${page.title} | Clear A11Y`;

/** The marketing page at `path`; throws at build time for a path that isn't in the map. */
export function marketingPage(path: string): MarketingPage {
  const page = MARKETING_PAGES.find((p) => p.path === path);
  if (!page) throw new Error(`No marketing page at "${path}" in src/site/pages.ts.`);
  return page;
}
