# P1: bypass blocks (#127) plan

> **For agentic workers:** per-PR plan under the program plan for #115/#120 (P1, keyboard lane). Execute in order; each step ends with its tests green.

**Goal:** `keyboard/skip-link-missing` catches the W3C BAD "before" pattern for SC 2.4.1, and a bypass the keyboard engine verified settles axe's `static/bypass` question through ADR 0003 pass records.

**Architecture:** All detection stays in engine-keyboard (`checkSkipLinks` and pure helpers in `rules/skip-link-missing.ts`). The cross-engine part uses the existing runner step (`resolveWithPasses`): the keyboard engine records a page-level pass on `html`, the selector axe's page-level result already has. No `packages/core` or schema change.

## Investigation (what differs between BAD before and after)

Both versions are wrapped in the W3C demo header, which has its own skip link to `#page`, an `h1` and a menu. The difference is inside `#page`:

|                         | before                                                                 | after                                                     |
| ----------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------- |
| First stops in `#page`  | logo link, a jump-menu `select`, four menu links in layout-table cells | "Skip to content" and "Skip to navigation" links          |
| Navigation markup       | none (tables)                                                          | none (`div`s), but a visually hidden `h2` before the menu |
| Headings after the menu | none (the only `h1` is in the W3C header, above)                       | `h1` and `h2`s in the content                             |
| `main` landmark         | none                                                                   | none                                                      |

Why the rule missed all four "before" pages: (1) the W3C header's skip link sits in the first three stops, and any skip link ended the check; (2) the page has a heading (above everything), and any heading ended the check; (3) the menu has no `nav`/`header`, so the block counted 0 stops. A first external run of the fix showed two more causes: (4) the demo header puts a one-line notice (traffic and weather) between the logo and the menu, which split a 30-character "packed links" block; (5) the menu links call `blur()` on focus, which ends the focus walk two stops into the block. On the "after" tickets page, the content skip target has no links, so Tab lands in the footer, which was measured as a block (one false question).

The `static/bypass` noise the issue attributes to the BAD "after" pages is not there: axe passes `bypass` on all eight BAD pages (they have in-page links and headings). The four `static/bypass` noise items in `bench-results/external/latest.md` are ACT rule cf77f2 passed examples 1, 7, 8 and 11. Of these, example 8 (a skip `<button>` calling `location.assign('#main')`) is a skip control the keyboard engine can verify. Examples 1 and 11 (a control that hides the menu) and 7 (content before the repeated block) need other measurements; they are left as follow-ups.

## Steps

1. **Fixtures** (fixture generator), with `fixtures/expected/keyboard/*.json`:
   - `keyboard/skip-link-missing-layout-nav.html`: header and menu in a layout table with a short notice between them, the only heading above it, no skip link, no `main`. Expected `keyboard/skip-link-missing` on `#site-menu`.
   - `keyboard/skip-link-missing-layout-nav-ok.html`: same, with a heading after the menu.
   - `keyboard/skip-link-lands-before-nav.html`: a working skip link whose target starts with the menu. Expected on `#recipe-menu`.
   - `keyboard/skip-link-lands-before-nav-ok.html`: a site bar skipped to an app that starts with its own skip links (nested, like the BAD pages).
   - `keyboard/skip-button-ok.html`: the only bypass is a scripted skip button; axe asks, the keyboard pass settles it.
2. **Pure functions** in `packages/engines/keyboard/src/rules/skip-link-missing.ts`, unit tested first:
   - `leadingBlockLength(stops: LeadingStopFacts[]): number`: stops in navigation markup, or links/selects with at most `MAX_GAP_CHARS` (100, about a sentence) characters of visible text between them.
   - `continueInDocumentOrder(walked, tabbable): string[]`: where the Tab order goes on after a walk that ended because focus was lost.
   - `bypassVerified({ workingSkipLinks, leadingNavStopsAfter }): boolean`.
   - `isSkipButtonCandidate(name)` in `rules/skip-link-broken.ts`.
3. **Page scripts** (`lib/page-scripts.ts`): `leadingStopFacts`, `headingAfter`, `blockContainer`, `landingIndex`, `skipButtonTarget`, `safeToPress`, `locationState`, `documentSelector`.
4. **Engine** (`lib/engine.ts`, `checkSkipLinks`): follow skip controls hop by hop (at most `MAX_SKIP_HOPS` = 3) from the furthest landing, ignoring skips to the footer, search or navigation; if Tab went through the skip target's content and out the other side, the content is reached; otherwise measure the block from the landing (continuing in document order if the walk ended inside it); ask when it has 5+ stops with no skip link, no `main` and no heading after its start; otherwise record the page-level pass when `bypassVerified`.
5. **Integration tests**: keyboard engine (findings and passes per fixture), runner (`static/bypass` lands in `resolved` with the keyboard pass on `keyboard/skip-button-ok.html`).
6. **Docs**: `docs/rules/keyboard/skip-link-missing.md`; ADR 0003 Amendment 1 (keyboard engine as a producer of a page-level pass).
7. **Benchmarks**: seeded and external, before (main) and after; the named rows are `w3c-bad/before-{home,news,tickets,survey}/2.4.1` and the four cf77f2 `static/bypass` noise items.

## Decisions

- Tier stays `needs-review`: what is "repeated" depends on other pages.
- Headings count only after the start of the block, since a heading above a menu doesn't get anyone past it.
- Passes come only from skip controls the engine operated, not from landmarks or headings.
- Skip buttons are pressed only when they can't submit a form or follow a link; a navigation ends the check.
- The focus-lost continuation reads the document order only to measure the 2.4.1 block. Reporting the focus loss itself (F55, 2.4.7) is #130 (P2), which changes the walker.
- `skip-link-broken` (a `violation`) is still reported only for the page's first three stops, as before.

## Follow-ups (not in this PR)

- ACT cf77f2 examples 1 and 11: verify a control that hides the repeated block (technique SCR28).
- ACT cf77f2 example 7: content before the repeated block; needs a deterministic notion of where the content starts.
- A skip link to content with nothing focusable after its target can't be operated, so it never yields a pass.
