import { describe, expect, it } from 'vitest';
import { basePath, footerGroups, headerNav, repoUrl } from './links.ts';
import { DOCS_LINKS, MARKETING_PAGES } from './pages.ts';

const to = (path: string) => `/clear-a11y/${path}`;
const repo = 'https://github.com/example/clear-a11y';

describe('shared header and footer links', () => {
  it('normalises the base path and the repository URL', () => {
    expect(basePath('/')).toBe('/');
    expect(basePath('/clear-a11y')).toBe('/clear-a11y/');
    expect(basePath('/clear-a11y/')).toBe('/clear-a11y/');
    expect(repoUrl(`${repo}/`)).toBe(repo);
    expect(repoUrl(undefined)).toBe('https://github.com/greenpioneersolutions/clear-a11y');
    expect(repoUrl('')).toBe('https://github.com/greenpioneersolutions/clear-a11y');
  });

  it('puts every marketing page, then the docs, in the header navigation', () => {
    expect(headerNav(to)).toEqual([
      ...MARKETING_PAGES.map((p) => ({ href: to(p.path), label: p.label })),
      { href: '/clear-a11y/docs/', label: DOCS_LINKS.home.label },
    ]);
  });

  it('links back to every marketing page from the footer', () => {
    const [website] = footerGroups(to, repo);
    expect(website?.title).toBe('Website');
    expect(website?.links.map((l) => l.href)).toEqual(MARKETING_PAGES.map((p) => to(p.path)));
  });

  it('gives each footer address one name and builds every link under the base path', () => {
    const links = footerGroups(to, repo).flatMap((g) => g.links);
    const names = new Map<string, string>();
    for (const l of links) {
      expect(names.get(l.href) ?? l.label, l.href).toBe(l.label);
      names.set(l.href, l.label);
      expect(l.href === repo || l.href.startsWith('/clear-a11y/'), l.href).toBe(true);
    }
    expect(links.at(-1)).toEqual({ href: repo, label: 'Clear A11Y on GitHub' });
  });
});
