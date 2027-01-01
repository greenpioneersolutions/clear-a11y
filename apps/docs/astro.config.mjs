// @ts-check
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';

/**
 * Site URL and base path come from the environment so forks deploy without edits:
 * docs.yml sets them from actions/configure-pages (e.g. https://<owner>.github.io + /clear-a11y).
 * Locally the site is served from "/". Links inside pages get the base at generation time
 * (scripts/generate.ts reads the same DOCS_BASE).
 */
const site = process.env.DOCS_SITE || undefined;
const base = process.env.DOCS_BASE || '/';
const repoUrl = (
  process.env.DOCS_REPO_URL || 'https://github.com/greenpioneersolutions/clear-a11y'
).replace(/\/$/, '');

export default defineConfig({
  site,
  base,
  trailingSlash: 'always',
  outDir: './dist',
  integrations: [
    starlight({
      title: 'Clear A11Y',
      description:
        'Open-source accessibility testing that works like a human accessibility expert, not just a rules scanner.',
      favicon: '/favicon.svg',
      // The brand (#215, #217): the self-hosted typeface and the tokens first, then custom.css,
      // which maps Starlight's colours and fonts onto the tokens and holds the fixes found by
      // scanning this site.
      customCss: ['./src/styles/brand/index.css', './src/styles/custom.css'],
      // Footer: keeps the GitHub link and theme picker on narrow pages without a sidebar (1.4.10),
      // then the website's brand footer with links to the marketing pages (#217).
      // SiteTitle: the brand mark beside the site name, a link to the website's home page.
      // SocialIcons: adds a "Website" link back to the marketing pages (src/pages/, #216) beside
      // the GitHub link, in the header and in the mobile menu.
      components: {
        Footer: './src/components/Footer.astro',
        SiteTitle: './src/components/SiteTitle.astro',
        SocialIcons: './src/components/SocialIcons.astro',
      },
      social: [{ icon: 'github', label: 'Clear A11Y on GitHub', href: repoUrl }],
      head: [
        {
          // keyboard/focus-obscured (WCAG 2.4.11): on small screens the open "On this page" menu
          // stayed open while Tab moved on into the page, covering the focused element. Close it
          // when focus leaves it, like a menu.
          tag: 'script',
          content:
            "document.addEventListener('focusin',function(e){var d=document.getElementById('starlight__mobile-toc');if(d&&d.open&&!d.contains(e.target))d.open=false;});",
        },
      ],
      lastUpdated: false,
      pagination: true,
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
      sidebar: [
        // The docs home is /docs/: the site root is the website's home page (src/pages/index.astro).
        {
          label: 'Start here',
          items: [{ label: 'Docs home', slug: 'docs' }, 'getting-started', 'guides/cli'],
        },
        {
          label: 'Guides',
          items: [
            'guides/repo-scanning',
            'guides/flows',
            'guides/github-action',
            'guides/playwright',
            'guides/extension',
            'guides/pdf',
            'guides/ocr',
            'guides/native',
            'guides/mcp',
            'guides/copilot',
            'guides/mcp-skill',
            'guides/providers',
            'guides/reports',
            'guides/retest',
            'guides/coverage-map',
            'guides/review',
            'guides/tickets',
            'guides/fixes',
            'guides/audit-import',
            'guides/personas',
            'guides/self-hosting',
            'guides/containers',
            'guides/desktop',
          ],
        },
        {
          label: 'Concepts',
          items: [
            'concepts/architecture',
            'concepts/coverage',
            'concepts/benchmark-external',
            'concepts/faq',
          ],
        },
        {
          label: 'Blog',
          items: [{ label: 'Top 25 WCAG failures', slug: 'blog/top-25-wcag-failures' }],
        },
        {
          label: 'Reference',
          items: [
            'reference/cli',
            'reference/configuration',
            'guides/mcp-server',
            'guides/server-api',
            // Individual rule pages are linked from these indexes rather than listed in the
            // sidebar: ~50 links (and nested collapsible groups) on every page would bury the
            // navigation.
            'reference/rules',
            'reference/rules/by-wcag',
            'reference/rules/repo/lint-rules',
          ],
        },
        {
          label: 'Contributing',
          items: [
            'contributing',
            'contributing/add-a-rule',
            'contributing/add-an-engine',
            'contributing/fixtures-and-benchmark',
            'contributing/release-process',
            'contributing/docs-site',
            // A custom page (src/pages/contributing/design-system.astro). Starlight adds the base.
            { label: 'Design system', link: '/contributing/design-system/' },
            'roadmap',
          ],
        },
        {
          label: 'Architecture decisions',
          items: [
            'architecture/adr',
            'architecture/adr/0001-architecture',
            'architecture/adr/0002-nx-workspace',
            'architecture/adr/0003-engine-pass-records',
            'architecture/adr/0004-run-analytics',
            'architecture/adr/0005-overlapping-rules',
            'architecture/adr/0006-run-diff',
            'architecture/adr/0007-watch-mode',
            'architecture/adr/0008-finding-linked-knowledge',
            'architecture/adr/0009-voice-control-engine',
            'architecture/adr/0010-scheduled-scans',
            'architecture/adr/0011-remote-mcp',
            'architecture/adr/0012-browser-egress-guard',
            'architecture/adr/0013-virtual-screen-reader',
            'architecture/adr/0014-apg-slider-radio-tree',
            'architecture/adr/0015-real-screen-reader-confirmation',
            'architecture/adr/0016-retest-status-model',
            'architecture/adr/0017-ai-set-judges',
            'architecture/adr/0018-engine-observations',
            'architecture/adr/0019-human-verdict-layer',
            'architecture/adr/0020-ai-recommendations',
            'architecture/adr/0021-playwright-fixture',
            'architecture/adr/0022-ticket-export',
            'architecture/adr/0023-pdf-checks-verapdf',
            'architecture/adr/0024-external-benchmark',
            'architecture/adr/0025-fix-pull-requests',
            'architecture/adr/0026-run-analytics-v2',
            'architecture/adr/0027-chrome-extension',
            'architecture/adr/0028-native-app-scanning',
            'architecture/adr/0029-container-runtimes',
            'architecture/adr/0030-cli-providers',
            'architecture/adr/0033-website-demo-target',
            'architecture/github-action',
          ],
        },
      ],
    }),
  ],
});
