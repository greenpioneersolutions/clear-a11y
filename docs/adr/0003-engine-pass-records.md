# ADR 0003: Engines can report verified passes

- Status: Accepted
- Date: 2026-10-31

## Context

The engine contract (ADR 0001) lets an engine return only `Finding[]`. An engine that measured something and found it compliant has nowhere to say so. That costs trust in one specific, recurring way: axe-core reports `static/color-contrast` as `needs-review` whenever it cannot work out the background ("background gradient", "partially overlaps other elements", "overlapped by another element"), while engine-visual measures the real rendered pixels behind exactly that kind of text. On the benchmark, six such `needs-review` items stayed on correct-pattern pages (`visual/ok.html` and the three `visual/hover-content-not-*-ok.html` tooltip pages), asking a human a question the tool had already answered.

Constraints:

- Engines never import each other (ADR 0001); coordination happens in `runner`.
- An AI verdict must never settle anything on its own (AGENTS.md principle 2).
- `violation` and `likely` findings carry their own deterministic or strong evidence; a pass from a different measurement must not hide them.
- The Finding schema and `ScanResult` are public APIs.

## Decision

### Engine contract (`@clear-a11y/browser`)

`PageContext` gains an optional callback:

```ts
interface PassInput {
  ruleId: string; // the rule that measured, e.g. "visual/contrast-over-background"
  wcag: string[]; // the success criteria the measurement verified
  selector: string; // built with selectorFor / window.__clearA11y.selector
  evidence?: Evidence; // the measurement (ratios, sample counts)
}

interface PageContext {
  // ...unchanged fields
  recordPass?: (pass: PassInput) => void;
}
```

Engines call it as `ctx.recordPass?.(...)`. They record a pass only when the measurement covers the whole success criterion for that element in that state (for contrast: every glyph of the element's text was in the screenshot and enough glyph pixels were measured), never for a partial or sampled check.

### Runner

The runner creates one `PageContext` per engine run and binds `recordPass` to it, so it stamps each pass with the engine it actually called plus the page URL, state and viewport (`PassRecord` in core). An engine cannot record a pass under another engine's name, and passes arriving after the engine's run settled (for example after a timeout) are ignored.

After all engines ran for a URL (and after the per-state dedupe), `resolveWithPasses(findings, passes)` from core drops a finding when **all** of these hold:

- the finding's tier is `needs-review`;
- a pass has the same selector, page URL, state and viewport;
- the pass shares at least one WCAG success criterion with the finding;
- the pass came from a different engine than the finding;
- the pass came from a deterministic engine (not `ai-*` or `persona-*`, see `isAiEngine`).

`violation` and `likely` findings are never dropped.

### Auditable output (`@clear-a11y/core`, `ScanResult`)

Additive, optional fields; `schemaVersion` stays `1`:

- `ScanResult.resolved?: ResolvedFinding[]`, each `{ finding, resolvedBy: PassRecord }`: the full finding as it would have been reported and the pass (with its measurement) that settled it.
- `ScanSummary.resolved?: number`: how many findings were resolved.
- `summarize(findings, resolved?)` fills the count when given the list.

The runner's `scan()` and `scanRepo()` always set both (an empty list and 0 when nothing was resolved). Older results and other producers omit them, and readers must treat a missing field as "not recorded". Pass records themselves are not part of the report (they are per-element and numerous); only the passes that resolved something appear, inside `resolved`.

### Shared selectors for static findings

Matching is by selector string, so every engine must use the shared selector convention from ADR 0001 Amendment 1. engine-static used axe's own selectors (`p:nth-child(3)`), which never matched engine-visual's (`body > main > p:nth-of-type(2)`). engine-static now rewrites each plain axe target that resolves to exactly one element to `window.__clearA11y.selector(el)` (`#id` when unique); targets inside shadow roots or frames, and ambiguous ones, keep axe's form. The original is kept in `evidence.data.axeSelector` when it differs. For the same reason the change also makes cross-engine dedupe line up.

### First producer

engine-visual records a pass for each complete real-pixel text contrast measurement (`visual/contrast-over-background`, SC 1.4.3). Its candidate selection now also covers the cases axe gives up on: text partly covered by another element (`obscured`) and text whose box is drawn over other content, like an absolutely positioned tooltip (`overlap`), in addition to background images and gradients.

## Consequences

- The six `static/color-contrast` `needs-review` items on the benchmark's correct-pattern pages are resolved by real-pixel passes and listed in `resolved` instead of `findings`.
- Public API changes (changelog): `PageContext.recordPass` and `PassInput` (browser); `PassRecord`, `ResolvedFinding`, their schemas, `resolveWithPasses`, `passResolving`, the optional `ScanResult.resolved` and `ScanSummary.resolved`, and the optional second parameter of `summarize` (core). All additive; existing engines and consumers keep working unchanged.
- engine-static finding ids change where axe's selector differed from the shared form (the id hashes the selector). Results compared across this upgrade may show those findings as "new" once.
- Engines that build their own contexts (tests, other hosts) simply don't get passes; nothing breaks.
- Follow-up: pass records can later feed coverage reporting ("what was verified, not just what failed").

## Alternatives considered

- **`run()` returns `Finding[] | { findings; passes }`** (proposed in S04's request): every caller of `engine.run` (runner, tests, the persona and AI engines' wrappers) would need to handle a union, and the engine could still name any engine in its passes. The callback is additive and the runner controls attribution.
- **Encoding passes as findings** (a tier like `pass`): the Finding schema is "something to look at"; a pass tier would leak into every reporter, SARIF and CI threshold.
- **A runner rule special-casing `static/color-contrast` and engine-visual**: works for one pair, hides a contract inside the runner and doesn't generalize to other measured passes (target size, reflow).
- **Matching passes to findings by element identity in a live page**: exact, but the runner would have to keep pages open after engines finish and re-query selectors; aligning selectors at the source is simpler and also fixes cross-engine dedupe.
- **Letting AI passes resolve `needs-review`**: rejected by principle 2; an AI verdict never settles a question on its own.

## Amendment 1 (2026-12-12, #127): page-level passes for bypass blocks

engine-keyboard is the second producer. When it follows the page's skip controls (in-page skip links, and buttons named like them that can't submit a form or leave the page), sees Tab land past each target, and finds no block of five or more navigation stops left where the last one landed, it records a pass for `keyboard/skip-link-missing`, SC 2.4.1, on the document element. Its selector comes from `window.__clearA11y.selector(document.documentElement)` (`html`), the same shared selector engine-static gives axe's page-level `bypass` result, so the existing runner step settles `static/bypass` needs-review questions with no runner or schema change.

What counts as "the whole success criterion for that element in that state" here: the pass says the keyboard engine operated a bypass mechanism and verified that it gets keyboard users past the leading repeated block of that page view. It is not recorded when any skip control along the way was broken, couldn't be operated, or goes somewhere other than the content (footer, search). Landmarks and headings alone never produce a pass, because the keyboard engine doesn't operate them (axe already passes `bypass` when they are present).

axe asks about `bypass` only when a page has no in-page link, no heading and no `main` landmark, so in practice this pass settles pages whose skip control is scripted, such as a `<button>` that calls `location.assign('#main')` (ACT rule cf77f2, passed example 8). Other ways ACT accepts, such as a control that hides the navigation or content placed before the repeated block, are not measured yet and still ask.

## Amendment 2 (2026-12-20, #206): more bypass mechanisms the keyboard engine operates

Amendment 1's pass came only from skip controls. engine-keyboard now records the same page-level pass (`keyboard/skip-link-missing`, SC 2.4.1, on the document element) for two more mechanisms that WCAG accepts and the engine can operate and measure, and says which in `evidence.data.mechanism` (`skip-link`, `content-first` or `toggle`):

- **Content placed first** (`content-first`): no skip control was found, more than 100 characters of content text come before the first Tab stop (text in navigation, banner, footer, complementary, search, dialog and alert markup, hidden text and anything fixed or sticky on screen left out; inside `main` when there is one), and that stop isn't a navigation link. The content comes before the block, so there is nothing to get past. 100 characters is the most visible text the block measure allows between two links of one menu, so a site header's tagline or date can't count as content.
- **A control that hides the block** (`toggle`, [SCR28](https://www.w3.org/WAI/WCAG22/Techniques/client-side-script/SCR28)): a control among the first three stops whose `aria-controls` names the menu, which is expanded and names a menu, or whose name says it hides or toggles one, and which can't submit a form or leave the page. The engine presses it and lists the Tab stops: the pass is recorded only when every stop of the block (the ones inside the controlled element, when it names one) left the Tab order. A toggle that only flips `aria-expanded`, or hides the links from sight while they stay focusable, records nothing, and the `skip-link-missing` question it held is reported.

The toggle press changes the page, so it runs after the engine's other checks that read the page as it loaded, while the engine's navigation guard is still in place; then cookies and storage are put back and the page is reloaded, as the overlay probe does. It runs only from the top of the page (no skip control found), and only when there is something to settle: a `skip-link-missing` question, or a page with no landmark and no heading, where axe asks about `bypass`.

What counts as "the whole success criterion" stays as in Amendment 1: each pass says the engine operated one mechanism and saw it get users past (or ahead of) the leading block of that page view. Landmarks and headings still never produce a pass.

Pass and finding evidence also gain `tabPresses` (`withoutSkip`, `withSkip`, `enter`): the key presses from the top of the page to the content with and without the skip controls followed. Evidence data is free-form, so the Finding schema doesn't change.

Consequences: ACT rule `cf77f2` passed examples 1 and 11 (a control that hides the table of contents) and 7 (content before the repeated block) are expected to stop asking `static/bypass`; the benchmark CI job measures it.

## Amendment 3 (2026-12-20, #206): the runner settles bypass questions about blocks that don't repeat

2.4.1 applies to blocks of content repeated on multiple pages, and one page view can't tell whether its block repeats. When a scan covers several pages of one site, the runner reads the names of each page's links and controls once (default state, first viewport, when engine-keyboard runs) and, after the last page, compares the block of each `keyboard/skip-link-missing` question with the other pages of the same origin (`repeatedBlockPass` in `packages/runner`):

- **The block is on another page** (at least 80% of its distinct link and control names): it repeats and nothing gets past it, so the question becomes `likely` (confidence 0.8). The finding keeps engine-keyboard as its engine; the runner only changes its tier, and lists the pages in `evidence.data.repeatedOn`.
- **The block is on none of at least two other pages that share a site template** (each has three or more link or control names in common with another of them; same-origin pages that share nothing, such as unrelated demos on one dev server, are not a site): it is the page's own content, not a repeated block, so the question is dropped and listed in `ScanResult.resolved`. Its `resolvedBy` is a pass record with engine `runner`, rule `keyboard/skip-link-missing`, SC 2.4.1, the finding's selector and page, and `evidence.data` with `mechanism: 'not-repeated'` and the pages compared.
- Anything else (a single-page scan, only one other page, a block with fewer than three distinct names) keeps the question.

This is the first pass record that is not recorded by an engine during a page view. It never resolves anything but this one rule's questions, it is built from measurements (names read from each page), and it is auditable in the report like an engine pass. Single-page scans (`scanUrl`, live mode, Storybook stories) never run it.

## Amendment 4 (2026-12-20, #195): the runner settles same-name link questions whose links open one page

- Status: Accepted (2026-12-21, accepted by the maintainer)

ACT rule fd3a94 passes links with the same name and context that go to different URLs serving one purpose, and only the destination shows that, so engine-at asks [`at/link-same-name-different-destination`](../rules/at/link-same-name-different-destination.md) as a question. When a scan visits the destinations too, the runner already holds each page's title, main heading and a hash of the start of its main content (the title views of `siteTitlePass`). After the last page, `linkDestinationPass` in `packages/runner` looks the question's destinations up among them:

- **Every destination was scanned, as different documents with no fragment, and they are one page** (the same non-empty main heading, the same title, and the same content hash where both pages have one): the links open one page, so the question is dropped and listed in `ScanResult.resolved`. Its `resolvedBy` is a pass record with engine `runner`, rule `at/link-same-name-different-destination`, SC 2.4.4, the finding's selector and page, and `evidence.data` with `mechanism: 'same-destination-page'` and the pages compared (`destinationPages`).
- Anything else keeps the question. Pages not part of the scan are never fetched.

Like Amendment 3, this pass record is not recorded by an engine during a page view. It resolves only this one rule's `needs-review` questions, it is built from measurements read from each page, and it is auditable in the report. `likely` findings (`at/link-text-generic`) are never dropped: the runner only adds the destinations to their evidence.

## Amendment 5 (2026-12-22, #197): the runner settles lost-content questions whose items show in a menu at 320 px

- Status: Accepted (2026-12-22, accepted by the maintainer)

engine-visual's [`visual/reflow-content-lost`](../rules/visual/reflow-content-lost.md) (F102) asks whether links, buttons or fields gone at 320 CSS px can still be reached. It opens only toggles that are new at that width and say they toggle, so a menu button shown at every width, or one without `aria-expanded`, is never opened. engine-states finds and replays such menus; engines never import each other, so the runner joins them (`reflowMenuPass` in `packages/runner`). For each `needs-review` finding in the page's own state, after the page's engines ran, the runner loads the page at 320 × 256 CSS px, discovers its states with engine-states (no forms submitted), and replays up to four menus, dialogs, disclosures and popovers on fresh loads, checking which of the finding's listed items each shows (the element, a link to the same address, or an item with the same name):

- **Every listed item shows in an opened state, and the list is not at engine-visual's cap of 20**: the content is reachable at 320 px, so the question is dropped and listed in `ScanResult.resolved`. Its `resolvedBy` is a pass record with engine `runner`, rule `visual/reflow-content-lost`, SC 1.4.10, the finding's selector and page, and `evidence.data` with `mechanism: 'menu-replay'`, the layout, the states that showed the items and the items' selectors.
- **Items are still missing after every discovered menu, dialog, disclosure and popover was replayed, and at least one is a menu** (engine-states' `menu` kind, or a dialog, disclosure or popover whose trigger is named like a menu button): the finding becomes `likely` (confidence 0.75), keeps engine-visual as its engine, drops its question and lists the menus and the missing items in `evidence.data.menuReplay`, as Amendment 3 raises a tier.
- Anything else keeps the question.

Like Amendments 3 and 4, the pass record is not recorded by an engine during a page view, it resolves only this one rule's `needs-review` questions, it is built from measurements (what a replayed state shows), and it is auditable in the report.

One consequence to accept with it: the runner folds its own 320 px Tab-walk losses ([`keyboard/reflow-tab-stop-lost`](../rules/keyboard/reflow-tab-stop-lost.md), `likely`) into visual's finding when visual lists the same control (`foldTabWalkLosses`, which already reports one barrier once, at visual's tier). The menu pass runs after that fold, so when it settles the question, the folded losses go with it into `resolved` (kept in the finding's `evidence.data.tabWalk`). Those losses come from a walk that opens only toggles new at 320 px; the replay shows the same controls in a menu the page offers at that width. No `likely` or `violation` finding that wasn't folded is dropped.
