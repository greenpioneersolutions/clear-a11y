import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { documentTitle, HOME, MARKETING_PAGES, marketingPage, SITE_PAGES } from './pages.ts';

const pagesDir = join(import.meta.dirname, '..', 'pages');

describe('website map', () => {
  it('has the home page at the root and the five marketing pages from ADR 0033', () => {
    expect(HOME.path).toBe('');
    expect(MARKETING_PAGES.map((p) => p.label)).toEqual([
      'Why it matters now',
      'How it works',
      'Vision',
      'What we believe',
      'Scan this page',
    ]);
  });

  it('gives every page its own path, link text and document title', () => {
    const unique = (values: string[]) => new Set(values).size === values.length;
    expect(unique(SITE_PAGES.map((p) => p.path))).toBe(true);
    expect(unique(SITE_PAGES.map((p) => p.label))).toBe(true);
    expect(unique(SITE_PAGES.map(documentTitle))).toBe(true);
  });

  it('writes paths relative to the base path, with a trailing slash', () => {
    for (const page of MARKETING_PAGES) {
      expect(page.path).toMatch(/^[a-z][a-z0-9-]*\/$/);
      expect(page.docs.path).toMatch(/^[a-z0-9][a-z0-9/-]*\/$/);
    }
  });

  it('has an Astro page file for every marketing page', () => {
    expect(existsSync(join(pagesDir, 'index.astro'))).toBe(true);
    for (const page of MARKETING_PAGES) {
      const name = page.path.slice(0, -1);
      const file = [`${name}.astro`, join(name, 'index.astro')].some((f) =>
        existsSync(join(pagesDir, f)),
      );
      expect(file, page.path).toBe(true);
    }
  });

  it('keeps summaries to plain sentences, with no placeholder text', () => {
    for (const page of MARKETING_PAGES) {
      expect(page.summary).not.toMatch(/lorem|ipsum|\bTODO\b|\bTBD\b/i);
      expect(page.summary.trim().endsWith('.')).toBe(true);
    }
  });

  it('puts the site name after the page title, once', () => {
    expect(documentTitle(marketingPage('vision/'))).toBe('Vision | Clear A11Y');
    expect(documentTitle(HOME)).toBe(HOME.title);
    expect(() => marketingPage('nope/')).toThrow(/No marketing page/);
  });
});
