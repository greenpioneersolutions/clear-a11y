# fixtures

Seeded-barrier pages, correct-pattern pages and the expected findings the benchmark scores against. Private project (`fixtures`), never published.

```
site/<area>/<page>.html        A page with one seeded barrier (or a correct pattern: ok.html)
expected/<area>/<page>.json    What a human auditor would log for that page
expected-pdf/<name>.json       What a human auditor would log for each fixture PDF (site/pdf/*.pdf)
expected-flash/<area>/<page>.json  The opt-in flash check's pages (`visual.flash`), scored in their own benchmark section
expected-ocr/ocr/<page>.json   Expected findings of the opt-in OCR engine on site/ocr/ pages (scored on their own)
native/app/                    Expo (React Native) app with one seeded native barrier per screen (not in the workspace)
native/recorded/<platform>/<screen>/
                               Recorded captures of the app's screens, scored by the native benchmark
expected-native/<screen>.json  What a human auditor would log on each app screen
repos/                         Sample repositories for repo scanning
scripts/build-pdfs.mjs         Builds the fixture PDFs (no dependencies, our own font)
scripts/build-ocr-images.mjs   Draws the PNGs of the OCR pages (site/_assets/ocr/) in Playwright's Chromium
personas.json                  Persona tasks the benchmark runs on site/persona/* (see docs/personas.md)
flows/<name>.flow.json         Recorded flows over fixture pages (see docs/flows.md), replayed by the runner's flow tests
playwright-example/            A Playwright project using @clear-a11y/playwright (own Nx project, not benchmarked)
external/<source>/             Test pages written by others, vendored with their licenses (ADR 0024)
expected/external/<source>.json  Expected findings built from each outside source's own issue list
suites/<id>.json               Criterion suites: seeded and correct-pattern pages scored on one criterion, tool by tool (docs/benchmark-non-text-contrast.md)
```

The seeded suite (`site/` + `expected/`) and the external suite (`external/` + `expected/external/`) are scored separately and never mixed. See [external/README.md](external/README.md).

## Expected findings format

```json
{
  "page": "keyboard/focus-order-backward.html",
  "title": "Shipping form: focus order jumps backward",
  "correctPattern": false,
  "issues": [
    {
      "id": "keyboard/focus-order-backward#1",
      "wcag": ["2.4.3"],
      "selector": "#last-name | #country",
      "layer": "keyboard",
      "description": "Tab goes First name, Country, then back up to Last name."
    }
  ]
}
```

- `id`: the page path without `.html`, then `#` and a number (`keyboard/focus-order-backward#1`), even when the issue is about another rule. Ids are unique across every expected file (seeded pages, PDFs, native screens, sample repos and the external suites); `src/expected-ids.test.ts` fails on a duplicate, so give a copied entry its new page's id.
- `wcag`: every SC the barrier fails. A finding that cites any of them can match. Recall by SC counts the issue under each listed SC, and as matched under an SC only when a matching finding cites that SC (overall recall counts it once), so list only criteria the barrier really fails.
- `selector`: alternatives are separated by `|`. A finding matches when its selector equals or contains one of them (or vice versa). `*` matches any element.
- `layer`: the engine layer we expect to catch it: `static`, `keyboard`, `states`, `visual`, `at`, `widgets`, `ai`, `persona`, `repo`.
- Correct-pattern pages have `"correctPattern": true` and no issues. Any finding on them is noise.
- The benchmark scans every page with the default config. A barrier that only an opt-in setting finds (for example `visual/target-size-phone-toolbar.html`, found with `visual.targetSizeNarrow`) has no expected file, so it isn't a guaranteed miss. It is listed in `NOT_SCORED` in `src/fixtures.test.ts` and covered by its engine's integration test. `visual/contrast-dark-scheme.html` fails only in its dark palette, found with `colorSchemes: ["light", "dark"]`: it is covered by the runner's integration test (`packages/runner/test/color-scheme.integration.test.ts`), which runs the dark pass, and its correct pattern is scored.
- `visual/flash-threshold.html` is found only with `visual.flash` (SC 2.3.1), so it is in `NOT_SCORED` too. Its benchmark section ("Flash layer") scans the pages in `expected-flash/` with `visual.flash` on and only engine-visual; its correct pattern (`visual/flash-threshold-ok.html`) is scored there and in the site benchmark.
- **Warning: `visual/flash-threshold.html` flashes when opened.** A grey 176 x 176 px square flashes four times a second for three seconds after the page loads. It is kept as small, soft (grey, no red, a change just over the threshold) and short as the check allows, and it doesn't flash when your system asks for reduced motion. Don't open it if you are sensitive to flashing light. `wcag/2-3-1-three-flashes.html` flashes only after its button is pressed (see below).

A finding counts toward recall when it is on the same page, shares a success criterion and matches the selector. A `violation` finding that matches no expected issue is a false positive.

**Page sets.** Pages in a folder inside an area (`at/page-title-duplicate/*.html`, `wcag/3-2-3-consistent-navigation/*.html`) form a small site. The benchmark scans every page on its own, then runs the checks that compare pages (shared titles, one question per shared title, blocks of links repeated across pages) on each set as if it were one scan, in file-name order. A finding about the set lands on its first page in that order, so log the issue there and mark the set's other pages `correctPattern`. The consistency checks (3.2.3, 3.2.4, 3.2.6) are the exception: their finding lands on the page that differs from the others (on a tie, the later page), so log the issue on that page (`wcag/3-2-3-consistent-navigation/products.html`), or on every page when the barrier is on all of them (`at/repeated-control-unnamed/`). The 2.4.5 Multiple Ways question (`at/multiple-ways-missing`) lands on the set's page closest to the site root (`index.html` before `delivery.html`), needs at least 3 pages that link to each other, and leaves out checkout and other process-step pages (`wcag/3-3-4-error-prevention-ok/`). The form journey checks (`states/redundant-entry`, 3.3.7; `states/error-prevention-missing`, 3.3.4) join a page only to the page one of its forms submits to (its `action`, or a link inside the form): the 3.3.7 question lands on the later page that asks again (`wcag/3-3-7-redundant-entry/billing.html`), the 3.3.4 question on the page whose form commits (`wcag/3-3-4-error-prevention/checkout.html`) or deletes stored data (`wcag/3-3-4-data-deletion/account.html`). Per-page findings that the comparison raises or settles stay on their own page: `keyboard/skip-link-missing-repeated/` logs the repeated menu on every page, and in `keyboard/skip-link-missing-one-off-ok/` the landing page's question is settled because its block is on no other page of the set.

## WCAG 2.2 A/AA area (`site/wcag/`)

One barrier page and one correct-pattern page per WCAG 2.2 Level A/AA success criterion that the engine-specific areas don't already cover, so the benchmark reports recall across the whole standard and not only where we have detections. Pages are named after the criterion: `wcag/2-4-2-page-titled.html` and `wcag/2-4-2-page-titled-ok.html`.

- Each barrier page contains **one** seeded barrier, written from a human auditor's point of view: the expected issue's first SC is the criterion, the selector is the element an auditor would point at, and `layer` is the layer that _should_ catch it, whether or not it does today. Judgment-only criteria (1.3.3, 1.4.5, 2.4.6, 3.1.2, 3.3.3) are `ai`; criteria that need several pages or a whole flow were `persona`; the runner's site passes now catch them deterministically, so their sets use the layer of the rule family (`at` for 2.4.5, 3.2.3, 3.2.4 and 3.2.6; `states` for 3.3.4 and 3.3.7). Every other engine must stay silent on a barrier page except for that issue, and silent on every `-ok` page.
- Criteria that need a set of pages live in a folder: `wcag/<slug>/` (the barrier set) and `wcag/<slug>-ok/` (the correct set). The issue is on the page where an auditor would log it (for 3.2.3, the page whose navigation differs); the other pages of a barrier set are clean on their own and marked `correctPattern`.
- Media is offline and tiny: `_assets/media/` holds placeholder `.mp3`/`.mp4` files that don't play (the markup is what the checks read) and real WebVTT tracks, plus `composting-transcript.html`, a linked transcript page for engine-at's comparison of the text next to a player with the media's own words. The live-stream pages make a `MediaStream` from a canvas, so no network is needed.
- `wcag/2-3-1-three-flashes.html` flashes only after its button is pressed. Don't press it if you are sensitive to flashing light.
- `wcag/2-4-2-page-titled.html` has no `<title>` on purpose; the fixtures test exempts it, like `static/missing-lang.html` for `lang`.
- `wcag/ok.html` is an index of the area.

The coverage table (SC, fixture, which engine and rule catches it, or which layer should) is in `docs/decisions-pending/W7c1.md` until it is merged into the docs. Criteria owned by other areas (3.2.1, 3.2.2, 2.2.2, 1.3.4 and everything the engine areas already seed) are not repeated here.

## Retest area (`site/retest/`)

`before.html` and `after.html` are the same wishlist page before and after the fixes; `ok.html` is the correct pattern. The retest integration tests serve `before.html`, scan it, swap in `after.html` at the same URL and retest, which covers every retest status (see [docs/retest.md](../docs/retest.md)). Both pages are also benchmark pages: `after.html` expects the remaining issues, including `#notify` (a `role="button"` that Enter and Space don't activate), which no engine catches yet; retest's fix checks do.

## Recorded flow area (`site/flow/`, `flows/`)

`flows/shop-checkout.flow.json` is a recorded flow ([docs/flows.md](../docs/flows.md)) over the book shop pages in `site/flow/`: sign in (`shop-sign-in.html`, correct pattern), the basket (`shop-basket.html`, one seeded barrier: a "Check out" link with no focus outline, which the keyboard engine finds at the flow step on a replay of the flow) and checkout (`shop-checkout.html`, one seeded barrier and a "Place order" button the state explorer must never press). Its values are `${env:CLEAR_A11Y_FLOW_SHOP_USER}` and `${env:CLEAR_A11Y_FLOW_SHOP_PASSWORD}`: any non-empty made-up values sign in, and the page never shows them. The runner's `flow.integration.test.ts` sets them and points the flow's `start` at its own fixture server. The pages are benchmark pages on their own too. To try it by hand with `pnpm nx run fixtures:serve`:

```sh
CLEAR_A11Y_FLOW_SHOP_USER=reader@example.test CLEAR_A11Y_FLOW_SHOP_PASSWORD=made-up \
  node apps/cli/dist/main.js scan http://127.0.0.1:4173/flow/ok.html --flow fixtures/flows/shop-checkout.flow.json
```

`flows/library-loans.flow.json` and `flows/library-loans-ok.flow.json` check text spacing (1.4.12) at a signed-in step (#212). Both sign in on `library-sign-in.html` (correct pattern). The first scans `library-loans.html` (one seeded barrier: a due date in a fixed-height box, cut off under the WCAG spacing, which engine-visual finds at the flow step on a replay of the flow). The second follows the "Renewal details" link and scans `library-renewal.html` (the correct pattern: the same box with a minimum height). Their values are `${env:CLEAR_A11Y_FLOW_LIBRARY_USER}` and `${env:CLEAR_A11Y_FLOW_LIBRARY_PASSWORD}`, set the same way.

`flows/permit-renewal.flow.json` and `flows/permit-renewal-ok.flow.json` are the fixture flows of the text spacing journey check ([ADR 0035, Amendment 6](../docs/adr/0035-recorded-flow-format.md); rule `visual/text-spacing-step-blocked`). Both sign in (`permit-sign-in.html`, correct pattern), type a vehicle registration, press "Continue" and scan the review page (`permit-review.html`, correct pattern). In the seeded flow the Continue step is on `permit-details.html`, where a positioned note grows over the link under WCAG text spacing, so the journey replayed with the spacing fails at that step while the control replay without it passes. The correct-pattern flow goes on to `permit-details-ok.html`, where the note is in the flow. Their values are `${env:CLEAR_A11Y_FLOW_PERMIT_USER}`, `${env:CLEAR_A11Y_FLOW_PERMIT_PASSWORD}` and `${env:CLEAR_A11Y_FLOW_PERMIT_VEHICLE}`. The check needs a raised `flows.maxReplaysPerScan` and the benchmark has no per-page config, so the runner's `text-spacing-journey.integration.test.ts` checks it; on its own, `permit-details.html` is a benchmark page whose barrier engine-visual finds (`visual/text-spacing-control-lost`).

## Sample repos (`repos/`)

Each `repos/<name>/` is a tiny source tree (never installed or built, no `node_modules`) with seeded source-level barriers and correct-pattern files, plus `repos/<name>/expected.json`:

```json
{
  "repo": "react-sample",
  "title": "React + TypeScript shop with seeded source-level barriers",
  "correctFiles": ["src/components/ProductCardOk.tsx"],
  "issues": [
    {
      "id": "react-sample#product-image-no-alt",
      "file": "src/components/ProductCard.tsx",
      "line": 14,
      "rule": "jsx-a11y/alt-text",
      "wcag": ["1.1.1"],
      "layer": "repo",
      "description": "Product image has no alt attribute."
    }
  ]
}
```

A repo finding matches an issue when it is in the same `file`, within ±2 lines of `line`, and shares a success criterion. Any finding in a `correctFiles` entry is noise. Prettier, ESLint and Nx project inference skip `fixtures/repos/` so line numbers never shift and sample `package.json`/`tsconfig.json`/`eslint.config.js` files never become workspace projects. `react-sample/eslint.config.js` throws when executed on purpose: it proves the scanner never loads a repo's config.

Repos with Storybook stories also list **story issues**, scored by the runtime layer: `"story": "<story id>"` and `"selector"` instead of `file`/`line`, matched like site issues on that story's page; `correctStories` lists stories where any finding is noise.

| Repo                    | What it is for                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `react-sample`          | Static lint of React + TypeScript (jsx-a11y).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `vue-sample`            | Static lint of Vue single-file components (vuejs-accessibility).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `svelte-sample`         | Static lint of Svelte components with the Svelte compiler's accessibility warnings: a Svelte 5 component with TypeScript, SCSS and a `svelte-ignore` comment that must not hide its barrier, and one in Svelte 4 syntax (`export let`, `on:`), each next to a correct `…Ok.svelte`. `svelte.config.js` throws when executed on purpose: it proves the scanner never loads a repo's Svelte config.                                                                                                                                                 |
| `react-native-sample`   | Static lint of React Native components: an `Image` marked `accessible` with no label, a `TouchableOpacity` with no role and an icon-only `Pressable` with no label (the three `repo/react-native/*` rules), next to a correct `CartBarOk.tsx`. The repo is detected as React Native from `react-native` in its `package.json`.                                                                                                                                                                                                                    |
| `storybook-sample`      | Runtime layer on Storybook stories: icon-only button without a name, tabs without arrow keys, a dialog without focus management and low-contrast card text, each next to a correct story. Also one source-level issue (`Tabs.tsx`). `.storybook/main.ts` throws if anything executes it. Its `src/styles/tokens.css` defines the card's faint text color as `--color-text-faint`, so the low-contrast card finding names that token (repo scan design tokens, #562).                                                                              |
| `route-titles-sample`   | The route-title check (`repo/page-title/route-title-missing`): Next.js (App and Pages Router), React Router, Vue Router and Angular apps, each with untitled routes next to routes titled by their code, a layout, a parent route, an import or a router hook.                                                                                                                                                                                                                                                                                    |
| `i18n-sample`           | The page-language and default-title checks across files: translated Next.js (next-intl, Pages Router `i18n`), Vue (vue-i18n), React (react-intl) and Nuxt (Nuxt i18n) apps whose `lang` is written in as one language, each next to a correct pattern that sets it from the locale; Nuxt apps with an invalid, empty or missing `lang`; and templates that keep `Vite + Vue + TS` and `React App` as their title.                                                                                                                                 |
| `context-images-sample` | The context-change and images-of-text rules: React and Vue apps with a jump menu, a checkbox that submits its form, a link that opens a window on focus, image links and buttons, a heading image and SVGs that draw words, each next to a correct pattern (a Go button, filters that keep the URL in step, a hint on focus, text links, a logo).                                                                                                                                                                                                 |
| `forms-sample`          | The input-purpose rules beyond plain `<input>`: MUI `TextField`, Chakra `Input` and Formik `Field` components and an inline Angular template (`template:` in a `.ts` component) with personal-data fields that have no autocomplete token or one that names another purpose, each next to a correct pattern.                                                                                                                                                                                                                                      |
| `static-app-sample`     | `--boot`: `"dev": "node server.mjs --port 0"`, a dependency-free `node:http` server that prints its URL and serves `/` (unnamed icon link) and `/form` (unlabelled input). Used by integration tests only (no `expected.json`, never booted by the benchmark).                                                                                                                                                                                                                                                                                    |
| `design-tokens-sample`  | Naming the design token behind a failing contrast color (#188, #562): CSS custom properties with aliases and a dark theme (`src/styles/tokens.css`), Sass variables (`src/styles/_legacy.scss`), a W3C Design Tokens file with a non-color token that must be skipped (`tokens/color.tokens.json`), a Vue `<style>` block, and component rules that use the tokens without defining them (`src/styles/app.css`). Used by `packages/repo` integration tests only (no `expected.json`: it changes no detection, so the benchmark doesn't score it). |
| `framework-manifests/`  | One `package.json` per dev-server framework (Vite, Next.js, CRA, Nuxt, SvelteKit, Angular) for the framework-detection table test. Nothing is installed.                                                                                                                                                                                                                                                                                                                                                                                          |

### The fake Storybook (`storybook-sample/storybook-static/`)

It is a **hand-written, format-compatible stand-in** for `storybook build` output, not a real Storybook build: there is no React, no bundle and no addon code, so tests and the benchmark stay offline and light. It follows the parts of the Storybook 8 contract the runtime layer relies on:

- `index.json` with `"v": 5` and `entries` keyed by story id, each `{ id, title, name, importPath, type: "story" | "docs", tags }` (two `docs` entries prove docs pages are skipped);
- `iframe.html?id=<story id>&viewMode=story` renders that story **asynchronously** (after 150 ms) into `#storybook-root`, using plain inline JavaScript keyed by the `id` query parameter; the markup mirrors what the React components in `src/components/` render;
- an unknown id shows Storybook's error display (`body.sb-show-errordisplay`, `#error-message`).

To add a story: add the entry to `index.json`, a renderer to the `STORIES` table in `iframe.html`, the CSF export in the matching `*.stories.tsx`, and its issues (or the id in `correctStories`) to `expected.json`.

## PDF area (`site/pdf/`)

`accessible.pdf` (passes veraPDF's PDF/UA-1 profile) and `barriers.pdf` (two pages, eight seeded issues) are built by `node fixtures/scripts/build-pdfs.mjs`, with no dependencies and a self-made Type 3 font (every glyph a block; the real text comes through a ToUnicode map), so every byte is ours. Don't edit the PDFs by hand: change the script and rebuild. `pnpm nx test fixtures` fails when the checked-in PDFs differ from what the script builds.

`ok.html` and `reports.html` link the PDFs, the way a site does. Both pages are correct patterns for the site benchmark; the PDF issues are scored separately, from `expected-pdf/`, by PDF page (or `document`) and success criterion, and only where veraPDF is installed (see [docs/pdf.md](../docs/pdf.md)).

## OCR area (`site/ocr/`, `expected-ocr/`)

The OCR engine is opt-in (`engines.ocr`, the optional `@clear-a11y/engine-ocr` package, [docs/ocr.md](../docs/ocr.md)), and the site benchmark scans every page with the default config. So `ocr/image-text-not-in-alt.html` (three seeded 1.1.1 barriers, plus an ACT 0va7u6-style image whose alt says its words and a figure whose caption does) has no file in `expected/` (it is in `NOT_SCORED` in `src/fixtures.test.ts`), and `ocr/ok.html` (a logo, a photo with no words, and a shop picture whose alt says its sign) is a correct pattern there. Both are scored again in the benchmark's OCR section from `expected-ocr/`, scanned with `engines.ocr` on and only the OCR engine running.

The PNGs in `site/_assets/ocr/` are drawn by `node fixtures/scripts/build-ocr-images.mjs` (flat shapes and words, no third-party images) and committed. Font rendering differs a little between systems, so there is no `--check`: run the script only to change a picture, then run engine-ocr's integration test, which reads them with real OCR.

## Native area (`native/`, `expected-native/`)

`native/app/` is a small Expo (React Native) app with one screen per seeded native barrier (missing label, label in name, duplicate labels, missing role, swipe order, target size, contrast, text scaling, orientation lock and the Android keyboard checks), three correct-pattern screens (`ok-controls`, `ok-layout`, `ok-keyboard`) and a `home` screen. Each screen opens with the deep link `clearfixture://screen/<name>`; the app id is `org.cleara11y.fixture`. The app has its own `package.json` and is installed with npm, so `pnpm install`, Nx, ESLint and Prettier never touch it. How to build it, the screen table and how to record captures: [native/README.md](native/README.md).

`expected-native/<screen>.json` (one per screen except `home`) lists what a human auditor would log, in the same spirit as `expected/`:

```json
{
  "screen": "missing-label",
  "title": "Icon-only button without a label",
  "correctPattern": false,
  "issues": [
    {
      "id": "native/missing-label#cart_button",
      "rule": "native/missing-label",
      "wcag": ["4.1.2"],
      "target": "cart_button",
      "platforms": ["android", "ios"],
      "description": "The cart button is an icon with no accessibility label."
    }
  ]
}
```

A finding matches an issue when it is on that screen (`app://org.cleara11y.fixture/<screen>`), shares a success criterion and, when `target` is set, has the selector `id=<target>` (the element's `testID`). `platforms` says where the issue is expected (both when left out): the keyboard screen's issues are Android only. Correct-pattern screens have no issues, and any finding on them is noise.

`native/recorded/<platform>/<screen>/` holds captures recorded with `clear-a11y scan app://org.cleara11y.fixture --record fixtures/native/recorded ...`: a `capture.json` plus the tree and screenshot files it names. `pnpm nx run bench:run -- --filter=native` scores the native checks on these recordings with no device. Without recordings, the native section of the benchmark says "Not measured". Commit only recordings of this fixture app, never of a real app.

## External suite (`external/`)

Pages from the GDS accessibility tool audit, the W3C Before and After Demonstration and the W3C ACT Rules test cases, copied with their license files. `node fixtures/scripts/external-expected.mjs` builds `expected/external/<source>.json` from each source's published list (never from Clear A11Y output); the fixtures test rebuilds it and fails on drift. External expected pages may have a `scope` (the criteria the source evaluated there; findings on other criteria are counted apart) and `source` links to where each expectation came from. Don't edit vendored files or tune engines to these pages: record misses in [docs/benchmark-external.md](../docs/benchmark-external.md).

## Commands

```sh
pnpm nx run fixtures:serve               # http://127.0.0.1:4173/
pnpm nx test fixtures                    # validates every expected file against the schema
node fixtures/scripts/build-pdfs.mjs     # rebuild the fixture PDFs after changing the script
node fixtures/scripts/external-expected.mjs   # rebuild expected/external/ from the vendored source lists
pnpm nx g @clear-a11y/workspace-plugin:fixture <area>/<page>   # add a page + expected file
```

Every new barrier needs a correct-pattern counterpart that proves the check has no false positive. Fixtures derived from real audits must be sanitized and minimal.
