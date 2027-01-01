/**
 * The RSS feed of What we believe (#223), at /what-we-believe/rss.xml. Built by hand from ESSAYS
 * (src/site/essays.ts), so the site needs no feed dependency. Links are absolute: the site URL comes
 * from DOCS_SITE (astro.config.mjs) and falls back to the project's GitHub Pages address.
 */
import type { APIRoute } from 'astro';
import { essaysRss } from '../../site/essays.ts';
import { ESSAYS, marketingPage } from '../../site/pages.ts';

const FALLBACK_SITE = 'https://greenpioneersolutions.github.io';

export const GET: APIRoute = ({ site }) => {
  const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
  const origin = (site ?? new URL(FALLBACK_SITE)).origin;
  const url = (path: string) => new URL(`${base}${path}`, origin).href;
  const section = marketingPage('what-we-believe/');
  const body = essaysRss(
    {
      title: 'Clear A11Y: What we believe',
      description: section.description,
      link: url(section.path),
      self: url(`${section.path}rss.xml`),
      url,
    },
    ESSAYS,
  );
  return new Response(body, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
};
