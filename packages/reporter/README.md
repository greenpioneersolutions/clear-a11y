# @clear-a11y/reporter

Reporters for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). The canonical output is the JSON `ScanResult` (schema in `@clear-a11y/core`). SARIF and HTML are derived from it and never add or drop findings.

| Format   | File           | Function                          | Use it for                                     |
| -------- | -------------- | --------------------------------- | ---------------------------------------------- |
| JSON     | `report.json`  | `toJson(result)`                  | The source of truth; other tools and agents    |
| SARIF    | `report.sarif` | `toSarif(result, opts)`           | GitHub code scanning, IDE SARIF viewers        |
| HTML     | `report.html`  | `toHtml(result, opts)`            | People: one accessible file you can open/share |
| Text     | (stdout)       | `toText(result)`                  | Terminal summary                               |
| Markdown | (job summary)  | `toMarkdownSummary(result, opts)` | GitHub job summaries and PR comments           |

## Install

```sh
npm install @clear-a11y/reporter
```

## Example

```ts
import { allRules, scan } from '@clear-a11y/runner';
import { toText, writeReports } from '@clear-a11y/reporter';

const result = await scan({ targets: ['http://localhost:3000/'], outDir: '.clear-a11y' });
// Writes .clear-a11y/report.json, report.sarif and report.html.
await writeReports(result, '.clear-a11y', ['json', 'sarif', 'html'], { rules: allRules() });
console.log(toText(result));
```

`rules` is optional rule metadata (titles, descriptions, fixes). The reporter never imports engines; the runner's `allRules()` collects it for you. Without it, titles are derived from rule ids.

From the command line: `clear-a11y scan <url> --format json,sarif,html`, or re-render an existing report with `clear-a11y report .clear-a11y/report.json --format html,sarif --out site/`.

## SARIF mapping

`toSarif(result, { rules?, toolVersion?, repoRoot? })` returns a SARIF 2.1.0 log object (`sarifToString(log)` gives the file contents). One run, `tool.driver.name` "Clear A11Y", one rule per rule id that has results.

| Clear A11Y                                | SARIF                                                                                                                                               |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tier: violation / likely / needs-review` | `level: error / warning / note`                                                                                                                     |
| `finding.id`                              | `partialFingerprints["clearA11y/v1"]` (stable across runs)                                                                                          |
| `message` + `fix`                         | `message.text`                                                                                                                                      |
| `source.file` + `source.line`             | `physicalLocation` with a repo-relative `artifactLocation.uri` and `region.startLine`                                                               |
| no `source`                               | `physicalLocation.artifactLocation.uri` = page URL, plus a `logicalLocation` (selector, state)                                                      |
| `wcag`, `tier`, `engine`                  | rule `properties` and tags `wcag/2.4.3`, `tier/violation`                                                                                           |
| `confidence`, state, viewport, `question` | result `properties`                                                                                                                                 |
| rule help                                 | `helpUri`: our page for an axe rule we've written one for, else the URL in the rule's `fix` if any, else the W3C Understanding page of its first SC |
| engine errors                             | `invocations[0].toolExecutionNotifications`                                                                                                         |
| recorded flows (`flows`)                  | run `properties.flows`: status, summary, steps and scan steps of each flow run; no results                                                          |

GitHub code scanning only displays results that point at a file in the repository. Findings from a live-site scan carry a page URL instead; they stay in the SARIF file (and in IDE viewers) but GitHub will not show them until source mapping (`finding.source`) is available.

## Markdown summary

`toMarkdownSummary(result, { maxFindings?, maxQuestions?, title?, notes?, reportNote? })` returns GitHub-flavoured Markdown for a job summary (`$GITHUB_STEP_SUMMARY`) or a pull request comment. The Clear A11Y GitHub Action (`apps/action`) uses it.

- Counts by tier with a one-line meaning of each tier, and a verdict line.
- `notes`: your own lines (what was scanned, fallbacks), shown as a list.
- The top `maxFindings` findings (default 50), violations first: tier, rule, WCAG criteria linked to their W3C Understanding pages, where (`file:line` or page URL and state), element and message. The rest are counted.
- The needs-review questions (default 50) and scan errors in collapsed `<details>` sections.
- Recorded flows, when the scan replayed any: how each ended and what each scan step checked (`flowsMarkdown(result, { level? })`, also used by the MCP server's `get_report` markdown).
- `reportNote`: where to find the full HTML report (for example the artifact name).

Page content is untrusted here too. Every page-derived string is escaped: HTML special characters become entities, Markdown punctuation is backslash-escaped, selectors and URLs go in code spans with a fence longer than any backtick run and `|` escaped, newlines collapse to spaces, and `@` and `#` get a zero-width space so page text can't mention people or reference issues. `escapeMarkdown`, `markdownCode` and `markdownLink` are exported. Unit tests push HTML, link, image, table, heading and mention payloads through every field.

## HTML report

`toHtml(result, { rules?, artifactsDir?, maxScreenshots? })` returns one self-contained HTML file:

- **No external requests.** CSS and JS are inline, screenshots are embedded as `data:` URIs, and a Content-Security-Policy (`default-src 'none'; img-src data:; ...`) blocks anything else. `artifactsDir` is the folder that `evidence.screenshot` paths are relative to (the scan's `--out` folder); `memory:` artifacts and paths outside it are skipped. At most 200 screenshots are embedded (`maxScreenshots`).
- **Structure.** Skip link, `header`/`nav`/`main`/`footer`, one `h1`, h2 per tier, h3 per WCAG criterion, h4 per finding. A summary explains the tiers in plain words and counts findings by tier, by criterion (with W3C Understanding links) and by engine.
- **Fix guidance from `@clear-a11y/knowledge`.** For an axe rule we've written a page for (`docs/rules/static/<axe-id>.md`), "How to fix" shows that page's summary instead of axe-core's one-line description. A finding that merged overlapping rules shows our rule's page first ([ADR 0005](../../docs/adr/0005-overlapping-rules.md)). `fixGuideFor(finding)` returns the guide.
- **Each finding.** Tier badge with text, message, who it affects, how to fix, a fix guide link (the rule's page in our docs; for an axe rule without one, its Deque University page), selector, page URL with state and viewport, source location, engine and confidence, screenshot crop with descriptive alt text, and accessibility-tree, announcement, HTML and measurement evidence in `<details>`.
- **Voice commands.** A finding from engine-voice, or one the runner merged a voice rule into, shows the command a voice control user says ("Voice command", from `evidence.data.command` or `evidence.announcement`) and "What it reached": nothing, another control (by role and accessible name from `evidence.data.reachedControls`, followed by its selector, or by selector alone when the evidence has no role or name), or the controls that share the name (by role and accessible name from `evidence.data.matchedControls`, followed by the selector, or by selector alone). When `evidence.data.sameRoleRepeats` is false, it says that saying the control type ("click Checkout button") can tell them apart. A finding with `evidence.data.suggestedName` (`voice/no-match`, `at/label-in-name`) shows it as "Suggested name". The command is not repeated as a "Screen reader announcement".
- **Focus path.** A diagram scaled from the focus stops' rectangles: numbered stops and arrows between consecutive stops. Backward jumps are red **and** dashed **and** labelled "backward", and an ordered list gives the same path as text.
- **Reading order side by side.** A 1.3.2 finding that carries two orders (`at/reading-order`: `evidence.data.spokenOrder` and `visualOrder`, or the announcement when `spokenOrder` is missing; `at/announcement-order`: `spokenParts` and `visualParts`; `at/layout-table-reading-order`: `linearReading` and `columnOrder`) shows them as two ordered lists under h5 headings, next to each other, one column at 320 px. Each item is tagged in words with its place in the other order ("shown 3rd", "read 1st", "same place"), so the difference doesn't rely on colour. `orderComparisonOf(finding)` reads the orders. When the finding has a screenshot crop, `itemBoxes` and `screenshotClip` (engine-at records both), the crop gets each item's reading-order number drawn at its top left corner (`orderBadgesOf(finding)`): HTML numbers on an opaque background, `aria-hidden` because the alt text and the lists say the same.
- **Recorded flows.** When the result has `flows` ([docs/flows.md](../../docs/flows.md)), a "Recorded flows" section: each flow's result in words, the steps that ran (placeholders only), and for each scan step "Scanned by every engine", "Partly checked" or "Not scanned" as text, its findings linked, the engines that didn't run or finish and why, why replays were skipped and the controls left alone. `flowViews(result)` builds the same view as plain data.
- **Needs-review queue.** Every `needs-review` question as a fieldset with Yes/No radios. Answers are saved in the browser (`localStorage`, never sent anywhere) and can be exported with "Download answers (JSON)".
- **Report app.** With JavaScript, the report becomes a sidebar app (from `@clear-a11y/ui`): Findings in three panes, paged and grouped by problem, page or WCAG criterion; ⌘K / Ctrl+K search over an index built when the report is written; Review, Pages, Focus paths, Reading order, Flows and Since your last report as their own views. Old `#finding-N` links still work.
- **Progressive enhancement.** Everything is readable without JavaScript, in one long page. Printing always prints the full report.
- **Accessible by design.** AA contrast in light and dark mode (tokens are unit tested), visible focus, reflow at 320 px and 200% zoom, `prefers-reduced-motion`, print styles. CI scans a generated report with Clear A11Y itself and requires zero findings.

### Since your last report

When the result has a `retest` block (from `clear-a11y retest` or `scan --previous`), the HTML report starts with a "Since your last report" section: counts per status, every previous finding with what happened and its fix checks, and links to the new findings. `toText` and `toMarkdownSummary` show the same counts, and SARIF results get `baselineState` (`new`, `unchanged`, `updated`). See [docs/retest.md](../../docs/retest.md).

### Security

Page content is untrusted. Every page-derived string (messages, names, selectors, snippets, states, URLs) goes through one `escapeHtml`; only `http(s)` URLs become links; embedded images must be well-formed base64 PNG, JPEG or WebP. Unit tests feed `<script>`, `"><img onerror>`, `</style>` and `javascript:` payloads through every field.

See [docs/reports.md](../../docs/reports.md) for the reasoning behind these choices.

## Scan index

The scan index (`.clear-a11y/index.jsonl`, [RFC 0002](../../docs/rfcs/0002-scan-index-and-coverage.md)) lists every saved scan of a project, one JSON line each. It stays on your machine.

- `writeReports(result, dir, formats, { index: { path, entry, onWarning? } })` adds the scan once `report.json` is written. Build `entry` with `buildIndexEntry` from `@clear-a11y/runner`; the reporter fills in `report`, the path of `report.json` relative to the index's folder. It needs the `json` format. Adding the entry never fails the report write: a lock timeout or write error goes to `onWarning` (default `process.emitWarning`).
- `appendIndexEntry(path, entry)` appends one entry while holding a lock file, so several processes can write to the same index. It throws on an entry that doesn't match `ScanIndexEntrySchema` (`@clear-a11y/core`).
- `readIndex(path)` returns `{ entries, skipped }`: lines that don't parse (a crash mid-write) or don't match the schema are skipped and counted. A missing file reads as empty.

## Documentation

- Website: https://greenpioneersolutions.github.io/clear-a11y/ (why it matters, how it works, where it is going)
- Docs: https://greenpioneersolutions.github.io/clear-a11y/docs/ (report formats guide)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/reporter
