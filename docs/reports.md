# Reports: SARIF and the HTML report

Contributor notes for `packages/reporter`. User-facing format docs are in the package README.

## One source of truth

`report.json` (`ScanResult` from `@clear-a11y/core`) is canonical. `toSarif` and `toHtml` are pure functions of it (plus optional rule metadata), so `clear-a11y report report.json --format html,sarif` can regenerate both at any time. They never add, merge or drop findings; tests check that SARIF has one result per finding.

## Comparing runs

`diffScans(baseline, current)` in `@clear-a11y/core` compares two `ScanResult`s by finding id and returns a `RunDiff` (schema `RunDiffSchema`): `new`, `fixed` and `recurring` findings, plus `unverified` ones (in the baseline, absent now, but the current run did not check the same page, state, viewport and engine again, so they are neither fixed nor recurring). `diffToText` in `@clear-a11y/reporter` renders it for a terminal, and `clear-a11y diff <baseline> <current>` puts both on the command line. Watch mode and scheduled scans build on the same function. See [ADR 0006](adr/0006-run-diff.md).

## HTML report: accessibility decisions

The report is a UI we ship, so it must pass Clear A11Y (AGENTS.md principle 7). `apps/cli/test/report-dogfood.integration.test.ts` scans fixture pages, writes `report.html`, serves it, scans it with every engine and requires **zero** findings of any tier. It also checks that the page makes no network requests, is readable without JavaScript at 320 px (no horizontal scroll, every finding visible), and that saving and downloading answers work in the app. It scans the report at desktop (1280 px) and 320 px in every view the app has: Summary, Findings, a finding's detail, Review, Focus paths, Pages, the WCAG and Page groupings, a problem group's drill-in, and the ⌘K palette open with results. The retest report (plain and `#since-last`) and an empty report get the same scans. `packages/reporter/test/report-app.integration.test.ts` covers the app's keyboard behaviour: ⌘K / Ctrl+K, panes, paging, the Group switch, old `#finding-N` links and printing.

The analytics dashboard (`clear-a11y analytics`, [ADR 0026](adr/0026-run-analytics-v2.md)) gets the same treatment in `apps/cli/test/analytics-report-dogfood.integration.test.ts`: it writes `analytics.html` from a sample summary, scans it with every engine at desktop and 320 px and requires zero findings. Both file names contain `report-dogfood`, the filter the dogfood workflow's HTML report step passes, so that step runs both on every pull request.

Decisions worth knowing before you change the template:

- **Tier is never color alone.** Badges carry the tier name as text; finding cards also use different border styles (solid, double, dotted).
- **Focus path diagrams.** The SVG holds the element boxes and arrows (with the arrowhead at the midpoint so a stop circle never hides it). Stop numbers and the "backward" labels are HTML laid over the SVG so they keep a legible size when the diagram scales down to 320 px. Backward jumps are red, dashed and labelled; the ordered list after the diagram is the text alternative, and the wrapper is `role="img"` labelled by the figure caption. The digits are CSS generated content (`data-n`): single characters as text nodes make axe report "cannot determine contrast" for each one, and the list already carries the numbers as text. Their colors are covered by the palette contrast test.
- **Avoid inline controls that wrap next to each other.** The visual engine flags text overlapping controls when inline boxes wrap at 200% zoom or with text spacing. Lists of links are real lists, and the "Details" link in the review queue sits on its own line.
- **Progressive enhancement.** Without JavaScript every finding and question is visible in one long page, and the download button carries `hidden`. With JavaScript, the report app from `@clear-a11y/ui` ([RFC 0003](rfcs/0003-atlas.md)) turns the same page into a sidebar with views: Summary, Findings (three panes, paged, grouped by problem, page or WCAG criterion; on a narrow screen one pane shows at a time, and "Back to the list" returns to the page and row of the group that was open), Pages, Review, Focus paths and Since your last report. Search opens with ⌘K / Ctrl+K. The app _moves_ the writer's own `<article>` and `<section>` elements into its panes instead of re-rendering them, so escaping and the review form's listeners are unchanged. Printing puts every element back, so the printout is the full plain report. `localStorage` access is wrapped in `try/catch`, and failure is reported in the status region.
- **Report data and search.** The writer embeds `<script type="application/json" id="ca-report-data">`: findings in brief, WCAG labels and a prefix search index built at write time, so search needs no network and no server. `<`, `>`, `&`, U+2028 and U+2029 are escaped as `\uXXXX`. The app never writes raw HTML (a unit test checks its source).
- **The palette is a combobox.** The ⌘K dialog is an ARIA 1.2 combobox with a listbox. Focus stays in the input, and arrows move `aria-activedescendant`. Options take clicks through one listener on the palette body, never on the options: the keyboard engine flags click handlers on elements with nothing focusable on, around or in them. The only shortcut is ⌘K / Ctrl+K (WCAG 2.1.4).
- **Colors** are tokens in `@clear-a11y/ui` (`packages/ui/src/tokens/colors.ts`). `colors.test.ts` checks text pairs at 4.5:1 and non-text pairs at 3:1 in both the light and dark palettes. Change a color there, not inline.
- **Since your last report.** A retest result (`result.retest`, [ADR 0016](adr/0016-retest-status-model.md)) adds a section before the summary: counts per status, every previous finding as a list item (status as text, what happened, fix checks as pass/fail text, the question for a person, links to the current findings) and the new findings. Check marks are CSS generated content on an empty `aria-hidden` span, for the same reason as the focus path digits; the status label next to each mark carries the meaning. Items use a list, not a table, so they reflow at 320 px. The dogfood test also writes a retest report and scans it at desktop and 320 px.
- **Checked: sufficient.** When AI judges recorded passes (`result.checked`, [ADR 0017](adr/0017-ai-set-judges.md)), the summary adds one sentence with the count and the rules. The records themselves stay in the JSON: they are what was reviewed and judged fine, not something to act on.
- **AI-generated suggestions.** With `ai.recommend` on ([ADR 0020](adr/0020-ai-recommendations.md)), a finding that carries `evidence.data.recommendation` shows it as its own "AI-generated suggestion" entry, naming the provider and model, after the rule's "How to fix". It is never merged into Clear A11Y's own advice, and its text is escaped like all page-derived text.
- **Determinism.** Findings are sorted (tier, SC, rule, page, state, viewport, selector); no clock is read. The only timestamps are the scan's own `startedAt`/`finishedAt`.

## Security model

- Everything that came from a page (messages, names, roles, selectors, states, snippets, URLs, questions) is escaped with `escapeHtml`. Attributes are always double-quoted. URLs become links only when they parse as `http:`/`https:`.
- Screenshots are read only from inside `artifactsDir`, only with image extensions and under 1.5 MB; `data:` URIs pass through only when they are well-formed base64 PNG, JPEG or WebP.
- CSP: `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`. It blocks every network fetch (scripts, images, fonts, XHR, form posts), so even an escaping bug could not exfiltrate data through a request. `script-src` allows inline scripts rather than a nonce because Playwright's `addScriptTag` (used to inject axe-core) is subject to the page's CSP, so a nonce would stop Clear A11Y from scanning its own report.

## SARIF notes

- Levels: violation -> `error`, likely -> `warning`, needs-review -> `note`.
- `partialFingerprints["clearA11y/v1"]` is `finding.id` (a hash of rule, selector, URL, state and viewport), so GitHub can track an alert across runs.
- Retests ([ADR 0016](adr/0016-retest-status-model.md)): every result gets `baselineState` (`new` when the previous report did not have it, `updated` when it is the same issue on a relocated element, otherwise `unchanged`), and the run's `properties.retest` holds the previous report reference, the counts and one entry per previous finding (status, how it was located, note, question).
- AI suggestions ([ADR 0020](adr/0020-ai-recommendations.md)): `properties.suggestion` holds the text and `properties.aiGenerated` is `["suggestion"]`. The level still comes from the tier only.
- Location strategy: repo file and line when `finding.source` exists; otherwise the page URL as `artifactLocation.uri` plus a `logicalLocation` (selector, kind `element`, state and viewport in its properties). GitHub code scanning only shows the first kind.
- Tests validate the required SARIF structure with a hand-written zod shape (no network, no vendored schema).
