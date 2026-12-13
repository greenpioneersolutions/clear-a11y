# Q1 (#126): axe rule page format, ranking and the color-contrast page

Part of the #115/#120 build (knowledge lane), step 1 of #120. Q2 (#145, #146) and the page batches (#147 to #150) build on it.

**Goal:** our own pages for axe-core rules can live at `docs/rules/static/<axe-id>.md`, the knowledge generator and the docs site build check them, the first page (`color-contrast`) ships with a correct-pattern fixture, and the 20 rules to write first are ranked by a committed, rerunnable script.

**Out of scope (Q2, #145/#146):** using the pages in `fix_guidance`, `fix_context`, `explain`, `fix` or the report, and checking a page's WCAG list against `axeRuleCatalog()` after an axe upgrade. The axe entries in the knowledge index keep pointing at the shared overview page and the Deque link.

## Investigation

- `docs/rules/**` is read by two generators: `packages/knowledge/scripts/generate.ts` (knowledge index) and `apps/docs/scripts/generate.ts` (docs site). Both treat a page with a `tier` in its frontmatter as an engine rule page and every other page as an overview.
- A page at `docs/rules/static/color-contrast.md` today would either fail both drift checks (with `tier`: "no registered rule has the id static/color-contrast") or silently become an overview page (without `tier`). Neither generator knows the axe catalog's ids as documentable rules.
- The committed benchmark JSON only lists false positives and noise by rule id, not every finding, so it can't rank rules by how often they fire. The ranking needs a scan that counts findings per axe rule.

## Format

Frontmatter marks an axe page: `axe: <axe-id>` (equal to the file name), `title`, `wcag` (copied from `axeRuleCatalog()`), no `tier` (axe pages share the static layer's tiers). Sections, in order: What it catches, Who it affects, How to fix (plain HTML; React and Vue only where they differ), Correct pattern (the code the fixture contains), Retest, Examples (barrier and correct-pattern fixture links), Further reading (axe rule and W3C Understanding links).

## Changes

1. `packages/knowledge/scripts/lib/build.ts`: `checkAxePages()` validates axe pages (id in the catalog, file name matches, no tier, required sections, an existing correct-pattern fixture, every Correct pattern code block found in that fixture), and a page under `docs/rules/static/` without `axe:` is an error. Engine-rule drift ignores axe pages. Index entries for axe rules unchanged.
2. `apps/docs/scripts/lib/rules.ts`: axe pages render as rule pages (metadata from the catalog), are listed on the rules index and the by-WCAG page, and fail the build when the id isn't in the catalog. `apps/docs` gains a dependency on `@clear-a11y/engine-static` (app -> engine is allowed).
3. Ranking: `packages/knowledge/scripts/lib/axe-ranking.ts` (pure: tally, rank, Markdown, marked-block replace) and `packages/knowledge/scripts/rank-axe-rules.ts` (scans the seeded suite, the external sources and the Playwright example site with the static engine only, then writes the table into `docs/rules/static/index.md`). Target `knowledge:rank-axe-rules`.
4. `docs/rules/static/color-contrast.md`, `fixtures/site/static/color-contrast-ok.html`, `fixtures/expected/static/color-contrast-ok.json` (fixture generator, `--correctPattern`), plus a static engine integration test that the page has no findings.
5. `CONTRIBUTING.md`: "Writing a page for an axe-core rule", with the template.

## Tests

- `build.test.ts`: an axe page with a known id passes and leaves the Deque link in place; an unknown id, a mismatched file name, a `tier`, a missing section, a missing correct-pattern fixture, and a Correct pattern block not in the fixture each give one error; a page in `static/` without `axe:` is an error.
- `apps/docs` `rules.test.ts`: an axe page becomes a rule page with the catalog's WCAG; an unknown id is drift.
- `axe-ranking.test.ts`: ranking order, ties, Markdown, block replacement.
- `engines/static` integration: `static/color-contrast-ok.html` has no findings.

## Checks

`pnpm nx affected -t lint typecheck test build`, `pnpm nx run docs:build`, `pnpm nx run engine-static:test-integration`, seeded `bench:run` under the lock (no noise on the new correct-pattern page).
