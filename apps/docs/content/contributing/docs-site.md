---
title: Docs site
description: How this site is built, which pages are generated, and how it tests itself with Clear A11Y.
---

This site lives in `apps/docs` and is built with [Astro Starlight](https://starlight.astro.build): static HTML, a skip link, landmarks, keyboard-friendly navigation, light and dark themes, and an offline search index built with Pagefind. It loads no remote fonts, scripts, images or analytics.

## Commands

```sh
pnpm nx run docs:generate   # write the generated pages
pnpm nx run docs:build      # generate, then build the static site into apps/docs/dist
pnpm nx run docs:dev        # generate, then start a local dev server
pnpm nx run docs:preview    # serve the built site
pnpm nx run docs:test-integration   # scan the built site with Clear A11Y and check every link
```

## Where pages come from

Everything in `apps/docs/src/content/docs/` is generated (and gitignored). `nx run docs:generate` writes it before every build from:

| Source                                                                                                                                                                  | Pages                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/docs/content/**`                                                                                                                                                  | Hand-written pages: the docs home (`/docs/`), getting started, CLI guide, concepts, blog posts, these contributor guides.                     |
| The files listed in `scripts/lib/routes.ts` (`IMPORTED_DOCS`): the user guides in `docs/`, some app READMEs, `packages/mcp-tools/SKILL.md`, `CONTRIBUTING.md`, the ADRs | Guides and reference pages that live next to the code they describe. The site imports them, so there is one copy of each.                     |
| Rule metadata from `@clear-a11y/runner` + `docs/rules/**`                                                                                                               | The [rules reference](/reference/rules/): one page per rule, plus indexes by engine and by WCAG success criterion.                            |
| `packages/repo` rule mapping                                                                                                                                            | [Repo lint rules](/reference/rules/repo/lint-rules/).                                                                                         |
| `apps/cli/dist/cli-reference.json`                                                                                                                                      | The [CLI reference](/reference/cli/). The CLI writes this file about itself (`nx run cli:docs-json`), because one app may not import another. |
| Config schemas in `@clear-a11y/core` and `@clear-a11y/repo`                                                                                                             | The [configuration reference](/reference/configuration/). Descriptions live in `apps/docs/scripts/config-descriptions.ts`.                    |
| `bench-results/*.json`                                                                                                                                                  | The tables on [How coverage is measured](/concepts/coverage/), and every benchmark number on the website's pages.                             |

To change a guide, edit its source file, not the generated copy. Relative links between source files become links between pages; links to other files in the repository become links to GitHub.

## The website's pages

The site root is the website's home page, not a docs page. The website's pages are plain Astro pages in `apps/docs/src/pages/`, beside the Starlight docs, with their own marketing layout: no sidebar, search or docs header. Every docs address is unchanged, and the docs home is [/docs/](/docs/).

- **The site map** is `apps/docs/src/site/pages.ts`: the home page and the marketing pages (Why it matters now, How it works, Vision, What we believe and Scan this page), with their paths, link text, titles and descriptions, and the docs pages the header and footer link to.
- **The layout** is `apps/docs/src/layouts/MarketingLayout.astro`: a skip link, the brand header with the site navigation and a link to the docs, the page in `<main>`, and the brand footer with links to the marketing pages, the main docs pages and the project. It follows the theme you picked in the docs, or your system setting.
- **The docs link back.** A "Website" link sits beside the GitHub link in the docs header (in the menu on small screens), the site title (the brand mark and name) goes to the home page, and every docs page ends with the website's footer: the marketing pages, the main docs pages and the project. The header and footer links are built once, in `apps/docs/src/site/links.ts`, for the marketing layout and the docs alike.
- **To add a page,** add it to `MARKETING_PAGES`, create `apps/docs/src/pages/<path>.astro` wrapped in `MarketingLayout`, and build it from the brand components below. The navigation and the dogfood scan pick it up from the list. Build links from `import.meta.env.BASE_URL`, so they work on GitHub Pages under `/clear-a11y/`. The marketing pages are listed in [ADR 0033](/architecture/adr/0033-website-demo-target/), so a new one needs an amendment there.

- **Essays** in What we believe are listed in `ESSAYS` in the same file, each with its date, author and topics. Create `apps/docs/src/pages/what-we-believe/<slug>.astro` wrapped in `MarketingLayout` and `EssayLayout`; the index page, the RSS feed (`/what-we-believe/rss.xml`) and the dogfood scan pick it up from the list. Essays aren't marketing pages under ADR 0033: they carry no planted problems and keep zero findings, like the docs.

## Brand tokens and components

The website's pages and the docs share one look, defined once in `apps/docs`:

- **Tokens** are CSS custom properties in `apps/docs/src/styles/brand/tokens.css`: colours (light and dark), the type scale, spacing, radius and the focus ring. `tokens.ts` holds the same values for tests, and `tokens.test.ts` checks every text, mark and focus-ring pair for contrast in both themes. The finding-tier colours (violation red, likely amber, needs-review teal, resolved green) mean those tiers and nothing else; focus blue is the brand, links and the focus ring.
- **Components** are Astro components in `apps/docs/src/components/brand/`: hero, band, figure, stat, card, tier badge, button link, nav, header, footer, disclosure line, disclosure note, essay layout, the brand mark and the focus path. Each imports the tokens and the self-hosted typeface (Figtree).
- **The docs use the same look.** `apps/docs/src/styles/custom.css` maps Starlight's colours and fonts onto the tokens (Figtree for text, ink text, focus-blue links and accents, surface code blocks and search dialog), in both themes, and gives everything focusable the brand's focus ring. The sidebar marks the current page with a focus-blue bar and the heavy weight, not colour alone. Starlight's tip, caution and danger asides keep Starlight's own colours, because the brand's red, amber, teal and green mean the finding tiers and nothing else; notes are focus blue. To change a colour, change the token, not the mapping.
- The [design system](/contributing/design-system/) page shows all of them live, in both themes. It is on the dogfood list, so like every docs page it must have zero findings.

## Benchmark numbers on the website

The website never types a benchmark number. `<BenchNumber metric="seeded.recall" />` (in `apps/docs/src/components/brand/BenchNumber.astro`) reads the committed `bench-results/` at build time, through the same reader as the tables on [How coverage is measured](/concepts/coverage/) and the README's benchmark block, and shows the number with the date of its run and a link to the coverage page. `variant="stat"` shows it as a large stat with a label. The metrics are listed in `apps/docs/src/site/bench.ts`.

`docs:generate` fails the build when a marketing page's source holds a number that looks like a benchmark result: a percentage, a ratio such as 708/718, or a whole number in the same sentence as words like recall, issues or found. A number that isn't a benchmark result, such as the 80% recall goal, is listed in `ALLOWED_NUMBERS` in `apps/docs/scripts/lib/bench-guard.ts` with the reason.

## Writing for the website

The website speaks for the project, to people who may know nothing about accessibility yet. Everything on it follows these rules:

- **Benchmark numbers come from the data.** Use `<BenchNumber>`, never a typed number (see above).
- **Every public statistic carries its source and a date:** a link to the source, and the date it was published or checked. Say "about" for estimates. Laws and compliance dates change, so check them again whenever a page that quotes them is edited.
- **Never claim that a site is "WCAG compliant", "passes WCAG" or "conforms".** Automated testing finds part of what a full audit finds, ours included.
- **Essays need a maintainer's approval**, because they are the project's public voice. Say so in the pull request, and don't merge an essay until a maintainer has read it.
- **Write plainly,** for someone new to accessibility, and never leave a reader with fear and no next step.

## Drift checks

`docs:generate` fails when:

- a rule has no `docs/rules/<engine>/<rule>.md`, or a doc page names a rule that doesn't exist;
- a doc page's tier differs from the rule's, misses one of its WCAG criteria, or still contains `TODO`;
- a config option has no description, or a description has no option;
- a relative link points to a file that doesn't exist;
- a benchmark file is missing (`latest.json`) or lacks the fields we quote;
- a marketing page's source types a benchmark number instead of using `<BenchNumber>`.

## Practice what we test

`docs:test-integration` serves the built site and scans a representative set of pages (the website's home page and marketing pages, the docs home, getting started, the CLI guide and reference, a rule page, the rules indexes, the coverage page, the Top 25 WCAG failures post, the design system and the open search dialog) with every engine at desktop and mobile sizes. It fails on any finding, of any tier. It also checks every internal link and anchor in the built site and makes sure no page requests anything from another origin.

The website's marketing pages (the home page, Why it matters now, How it works, Vision, What we believe and Scan this page) are the one exception to "any finding fails" ([ADR 0033](/architecture/adr/0033-website-demo-target/)). They carry a few disclosed, planted problems as a live demo, and their scan must match a committed list of expected findings exactly: an unlisted finding fails, and so does a listed one that is no longer found. The link, origin, script error and 320 px checks apply to them unchanged. Every other page on this site stays at zero findings of any tier.

### Planted problems on the marketing pages

The list lives in `apps/docs/src/site/planted.ts`:

- `DEMO_PAGES` names the marketing pages, the only pages allowed any finding. It must match the site map in `src/site/pages.ts`, and adding a page to it means amending ADR 0033.
- `PLANTED` has one entry per planted problem: its page, the WCAG criteria it fails, its rank in the [Top 25 WCAG failures](/blog/top-25-wcag-failures/), what is wrong and why it is there, whether Clear A11Y finds it, and the findings it produces (rule, tier and target selector). [Scan this page](/scan-this-page/) is built from the same list, and every page with a planted problem shows the disclosure line.

The dogfood test scans each marketing page at 1280 and 320 CSS px and compares its findings, as `tier ruleId selector`, with the list. It fails on:

- **`unexpected`**: a finding nobody planted. Fix the page. Never add an entry just to make CI pass.
- **`missing`**: a listed finding that wasn't produced, or was produced at another tier. Either the plant was removed or changed, or a detection change stopped finding it.
- **`nowFound`**: a problem listed as not found (`found: false`) is now found. Detection caught up: set `found: true` and list its findings.

To add, change or remove a planted problem:

1. Pick a common failure from the Top 25. It must stay _imperfect, never unusable_: every piece of content, link and control stays reachable and understandable by keyboard and screen reader. It can make something harder; it can't hide content, trap focus, or remove the only way to do something.
2. Mark the element in the page: give it `id="planted-<id>"` and `data-planted="<id>"`, with a comment that names the entry. On a `Band` heading, pass `planted="<id>"`. The id keeps the finding's selector stable.
3. Add or change its entry in `PLANTED`, with the reason. Build the site and scan the page locally (`node apps/cli/dist/main.js scan <url> --viewport desktop,reflow --color-scheme light,dark`) to see which findings it really produces, and list each of them.
4. Say so in the pull request: a change to the planted problems is reviewed like any other change.

A detection change that alters a marketing-page finding (a new rule, a changed tier, a fixed false negative) updates `PLANTED` in the same pull request. That is intended: it makes the change visible.

## Deploying

`.github/workflows/dogfood.yml` builds the site and runs the scan on every pull request (together with the HTML report, desktop renderer and extension side panel scans), and `.github/workflows/docs.yml` builds, scans and deploys it to GitHub Pages from `main`. Forks work without changes: the site URL and base path come from the Pages configuration of the repository the workflow runs in (`DOCS_SITE`, `DOCS_BASE` and `DOCS_REPO_URL`).
