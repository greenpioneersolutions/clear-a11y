# @clear-a11y/runner

Orchestration for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y): crawler -> states -> engines -> findings. Apps (CLI, MCP, Action, server, desktop) call this package; they hold no detection logic.

## Install

```sh
npm install @clear-a11y/runner
npx playwright install chromium   # the browser it drives
```

## Usage

```ts
import { scan } from '@clear-a11y/runner';

const result = await scan({ targets: ['http://localhost:3000/'], outDir: '.clear-a11y' });
console.log(result.summary);
```

Pipeline per URL and viewport: load the page, discover states (menus, dialogs, error states), then for each state run read-only engines on a shared load and give every page-mutating engine a fresh load of the same state. Findings are deduplicated by stable id and the tier policy is applied (AI findings are never `violation` on their own).

Long-running callers (the API server, the desktop app) can pass `onProgress({ done, total, url })`, called before each page and once at the end, and an `AbortSignal` as `signal`: the scan stops before the next page and rejects.

## State pipeline

1. **Discover.** When the `states` engine is enabled (`config.engines.states`, default on; `only` must include `states` if given), the default discoverer `exploreStates` runs `discoverStates` from `@clear-a11y/engine-states` once per URL and viewport, on its own page load so the default state stays untouched. Pass `discoverStates` to plug in another discoverer, or `states: false` to scan the default state only.
2. **Replay.** For each discovered state and each engine, the runner loads the URL fresh, calls `stateMeta.replay(page)` and then the state's `verify(page)`. A state that fails to replay or verify is skipped and recorded in `errors` (`could not replay state: ...`).
3. **Analyze.** Engines get `ctx.state` (e.g. `menu:open#site-menu`) and `ctx.stateMeta` (`kind`, `triggerSelector`, `contentSelectors`, `replay`). Read-only engines share one replayed load per state; mutating engines each get their own. Engines that read observations (`readsObservations`, such as the AI judges) run last, on the shared load, with what the others recorded: at most 200 per page view ([ADR 0018](../../docs/adr/0018-engine-observations.md)). `engine-states` itself runs only in the default state.
4. **Join engines.** In the default state, when both the `states` and `keyboard` engines are on, one more step runs on pages that have a hover trigger (a read-only check on the already loaded page decides, so other pages skip the extra load). On its own fresh load, engine-states hovers the page's hover triggers and records the links that appear (`discoverHoverMenus`), then engine-keyboard tries to reach those links from the keyboard (`checkHoverLinks`) and reports the ones it can't as [`keyboard/hover-link-unreachable`](../../docs/rules/keyboard/hover-link-unreachable.md). It has its own budget (a quarter of `timeoutMs`, at most 20 s) and reports the rule incomplete when cut (ADR 0026). It reports as `engine-keyboard` (`src/hover-links.ts`).
   - **Tab walk at 320 px and 200% text** (#197, #198). When the `keyboard` and `visual` engines are both on, one more step runs on pages whose controls could change with the width or text size (a width media or container query, an inline script that reads sizes, or a focusable element in a box that hides its overflow). On its own fresh load it walks the Tab order with engine-keyboard's walker at the scan viewport, at 320 × 256 CSS px and with the browser's default text size doubled (CDP `Page.setFontSizes`), and reports controls the first walk reached that the others lose (no longer reached, or reached off screen, clipped, invisible or covered) as [`keyboard/reflow-tab-stop-lost`](../../docs/rules/keyboard/reflow-tab-stop-lost.md) (1.4.10) and [`keyboard/text-resize-tab-stop-lost`](../../docs/rules/keyboard/text-resize-tab-stop-lost.md) (1.4.4). A shown stop with the same name, or one of up to 3 new menu buttons or disclosures opened with Enter that shows the control, rules a loss out. Each walk has at most `keyboard.zoomWalkMaxStops` presses (default 60; `0` turns the step off) and the step has its own budget (60% of `timeoutMs`, at most 40 s); a capped or cut walk is reported incomplete for its rule (ADR 0026). `visual.reflow: false` or `visual.textResize: false` drops the matching walk. A 320 px loss that engine-visual already reports as `visual/reflow-content-lost` is folded into that finding (`evidence.data.tabWalk`, `foldTabWalkLosses`). It reports as `runner` (`src/tab-walk-zoom.ts`, browser half in `src/tab-walk-zoom-page.ts`).
   - **Menus opened at 320 px for lost content** (#197). When engine-visual and state discovery (`states`) are both on, after a page's engines ran, each `needs-review` [`visual/reflow-content-lost`](../../docs/rules/visual/reflow-content-lost.md) finding (links, buttons or fields gone at 320 CSS px) is checked against the menus people get at that width. On a fresh load at 320 × 256 CSS px (named after the scan viewport, so `states.viewports` still applies), engine-states' `discoverStates` finds what opens there (at most 8 states, no forms submitted), and up to 4 menus, dialogs, disclosures and popovers are replayed, each on its own fresh load with the state's own `open` and `verify`. The in-page check (`shownItems`) counts a missing item as back when it shows, or a link to the same address or an item with the same name shows. Every listed item back: the question is dropped and listed in `resolved` with a runner pass record (`mechanism: 'menu-replay'`, ADR 0003 Amendment 5). Items still missing after a menu opened (engine-states' `menu` kind, or a dialog, disclosure or popover whose trigger is named like a menu button): the finding becomes `likely`, keeps engine-visual as its engine, and gets `evidence.data.menuReplay`. Anything else (nothing opens, no menu among the states, more than 4 such states, a replay cut by the budget, a list of 20 items that may be cut) keeps the question. `violation` and `likely` findings are never changed. Discovery and replays share a budget per page view (half of `timeoutMs`, at most 30 s); a failure keeps the findings and is logged. It runs after the Tab-walk losses are folded into visual's finding, so a settled question takes those losses with it (`src/reflow-menu.ts`, browser half in `src/reflow-menu-page.ts`).
   - **Screen reader navigation past the repeated block** (#206). When the `keyboard` and `at` engines are both on, one more step runs in the default state at the first viewport, on pages with five or more links, selects or buttons and a heading. On its own fresh load it walks the Tab order with engine-keyboard's walker (30 stops) and reads the leading block the way [`keyboard/skip-link-missing`](../../docs/rules/keyboard/skip-link-missing.md) does (`readLeadingBlock`). Only when the block has five or more stops, no skip control, no content before it and no `main` landmark after it, and a heading after its start is what kept engine-keyboard's question back, it presses "next heading" up to twice and "next main landmark" once from the top with engine-at's virtual screen reader (`readNavigationJumps`, `@clear-a11y/engine-at/screen-reader-nav`). A press that lands on content past the block (after the menu's last link, or outside the block's navigation container and after its start, not in navigation, banner, footer or complementary markup, with text) records a page-level pass for `keyboard/skip-link-missing`, SC 2.4.1, on `html` (`mechanism: 'heading-navigation'` or `'main-navigation'`, with the presses and the landing; ADR 0003 Amendment 6, Proposed), so the 2.4.1 diagnostic counts the mechanism as verified. When no press gets there and the only headings after the block's start are in the menu (its navigation container, before its last link), the heading engine-keyboard counted is no way past the menu, so the step asks `keyboard/skip-link-missing` (`needs-review`, confidence 0.5) on the container, with the block as its focus path, the menu's headings in `evidence.data.menuHeadings` and where each command landed in `evidence.data.screenReader`. Findings and passes report as `runner`; a page the virtual screen reader can't run on gets the question from the page facts alone and no pass (`src/bypass-navigation.ts`, browser half in `src/bypass-navigation-page.ts`).
5. **Dedupe.** A finding from a replayed state is dropped when the default state of the same page and viewport already has a finding with the same rule and selector (`dropStateDuplicates`), so a barrier visible everywhere is reported once.
6. **Settle axe's scrolling boxes.** After the dedupe, `settleScrollRegions` (`src/scroll-regions.ts`) turns axe's `static/scrollable-region-focusable` `violation` into `needs-review` on a box engine-keyboard's Tab walk reached and scrolled with an arrow key although it has no `tabindex` (a `keyboard/scroll-region-reached` pass): the result depends on the browser, since Safari doesn't focus such boxes. Those passes are then left out of `resolveWithPasses`, so they never drop a finding ([rule page](../../docs/rules/static/scrollable-region-focusable.md#how-clear-a11y-settles-it)).

Cost grows with states x engines x viewports; `config.states.maxStates` (default 10) caps states per page and viewport.

## Recorded flows

`scan` replays the recorded flows named in `config.flows.files` (the CLI's `--flow` adds to it) or passed inline as `flows` ([ADR 0035](../../docs/adr/0035-recorded-flow-format.md), [ADR 0036](../../docs/adr/0036-flow-credentials.md), [user guide](../../docs/flows.md)), after the listed URLs and any crawl:

1. **Before the scan** (`setupFlows`, `src/flow-run.ts`): reads and validates each flow file (`parseFlow`), reads the secrets file only when a flow uses `${secret:}` (`readFlowSecrets`: refused when `git ls-files` tracks it or `git check-ignore` wouldn't ignore it, or when other users can read it on macOS and Linux; only the names the flows use are kept), and resolves every placeholder (`resolveFlowValues`). A flow with a missing placeholder doesn't start; its record and a scan error name the placeholder. The values resolved become the run's redaction set, and the logger passes through it from then on (`redactingLogger`).
2. **Replay** (`runFlows`): each flow runs at each of its viewports, from `start`, in a fresh browser context (without `auth.storageState` when the flow sets `startSignedOut`), with `replayFlow` from `@clear-a11y/crawler`. The allowed origins are those of the run's targets plus `flows.allowOrigins` (`flowAllowedOrigins`).
3. **Scan steps** (`Scanner.scanFlowStep`): at each `scan` step the engines run with `ctx.state` `<flow id>/<label>`, `ctx.stateMeta.kind` `flow` and `ctx.flowStep` set. Which engine runs where is decided by `planFlowStep` (`src/flow-restore.ts`):
   - **Live page.** The read-only engines run on the live page, so the flow can go on from it. Engines that send page content to a model (AI judges and personas, `sendsPageContent`) never run at a flow step.
   - **Replays of the step** (ADR 0035, section 4). Loading a flow step's address again usually doesn't bring the step back, so engines that change the page run on a copy rebuilt by replaying the flow from its start up to the step in a fresh browser context (`createStepRestorer`). Only engines that declare `runsOnFlowSteps` (they never load `ctx.url` there: engine-keyboard, engine-visual, engine-at, engine-states and engine-widgets), state discovery (a `StateDiscoverer` with `runsOnFlowSteps`) and the joined checks with `runsOnFlowSteps` that `stepsWorthRunning` says the page needs (hover links, the Tab walk at zoom, bypass navigation) get replays (ADR 0035, Amendment 2). A step allows at most `config.flows.maxReplaysPerScan` replays (0 to 50, default 3, user config only), counting first pages, `ctx.restore` calls and failed replays. `planFlowStep` gives slots in `flowReplayOrder` (engine order, with engine-states then engine-widgets last), then discovery, then the joined checks: each gets its first page while the limit lasts, and the replays left are shared equally (`replayShares`, the remainder to the first slots). A slot may restore up to its first page, its share and what earlier slots left unused (`slotAllowance`, `carriedAfter`, `mayRestore`); a `ctx.restore` call past that returns undefined, and the runner records `cap` for the engine (or its rules) unless it reported the gap itself. Discovery keeps back the replays its kept states need (`discoveryMayReset`), keeps at most `FLOW_MAX_STATES` (3) states, and each kept state is scanned on its own replay with the state's replay and verify on top, by the engines that change the page except engine-states and engine-widgets, labelled `<step state>><state id>`. `ctx.restore` makes its new page `ctx.page` (`reloadPageView` in `@clear-a11y/browser` wraps it). Time waiting for it is measured by `timedRestore` (`restoreWaitMs`) and left out of engine time budgets (`deadlineIn`, `pastDeadline`, and `withTimeout`'s extra time). Each step record holds `replays: { limit, used, failed }`, and before the run `replayWarning` logs flows that may replay more than 3 times at a step. Replay pages are closed as soon as their slot is done (`StepRestore.release`). Every replay keeps the flow's guards: the allowed origins are checked before it starts, after each of its steps and when it ends, and it must end at the address the flow itself reached (`replayedPageProblem`); it types values only through `replayFlow`'s checks; it runs within the step's replay deadline and the flow's abort signal; a replay that fails is closed at once and still counts. After an engine runs, a replayed page that left the allowed origins or the step's address drops that engine's findings (a scan error says why). Every context a step's replays opened is closed when the step's scan ends, after any replay still running (`StepRestorer.close`), and a late `ctx.restore` call (from an engine that timed out) opens nothing.
   - **No replays after a commitment** (ADR 0035, Amendment 1). `stepReplays` gives a step no replays when the flow file doesn't set `restore` and an earlier step could commit something on a replay (`riskyStepBefore`, `flowStepRisk` in core). That is a click, or Enter or Space on a target, whose name in the flow file or as read in the live run is commit-like (`isCommitLikeName`). It is also any step the check can't judge: no name read, a key press without a target, or Enter or Space in a form field. During the live run, `replayFlow`'s `onControl` records what each clicked or pressed element showed (`FlowControlSeen`); that page data is only compared, never logged. The reason goes in the step's `replaysSkipped` and a warning. An explicit `"restore": "replay"` replays anyway.
   - **Time.** Each step's replays have their own deadline, `timeoutMs` per replay from when the engines on the live page finish (`stepReplayBudgetMs`, `StepRestore.start`), and the flow's own deadline moves later by the time past the step's `timeoutMs` that went to replays, at most one `timeoutMs` more than the replay budget (`flowDeadlineExtensionMs`), so replay work never takes the later steps' time.
   - **Not run.** With `"restore": "none"` no replay is made. Engines that change the page and aren't replayed (no `runsOnFlowSteps`; no first page left; a failed replay), state discovery without a first page (listed as `engine-states`) and joined checks without one (listed by their `flowName`: `hover-links`, `tab-walk-zoom`, `bypass-navigation`, with an entry per rule in `ruleIds`) are listed in `incompletePages` (`incomplete`) and in the step's `enginesNotRun`, so the report shows the gap. Route-title checks, the menu pass at 320 px, cross-page comparisons and nested states stay off at flow steps.
   - engine-states' `surveyFlowControls` lists, without touching the page, the controls the explorer would never press there (destructive or commit-like names) as `skippedControls`. A flow that types a value from a placeholder stores no screenshots, on the live page or on a replay. The URL is read before and after the engines run; if it left the allowed origins or changed, the step's findings are dropped and the flow stops (`pageChangedProblem`). Each flow and viewport has a time budget of `timeoutMs` × (1 + scan steps) for its own steps (`flowBudgetMs`), passed to `replayFlow` as `deadline`, plus each step's replay budget.
4. **Result**: flow findings, pages, errors and gaps join the scan's; `ScanResult.flows` holds one record per flow and viewport (`FlowRun`: steps run with placeholders only, status, where it stopped and why, each scan step). The whole result then passes through the redaction set (`redactScanResult`): every resolved value, in any case and in its URL-encoded, HTML-escaped and whitespace-collapsed forms (`redactionForms` in core), becomes `[redacted]`, and a finding whose fields changed gets its id computed again from the redacted fields, so ids don't change with a password. `formatFlowSummary` gives the CLI one line per flow.

## Page titles across pages and routes

Some 2.4.2 checks need more than one page view, so the runner runs them (#203). Their findings name `runner` as their engine (it produced them; the rule ids stay under `at/`, next to engine-at's one-page title rules), and they run only when engine-at is part of the scan. Per-page findings that the site pass collapses keep the engine of the finding it keeps.

- **Titles per page.** In the default state of the first viewport, the runner reads each page's title, main heading and a hash of the start of its main text (`PageScanResult.titleViews`).
- **Shared titles.** After the last page, `siteTitlePass` (in `collectScan`, so `scan`, `scanUrls` and `retest` all run it) groups pages by title and asks one [`at/page-title-duplicate`](../../docs/rules/at/page-title-duplicate.md) question per title shared by different pages (addresses that differ only by query string or fragment are one page) whose heading or text differs.
- **One question per shared title.** Per-page title findings that judge the same title on several pages (`at/page-title-site-name-only`, `at/page-title-multiple`, `at/page-title-route-unchanged`; see `COLLAPSIBLE_TITLE_RULES`) become one finding on the first page, naming every page (`collapseTitleQuestions`).
- **What other pages call a page.** With the title view, the runner reads each page's links and their text with `@clear-a11y/crawler`'s `readPageLinks` (`PageScanResult.pageLinks`). After the site title pass, `incomingLinkTitlePass` (`src/incoming-link-titles.ts`) gathers, for each scanned page, the texts of links on other scanned pages that point at it. Title findings about a page get them as `evidence.data.incomingLinks`, before their question and as a suggested title in their fix; a page with no title finding whose title shares no word with its main heading or any describing link text gets one [`at/page-title-unlike-links`](../../docs/rules/at/page-title-unlike-links.md) question. Nothing is fetched, and no finding is dropped, settled or changed in tier.
- **Stale route titles.** A step like the hover-link check (`src/route-titles.ts`) runs on a fresh load of pages that have a script and a link to another route. A window-level click listener cancels the clicks the page's script doesn't take; the first link a client-side router takes is followed, and a new address and heading with the old title is [`at/page-title-route-unchanged`](../../docs/rules/at/page-title-route-unchanged.md). Its budget is a quarter of `timeoutMs`, at most 10 s.

- **Recorded steps.** Flows someone else drives record their views with `@clear-a11y/crawler`'s `TitleRecorder` (address, title, heading, content hash, and a new document or a client-side route change). `staleTitleFindings(steps)` reports `at/page-title-route-unchanged` for each client-side step that kept the step before's title, and `titleViewsOfSteps(steps)` turns steps into views for `siteTitlePass`. `@clear-a11y/playwright` uses both: per test for stale titles, and across every test in its reporter. `titleChecksSelected(config.engines, only)` says whether engine-at, and so the title checks, is part of a scan.

`scanUrl` alone (live mode, repo story scans) never compares pages. The benchmark runs the comparison on each fixture page set (pages in a folder inside an area, `at/page-title-duplicate/*.html`), as if the set were one scan (`applySitePasses`).

## Blocks repeated across pages

2.4.1 Bypass Blocks is about blocks repeated on several pages, and engine-keyboard sees one page, so its [`keyboard/skip-link-missing`](../../docs/rules/keyboard/skip-link-missing.md) stays a question (#206). When engine-keyboard is part of a scan, the runner reads the names of each page's links and controls once, in the default state of the first viewport (`PageScanResult.controlNames`). After the last page, `repeatedBlockPass` (in `collectScan`, next to the title pass) compares each question's block with the other pages of the same origin:

- on another page too (80% of its distinct names): `likely`, with `evidence.data.repeatedOn`; the finding keeps engine-keyboard as its engine;
- on none of two or more other pages that share a site template (`templatePages`: three or more names in common with another of them, so unrelated pages on one origin don't count): dropped and listed in `resolved`, settled by a pass record from engine `runner` (`mechanism: 'not-repeated'`, [ADR 0003 Amendment 3](../../docs/adr/0003-engine-pass-records.md));
- otherwise unchanged.

The benchmark runs it on fixture page sets too (`applySitePasses`). `runBypassDiagnostic` runs the W3C ACT atomic rules for each bypass mechanism as an unscored diagnostic (`bench:run -- --suite=external` writes `bench-results/external/bypass-diagnostic.md`).

## Link destinations as evidence

engine-at sees one page, so its 2.4.4 link findings can't say what a link opens (#195 item 5). After the last page, `linkDestinationPass` (in `collectScan`, after the bypass pass, when engine-at runs) looks each link finding's destinations up among the title views the scan already read (title, main heading, content hash). Only pages the scan visited are used: nothing extra is fetched, so the scan stays inside the target list. Addresses are compared by document (`documentKey`: the normalization engine-at uses, without the fragment).

- [`at/link-same-name-different-destination`](../../docs/rules/at/link-same-name-different-destination.md): every destination visited, as different documents without a fragment, and all one page (same main heading, same title, same content hash where both have one): dropped and listed in `resolved`, settled by a pass record from engine `runner` (`mechanism: 'same-destination-page'`, [ADR 0003 Amendment 4](../../docs/adr/0003-engine-pass-records.md)). Every destination visited with its own main heading: the question stays `needs-review`, names the headings, and its confidence becomes 0.7.
- That rule, [`at/link-text-generic`](../../docs/rules/at/link-text-generic.md) and [`at/link-purpose-unclear`](../../docs/rules/at/link-purpose-unclear.md): each visited destination goes into `evidence.data.destinationPages` (`url`, `title`, `heading`), and the fix suggests link text from the destinations' headings (or titles), leaving out the name the link already has (`suggestedLinkTexts`).

Findings keep engine-at as their engine, tiers never go up, and only `needs-review` questions are dropped. The benchmark's `applySitePasses` runs it on fixture page sets too, after the bypass pass (so `fixtures/site/at/link-destination/` is scored with the destinations' headings), and the runner integration test covers it on the same set.

## Consistency across pages

3.2.3 Consistent Navigation, 3.2.4 Consistent Identification and 3.2.6 Consistent Help are about the same things appearing the same way on every page, so one page view can't judge them (#119 part A). When engine-at is part of a scan, the runner reads each page once, in the default state of the first viewport (`readConsistencyView`, `PageScanResult.consistencyViews`): every link and button (where it goes, the image it shows when it shows no text, its accessible name, and whether it is in the page's repeated parts: outside `<main>`, or in a header, nav, footer or aside on a page without one), and every navigation landmark's links in order. After the last page, `siteConsistencyPass` (in `collectScan`, after the link-destination pass) compares the pages of each origin:

| Rule                                                                                       | WCAG  | Tier           | Catches                                                                                                                           |
| ------------------------------------------------------------------------------------------ | ----- | -------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| [`at/navigation-order-inconsistent`](../../docs/rules/at/navigation-order-inconsistent.md) | 3.2.3 | `likely`       | A navigation repeated on several pages (3 or more shared links) lists the links it shares in a different relative order           |
| [`at/identification-inconsistent`](../../docs/rules/at/identification-inconsistent.md)     | 3.2.4 | `likely`       | A link to the same place in the repeated parts of pages has names with no word in common ("Basket", "Your bag")                   |
| [`at/icon-name-inconsistent`](../../docs/rules/at/icon-name-inconsistent.md)               | 3.2.4 | `needs-review` | The same icon on icon-only controls named differently, when no shared destination ties them                                       |
| [`at/repeated-control-unnamed`](../../docs/rules/at/repeated-control-unnamed.md)           | 3.2.4 | `needs-review` | A link or button on several pages with no accessible name on any of them (W3C BAD's image menu)                                   |
| [`at/help-order-inconsistent`](../../docs/rules/at/help-order-inconsistent.md)             | 3.2.6 | `likely`       | A help, contact, FAQ, chat, phone or email link before the main content on some pages and after it on others, or in another order |

Where pages disagree, they are grouped by what they agree on, the largest group is the reference (on a tie, the group of the earliest page), and findings go on the other pages, naming the reference page. None of them is ever a `violation`: whether two controls do the same thing, and whether a change was the user's choice, needs a person. Findings name `runner` as their engine. A scan of one page compares nothing.

The benchmark runs the pass on fixture page sets (`applySitePasses`), and on the external sources whose folders are one site (`SITE_SOURCES`: W3C BAD's `before/` and `after/` pages, with `applyConsistencyPass`; ACT and GOV.UK folders hold unrelated pages).

## Multiple ways across pages

2.4.5 Multiple Ways asks for more than one way to find a page within a set of pages, so one page view can't judge it either (#119). `multipleWaysPass` runs in `collectScan` right after `siteConsistencyPass`, from the same page views (`readConsistencyView` also reads each page's search landmark or field and process-step markers, `PageConsistencyView.ways`). For each origin it leaves out pages that are a step in, or the result of, a process (`aria-current="step"`, "Step 2 of 4", checkout, payment and confirmation addresses or headings), keeps the largest group of pages that link to each other, and, when that group has **at least 3 pages** (`MIN_PAGES`), looks for a navigation block the pages share (3 or more links to the same pages on at least half of them), a search (a search landmark or field, or a link or button named Search) and a link to a site map, A–Z or site index. With none of them it asks one question for the site, on the page closest to the site root:

| Rule                                                                       | WCAG  | Tier           | Catches                                                                                |
| -------------------------------------------------------------------------- | ----- | -------------- | -------------------------------------------------------------------------------------- |
| [`at/multiple-ways-missing`](../../docs/rules/at/multiple-ways-missing.md) | 2.4.5 | `needs-review` | Linked pages of a site with no shared navigation block, no search and no site map link |

It is never a `violation`: links between related pages, a table of contents or a home page listing every page are ways too, and a person decides. Fewer than 3 linked pages of one site add nothing. The benchmark runs it with the consistency pass, on fixture page sets (`applySitePasses`) and on W3C BAD's folders (`applyConsistencyPass`).

## Repo scans

`scanRepo({ path, config, repo })` scans a source repo: static lint from `@clear-a11y/repo`, then the runtime layer. With a built Storybook (or `repo.storybookUrl` on localhost) every story's `iframe.html?id=<id>&viewMode=story` goes through the same pipeline (the scanner waits for `#storybook-root` to render via the `prepare` hook); with `repo.boot: true` the dev server is started, crawled same-origin and always stopped. Runtime findings are mapped to source (attributes and React debug info read from the live page, then literal search, then the story file) and merged with the static ones into one `ScanResult`. `result.runtime` says what ran. See [docs/repo-scanning.md](../../docs/repo-scanning.md).

```ts
import { scanRepo } from '@clear-a11y/runner';

const { result, runtime } = await scanRepo({ path: './my-app' });
console.log(runtime.mode, runtime.stories, result.summary);
```

## App scans

`scanApp({ config, outDir?, log?, recordDir?, signal?, onScreen? })` scans a native iOS or Android app. It reads `config.native` (the app id, an optional build to install, the platform, the Appium URL and the deep links to scan), drives the app through an [Appium](https://appium.io/) server you run, captures each screen (accessibility tree, screenshot, larger text, landscape, and on Android an optional keyboard walk and TalkBack pass) and runs the native engines on it: `engine-native` and, when an AI provider is set, the native label judge. It returns a normal `ScanResult`, so reports, `diff` and analytics work as for web scans. Each screen has its own time limit (`native.timeoutMs`); a screen that fails is recorded in `errors` and the scan goes on.

```ts
import { resolveConfig } from '@clear-a11y/core';
import { scanApp } from '@clear-a11y/runner';

const config = resolveConfig({
  native: {
    appId: 'com.example.shop', // Android package name or iOS bundle id
    app: 'build/app-release.apk', // optional: install this build first
    screens: ['myapp://home', 'myapp://cart'], // deep links, one per screen
  },
});
const result = await scanApp({ config, outDir: '.clear-a11y' });
console.log(result.summary);
```

With `recordDir`, every screen capture is also saved to `<recordDir>/<platform>/<screen>/`. `scanCaptures(captures, { config })` scans saved captures again without a device or Appium (the benchmark's native layer does this); load them with `loadCaptures(dir)` from `@clear-a11y/device`. See [docs/native.md](../../docs/native.md).

## Retest

`allRules()` includes the AI judges' rules (tier `likely`). URL scans put the AI judges' pass records in `ScanResult.checked` ("checked: sufficient", [ADR 0017](../../docs/adr/0017-ai-set-judges.md)).

`retest({ previous, previousFile, review?, targets?, repoPath?, config })` retests a previous `ScanResult`: it re-opens the previous pages, states and viewports (or re-lints the repo), finds each finding's element again (selector, source location, role and name, text), re-runs the rules and the fix verifiers (`FIX_VERIFIERS`, for example `clickNotFocusableVerifier`), and returns a normal `ScanResult` with a `retest` block: one status per previous finding and the new finding ids. With `targets` it scans those instead (`scan --previous`). `parseReviewExport` reads the manual findings of a guided-review export. See [docs/retest.md](../../docs/retest.md) and [ADR 0016](../../docs/adr/0016-retest-status-model.md).

## Benchmark

Also contains the benchmark scoring used by `clear-a11y bench` and `pnpm nx run bench:run`: `runFixtureBenchmark`, `scoreBenchmark`, `benchmarkToMarkdown`, plus the repo layer (`runRepoBenchmark`, `scoreRepoBenchmark`, `repoBenchmarkToMarkdown`), which runs `scanRepo` on `fixtures/repos/*` (never booting a dev server) and matches source issues by file, line (±2) and WCAG SC, and Storybook story issues by story id, selector and WCAG SC.

The engine registry lives in `src/engines.ts`: one line per engine.

## Keyboard walk

`keyboardWalk(url, { viewport?, maxStops?, timeoutMs?, session? })` loads a page and presses Tab through it with engine-keyboard's walker, returning every stop (`selector`, `role`, `name`, `rect`, `backward`), the `backwardJumps`, how the walk ended (`wrapped`, `cycle`, `max`, `frame`) and the `cycle` members. It describes the focus path without creating findings; the MCP server's `keyboard_walk` tool uses it so apps never touch engine internals.

## Persona agents

When `config.personas.tasks` is non-empty, the registry adds the `persona` engine from `@clear-a11y/ai` (registry key `personas`, so `only: ['personas']` runs it alone). It mutates the page, runs only in the default state, and runs each task whose `match` fits the URL on a fresh load. Blocked tasks become `persona/task-blocked` findings from `persona-keyboard-only`, `persona-screen-reader` or `persona-voice-control`, which the tier policy treats as AI-tier (never `violation`). The AI planner gets a provider only when `ai.provider` is set. See [`docs/personas.md`](../../docs/personas.md).

`runFixtureBenchmark({ personas })` passes persona tasks to the scan; `bench:run` loads `fixtures/personas.json`.

## Scan index entries

`buildIndexEntry(result, { source, target, narrowed?, optIn, scanId? })` builds the scan index entry ([RFC 0002](../../docs/rfcs/0002-scan-index-and-coverage.md)) for a scan, without its report path: pass it to `writeReports` in `@clear-a11y/reporter` (option `index`), which fills that in and appends it. `pages` lists the page views every engine finished cleanly, by the same rule as run analytics (`pageViewCoverage`, `coveredPageKeys`); `incomplete` lists the rest. At most 5000 page views are kept (`pagesTruncated`).

## Page samples

`sampleSite(site, config, { seed, perTemplate?, essential?, randomShare?, urls? })` proposes a WCAG-EM style page sample (#183): it finds the pages like `discoverPages` (or takes `urls`), loads each page once for its links and DOM skeleton, and calls `proposeSample` from `@clear-a11y/crawler`. Essential pages and listed URLs must be on the site's origin. The result adds `discovery` and `unreadable` (pages that didn't load). `clear-a11y sample` calls it.

## Documentation

- Docs site: https://greenpioneersolutions.github.io/clear-a11y/ (architecture, configuration reference, rules)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/runner
