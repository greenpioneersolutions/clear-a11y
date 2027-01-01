# @clear-a11y/docs

The Clear A11Y documentation site: getting started, guides, concepts, the generated rules, CLI and configuration references, the benchmark, and contributor guides. Built with [Astro Starlight](https://starlight.astro.build) into static HTML, deployed to GitHub Pages by `.github/workflows/docs.yml`. Private project (`type:app`, `scope:docs`, `publish:private`); never published to npm.

## Commands

```sh
pnpm nx run docs:generate          # write the generated pages into src/content/docs/
pnpm nx run docs:build             # generate + astro build -> apps/docs/dist
pnpm nx run docs:dev               # generate + astro dev (also: docs:serve)
pnpm nx run docs:preview           # serve the built site
pnpm nx run docs:test              # unit tests for the generators
pnpm nx run docs:test-integration  # scan the built site with Clear A11Y, check links, screenshots
pnpm nx run docs:readme-bench      # rewrite the README's BENCH block from bench-results/ (-- --check to compare)
```

Everything builds offline: no remote fonts, scripts, images or analytics, and the Pagefind search index is built locally.

## Where pages come from

`src/content/docs/` is generated and gitignored. Don't edit it; edit the source:

| Source                                                                                                                                                              | Becomes                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `content/**/*.md`                                                                                                                                                   | Hand-written pages. `{{benchmark}}` on its own line is replaced with the benchmark tables.                                |
| The files listed in `IMPORTED_DOCS` (`scripts/lib/routes.ts`): user guides in `docs/`, some app READMEs, `packages/mcp-tools/SKILL.md`, `CONTRIBUTING.md`, the ADRs | Imported pages. They stay next to the code they describe.                                                                 |
| `allRules()` from `@clear-a11y/runner` + `docs/rules/**`                                                                                                            | Rules reference (one page per rule, indexes by engine and by WCAG SC).                                                    |
| `RULE_MAP` from `@clear-a11y/repo`                                                                                                                                  | Repo lint rules table.                                                                                                    |
| `apps/cli/dist/cli-reference.json` (from `nx run cli:docs-json`)                                                                                                    | CLI reference. Read as a file, because apps may not import other apps.                                                    |
| `ConfigSchema` (core; each field's `.describe()` text), `RepoConfigSchema` (repo) + `scripts/config-descriptions.ts` (fallback descriptions)                        | Configuration reference.                                                                                                  |
| `bench-results/` (read by `scripts/lib/bench-files.ts`, numbers derived in `scripts/lib/bench-data.ts`)                                                             | Benchmark tables on "How coverage is measured", and `src/data/bench.json` (gitignored) for the pages that quote a number. |

The generator fails on drift: a rule without a doc page (or the reverse), a doc page whose tier or WCAG criteria differ from the code or that still has a `TODO`, an undocumented config option, a relative link to a file that doesn't exist, a benchmark file that is missing (`latest.json`) or lacks the fields we quote, or a benchmark number typed into a marketing page source (see [Benchmark numbers](#benchmark-numbers)). Relative links between published Markdown files become links between pages; links to other repository files point to GitHub.

## Configuration

| Variable        | Default                                               | Used for                                                  |
| --------------- | ----------------------------------------------------- | --------------------------------------------------------- |
| `DOCS_SITE`     | none                                                  | Absolute site URL (canonical links, sitemap).             |
| `DOCS_BASE`     | `/`                                                   | Base path, e.g. `/clear-a11y` for a GitHub Pages project. |
| `DOCS_REPO_URL` | `https://github.com/greenpioneersolutions/clear-a11y` | Links to repository files and the GitHub icon.            |
| `DOCS_REPO_REF` | `main`                                                | Git ref for links to repository files.                    |

The workflow sets them from `actions/configure-pages` and the repository it runs in, so forks deploy without changes.

## Website pages (marketing layout)

The site root is the website's home page; the docs live beside it at their usual addresses, and the docs home is `/docs/` (`content/docs/index.md`). The website's pages are plain Astro pages in `src/pages/`, not Starlight pages, so they have their own layout without Starlight's sidebar, search or header:

| Path                                | What                                                                                                                                                                                                                                                                         |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/site/pages.ts`                 | The site map: the home page and the marketing pages (path, link text, title, description, and the placeholder summary), plus the docs pages the header and footer link to. The header, the footer and the dogfood scan all read it.                                          |
| `src/layouts/MarketingLayout.astro` | The layout: a skip link, the brand header (site navigation, with a link to the docs), `<main>`, and the brand footer (the marketing pages, the main docs pages, the project). The theme follows the docs' theme picker, or the system setting.                               |
| `src/pages/index.astro`             | The home page (`/`).                                                                                                                                                                                                                                                         |
| `src/pages/<page>.astro`            | Why it matters now (`why-it-matters/`), How it works (`how-it-works/`), Vision (`vision/`), What we believe (`what-we-believe/`) and Scan this page (`scan-this-page/`). Each is a placeholder (`src/components/site/PlaceholderPage.astro`) until its own ticket writes it. |
| `src/components/SocialIcons.astro`  | Starlight override: a "Website" link back to the home page, beside the GitHub link in the docs header and mobile menu.                                                                                                                                                       |
| `src/components/SiteTitle.astro`    | Starlight override: the brand mark beside the site name, a link to the home page.                                                                                                                                                                                            |
| `src/components/Footer.astro`       | Starlight override: Starlight's footer, then the website's brand footer (the same component and links as the marketing layout), kept out of the search index.                                                                                                                |
| `src/site/links.ts`                 | The header and footer links, built once for the marketing layout and the docs footer, so they match everywhere.                                                                                                                                                              |

To add a marketing page: add it to `MARKETING_PAGES` in `src/site/pages.ts`, create `src/pages/<path>.astro` that wraps its content in `MarketingLayout`, and build it from the brand components. The header, footer and dogfood scan pick it up from the list. Build links with `import.meta.env.BASE_URL` so they work under `/` and under a GitHub Pages base such as `/clear-a11y/`. ADR 0033 lists the marketing pages; a new one needs an amendment there.

Until the exact-match check of [ADR 0033](../../docs/adr/0033-website-demo-target.md) exists (#225), marketing pages are held to the docs standard: zero findings of any tier.

## Brand tokens and components

The website's look (#215) lives in two folders, used by the marketing pages and the design-system page:

| Path                          | What                                                                                                                                                                                                                                                                                                                    |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/styles/brand/tokens.css` | The tokens, as CSS custom properties (`--ca-color-*`, `--ca-text-*`, `--ca-space-*`, `--ca-radius-*`, `--ca-focus-*`). Colours have a light and a dark value; they follow `data-theme` on `<html>`, and `data-ca-theme="light"` or `"dark"` pins a subtree. The finding-tier colours mean those tiers and nothing else. |
| `src/styles/brand/tokens.ts`  | The same values as data, with every colour pair the components draw. `tokens.test.ts` checks the two files match and that every pair has a contrast ratio of at least 4.5:1 (text) or 3:1 (marks, control edges, focus ring) in both themes.                                                                            |
| `src/styles/brand/index.css`  | The self-hosted typeface (Figtree, from `@fontsource-variable/figtree`), the tokens and base styles for `.ca` surfaces. Brand components import it, and the Starlight config loads it first in `customCss`, so every page has it.                                                                                       |
| `src/components/brand/`       | Astro components: `Hero`, `Band`, `Figure`, `Stat`, `BenchNumber`, `Card`, `TierBadge`, `ButtonLink`, `Nav`, `Header`, `Footer`, `DisclosureLine`, `DisclosureNote`, `EssayLayout`, the `BrandMark` (SVG) and the `FocusPath` illustration.                                                                             |

The Starlight docs use the same look (#217): the top of `src/styles/custom.css` maps Starlight's colour and font variables onto the tokens, in both themes, with a table of which token each Starlight colour takes. Every colour there is a token, so every pair it draws is one `tokens.test.ts` checks. Starlight's tip, caution and danger asides keep Starlight's colours: the tier colours mean the finding tiers and nothing else.

`src/pages/contributing/design-system.astro` shows every token and component live in both themes, at `/contributing/design-system/`. It is on the dogfood list, so it must keep zero findings of any tier.

## Accessibility

The site must pass Clear A11Y with zero findings on the dogfood pages (`test/dogfood.integration.test.ts`). Theme overrides that fix findings are in `src/styles/custom.css` and the `head` script in `astro.config.mjs`, each with the rule it fixes.

## Benchmark numbers

Every benchmark number the site or the README quotes comes from the committed `bench-results/`, through one reader (`scripts/lib/bench-files.ts`):

- `docs:generate` writes `src/data/bench.json`: one entry per run (seeded fixtures, the run axe-core only was compared with, axe-core only, the first axe-core scan, the AI layer on the mock provider, the repo and PDF layers, the external baseline and its axe-core-only run, and each external source). Each entry has the recall and precision of `violation` with their display text, the noise, the run date and the file the numbers come from. Optional files that don't exist are left out; a file that exists but lacks the fields we quote fails the build.
- `docs:readme-bench` writes the README's `<!-- BENCH:START -->` block from the same data (formatted with Prettier). Run it only in a benchmark refresh PR (see CONTRIBUTING.md). `-- --check` exits 1 when the block doesn't match `bench-results/`.
- The coverage page's tables (`scripts/lib/bench.ts`) use the same percentage formatter, so a figure reads the same on the coverage page, in the README and on the website ("100% (235/235)", not "100.0%").
- Marketing pages show a benchmark number only with `<BenchNumber metric="<run>.<field>" />` (`src/components/brand/BenchNumber.astro`; metrics in `src/site/bench.ts`, for example `seeded.recall`, `external.recall`, `seeded.precision`, `seeded.pages`). It renders the number with the date of its run and a link to "How coverage is measured"; `variant="stat"` renders it as a `Stat` block. A metric the data doesn't have (an unknown name, the PDF layer when veraPDF wasn't installed, a precision with no `violation` findings) fails the build.
- `docs:generate` fails when a marketing page source (`src/pages/` except `contributing/`, `src/components/brand/`, `src/components/site/`, `src/layouts/`, `src/site/`) holds a number that looks like a benchmark result: any percentage, any ratio such as `708/718`, a whole number in the same sentence as a benchmark word (recall, issues, barriers, found…), or a `<Stat>` with a number and a benchmark label (`scripts/lib/bench-guard.ts`, tested in `bench-guard.test.ts`). A number that matches but isn't a benchmark result, such as the 80% recall goal, goes in `ALLOWED_NUMBERS` in that file with the reason; an allowance that no longer matches fails the build too.
