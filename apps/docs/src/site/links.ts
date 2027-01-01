/**
 * The links the website's shared header and footer carry (#216, #217), built once for every
 * surface that shows them: the marketing layout (src/layouts/MarketingLayout.astro) and the footer
 * of every Starlight docs page (src/components/Footer.astro). One list, so the footer on a docs
 * page and on a marketing page has the same links, in the same order, with the same names
 * (WCAG 3.2.3, 3.2.4).
 */
import { DOCS_LINKS, MARKETING_PAGES } from './pages.ts';

export interface SiteLink {
  href: string;
  label: string;
}

export interface LinkGroup {
  title: string;
  links: SiteLink[];
}

/** Turns a path relative to the base path into an href. */
export type ToHref = (path: string) => string;

/** The base path with exactly one trailing slash, from `import.meta.env.BASE_URL`. */
export const basePath = (baseUrl: string): string => baseUrl.replace(/\/?$/, '/');

/** The repository URL without a trailing slash, from DOCS_REPO_URL or the upstream default. */
export const repoUrl = (env: string | undefined): string =>
  (env || 'https://github.com/greenpioneersolutions/clear-a11y').replace(/\/$/, '');

const link = (to: ToHref, p: { path: string; label: string }): SiteLink => ({
  href: to(p.path),
  label: p.label,
});

/** The marketing header's navigation: the marketing pages, then the docs. */
export const headerNav = (to: ToHref): SiteLink[] => [
  ...MARKETING_PAGES.map((p) => link(to, p)),
  link(to, DOCS_LINKS.home),
];

/**
 * The footer's groups. The docs links follow the order of the docs sidebar, and the home page is
 * the brand link above the groups, so the links the footer shares with the docs navigation come in
 * the same order (WCAG 3.2.3) and each address has one name (3.2.4).
 */
export const footerGroups = (to: ToHref, repo: string): LinkGroup[] => [
  { title: 'Website', links: MARKETING_PAGES.map((p) => link(to, p)) },
  {
    title: 'Docs',
    links: [
      { href: to(DOCS_LINKS.home.path), label: 'Docs home' },
      link(to, DOCS_LINKS.start),
      link(to, DOCS_LINKS.cli),
      link(to, DOCS_LINKS.coverage),
      link(to, DOCS_LINKS.rules),
    ],
  },
  {
    title: 'Project',
    links: [
      link(to, DOCS_LINKS.contributing),
      link(to, DOCS_LINKS.design),
      { href: repo, label: 'Clear A11Y on GitHub' },
    ],
  },
];
