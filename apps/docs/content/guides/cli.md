---
title: CLI guide
description: Everyday use of the clear-a11y command line - scanning sites, viewports, crawling, config files, engines and CI.
---

The main `clear-a11y` commands: `scan` finds barriers, `report` re-renders a saved report, `watch` re-scans your local dev server as you edit, `diff` compares two saved reports, `retest` checks your fixes, `review` runs a guided manual review, `explain` explains a rule or WCAG criterion, `issues` files tickets, `fix` drafts verified fixes, `connect` runs the engine for the Chrome extension, `bench` scores Clear A11Y against a fixture site (or your own audit with `bench import-audit`), and `analytics` builds a dashboard from your server's run analytics. This guide covers everyday use; every option is listed in the generated [CLI reference](/reference/cli/).

Until the first release, run it from a clone as `node apps/cli/dist/main.js` (or `pnpm nx run cli:scan -- <url>`) after `pnpm nx run cli:build`. The examples below write `clear-a11y` for short.

## Scan a site

```sh
clear-a11y scan http://localhost:3000/
clear-a11y scan http://localhost:3000/ http://localhost:3000/checkout   # several pages
clear-a11y scan http://localhost:3000/ --crawl --max-pages 50           # follow same-origin links
```

Only the URLs you list are scanned. With `--crawl`, Clear A11Y also follows links on the same origin, up to `--max-pages` (20 by default). It never scans a site you didn't point it at.

For every page, Clear A11Y:

1. runs **axe-core** on the page as it loads;
2. **explores hidden states**: opens menus, dialogs, accordions, tabs, tooltips and popovers, and puts forms into their error state;
3. runs every engine on each state: **keyboard** (focus order, focus visible, traps, skip links), **visual** (reflow at 320 px, text resize and spacing, real-pixel contrast, target size, hover content), the **accessibility tree** (names, roles, states, error messages, announcements, and a virtual screen reader), **ARIA widget** keyboard patterns and **voice control** (can each control be reached by saying its visible label).

Duplicates found in several states are merged, so one barrier is reported once.

## Viewports

```sh
clear-a11y scan http://localhost:3000/ --viewport desktop,mobile
clear-a11y scan http://localhost:3000/ --viewport 1024x768
```

`desktop` is 1280×800, `mobile` is 375×812 and `reflow` is 320×256 (the size WCAG's reflow criterion uses). The visual engine always checks reflow at 320 px wide, even with the default desktop viewport.

## Dark mode

```sh
clear-a11y scan http://localhost:3000/ --color-scheme light,dark
```

Scans run in the light colour scheme, the way the browser loads a page by default. Many people turn on dark mode in their system settings, and a site's dark palette (its `@media (prefers-color-scheme: dark)` styles) can fail where the light one doesn't: grey text that is hard to read on a dark background, or a focus outline that disappears into it.

With `--color-scheme light,dark` (or `"colorSchemes": ["light", "dark"]` in the config file), each page is loaded again at each viewport with dark mode emulated, and the checks where colours matter run a second time: text contrast (1.4.3), links told apart by colour only (1.4.1), non-text contrast (1.4.11) and focus visible (2.4.7). They come from axe-core, the visual engine and the keyboard engine; the other engines and checks run once, in light. Findings from the dark pass have the state `color-scheme:dark`, so the same element can have one finding in each scheme. When the dark pass measures exactly what the light pass measured (the page looks the same in both), only the light finding is kept.

The dark pass covers each page as it loads. Menus, dialogs and other states the explorer opens, and recorded flows, are scanned in light only. It adds about three page loads per page and viewport; each pass's time is in the log (`dark colour-scheme pass`). It's off by default, so a scan without the option costs the same as before.

## Reports

```sh
clear-a11y scan http://localhost:3000/ --format json,sarif,html --out reports
clear-a11y report reports/report.json --format html --out site
```

`json` is the canonical report, `sarif` is for GitHub code scanning and IDEs, and `html` is a single accessible page with screenshots, focus-path diagrams and a review queue. See [Reports](/guides/reports/). Add `--json` to print the JSON to stdout instead of a summary, and `--no-screenshots` to skip screenshot crops.

## Watch mode while you work

```sh
clear-a11y watch . --url http://localhost:3000/ --routes a11y-routes.json
clear-a11y watch ./my-app --boot                      # start the repo's dev script (runs repo code)
clear-a11y watch . --url http://localhost:5173/ --engines static,keyboard --route /,/checkout
```

`watch` watches your source folders. When you save a file, it waits for the burst of changes to settle (`--debounce`, 300 ms), works out which routes the files affect, re-scans **only those routes** on your dev server, and prints what is new and what is fixed:

```text
Watching src for changes. Scanning http://localhost:3000/. Press Ctrl+C to stop.
[09:15:02] Initial scan -> scanning /, /checkout
[09:15:09] Scanned /, /checkout in 6.8s
First run: 3 finding(s) (2 new violations)
...
[09:16:40] src/pages/checkout/PayButton.tsx changed -> scanning /checkout
[09:16:44] Scanned /checkout in 3.9s
1 new, 1 fixed, 2 recurring (1 new violation)

New (1)
  + violation    static/button-name  #pay
      Button has no accessible name.
      WCAG 4.1.2 · /checkout
```

- **Which routes:** a route map (`--routes`, the same JSON as the GitHub Action's `routes` input: source globs to site paths), plus the Next.js `app/` and `pages/` conventions when Next.js is detected. A change that maps to no route (a shared stylesheet, say) re-scans the `--route` list (default `/`). Every known route is scanned once at the start, so later changes have something to compare with.
- **Localhost only.** `--url` must be a dev server on this machine (`localhost`, `127.0.0.1` or `::1`). Use `scan` for anything else. `--boot` starts the repo's `dev` (or `start`, `serve`) script for you; that runs the repo's code, so use it only for repos you trust.
- **Fast by default:** no crawling, no screenshots (add `--screenshots`), one browser kept open between runs. Narrow it further with `--engines`.
- After every run, `report.json` with the latest result of every route is written to `--out` (default `.clear-a11y/watch`), so `clear-a11y report .clear-a11y/watch/report.json` renders the HTML report at any time. `--json` prints one JSON object per event for editor integrations.

Watch mode runs the same Playwright engines as `scan` (keyboard, states, reflow, contrast, the accessibility tree). It does not inject anything into your app's pages.

## Compare two scans

```sh
clear-a11y diff reports/monday/report.json reports/tuesday/report.json
clear-a11y diff before.json after.json --fail-on violation   # exit 1 on a new violation
clear-a11y diff before.json after.json --json                # the full diff as JSON
```

`diff` matches findings by their stable id (rule, element, page, state and viewport) and sorts them into three groups:

- **new**: in the newer report only;
- **fixed**: in the older report only, and the newer scan checked the same page, state and viewport with the same engine;
- **recurring**: in both.

A finding that is missing from the newer report because its page was not scanned again (or failed to load, or its engine errored there) is **not** called fixed. It is counted as "not re-checked" instead, so a partial scan never claims a fix it did not see. `--fail-on` here looks only at new findings, which makes `diff` useful as a "no new barriers" gate in CI.

## Retest after fixing

```sh
clear-a11y retest reports/report.json --out reports-2 --format json,html
clear-a11y scan http://localhost:3000/ --previous reports/report.json   # scan and compare in one step
```

`retest` re-opens the pages of a previous report, finds each element again, re-runs the rule and the checks that prove the recommended fix, and gives every earlier finding a status: resolved, resolved differently, still open, changed, element removed or not verifiable. The new report starts with a "Since your last report" section. Add `--review <file>` to retest a guided review's manual findings too. No AI and no database are needed. See [Retest](/guides/retest/).

## Scan history

Every scan you save is listed in the project's scan index, so you can see what you scanned, when, and where its report is:

```sh
clear-a11y history
clear-a11y history --url http://localhost:3000/checkout --since 2026-12-01
clear-a11y history --source retest --json
```

```text
2 scans in .clear-a11y/index.jsonl, newest first.

2026-12-10 14:03 UTC  retest  url  narrowed to pages
  http://localhost:3000/checkout
  0 violation, 1 likely, 0 needs review
  Report: .clear-a11y/retest/report.json

2026-12-09 09:41 UTC  cli  url
  http://localhost:3000/ and 4 more
  3 violation, 2 likely, 1 needs review
  Report: .clear-a11y/report.json
```

- **What is recorded.** `scan`, `retest` and `watch` add one line to `.clear-a11y/index.jsonl` (in the folder you run the command from) each time they save a `report.json`: when the scan finished, which entry point ran it (`cli`, `retest`, `watch`...), whether it was a URL, repo or app scan, the page views (URL, state and viewport) every engine finished, findings by tier, and the path of the report relative to the index. `scan --previous` is recorded as a retest. A `watch` session adds an entry for each re-scan, listing only the routes that run scanned. The [GitHub Action](/guides/github-action/) writes no index.
- **Filters.** `--source` (an entry point), `--target` (`url`, `repo` or `app`), `--url <prefix>` (any page view whose URL starts with it) and `--since <date>` (`YYYY-MM-DD`, read as UTC midnight, or an ISO date-time). `--json` prints the matching entries as a JSON array, newest first.
- **Another index.** `--index <file>` reads a different index file. Otherwise `history` uses `index.path` from `--config`, or `.clear-a11y/index.jsonl`.
- **Pruning.** `clear-a11y history prune` removes entries whose `report.json` no longer exists, for example after you deleted an old report folder. `--before <date>` also removes entries of scans that finished before that date. Reports themselves are never deleted. Pruning rewrites the file under the same lock scans use, so a scan finishing at the same time is not lost.

The index is plain JSON lines. Several scans can add to it at once (a `watch` session and a `scan`, say): each one waits briefly for a lock file, `index.jsonl.lock`. If the entry can't be added, the scan prints a warning and still writes its report. A line left half-written by a crash is skipped and reported on stderr by `history`.

The index lists the URLs you scanned, like the reports next to it, and never leaves your machine. Keep `.clear-a11y/` out of version control by adding it to `.gitignore`. To keep no index, set `"index": { "enabled": false }` in the config file; to keep it elsewhere, set `index.path` (relative to the folder the command runs in).

## Explain a finding's rule or a WCAG criterion

```sh
clear-a11y explain keyboard/focus-not-visible
clear-a11y explain 2.4.7
clear-a11y explain focus visible
```

Prints what a rule checks, why it matters, how to fix it with code, a correct-pattern example page and how to verify the fix; or, for a WCAG 2.2 success criterion, its level, W3C Understanding link, the rules that test it and whether automated coverage exists. It works offline and never calls a model. Add `--json` for structured output. Coding agents get the same answers from the [MCP server](/guides/mcp/).

## Choose engines

```sh
clear-a11y scan http://localhost:3000/ --engines static,keyboard
```

Engine keys: `static`, `keyboard`, `states`, `visual`, `at`, `widgets`, `voice`, `pdf` (off unless turned on; needs [veraPDF](/guides/pdf/)), plus `ai` and `personas` when configured. You can also switch engines off in the config file (`"engines": { "visual": false }`).

## Config file

Put options you use every time in a JSON file and pass it with `--config`:

```json
{
  "targets": ["http://localhost:3000/", "http://localhost:3000/checkout"],
  "viewports": [
    { "name": "desktop", "width": 1280, "height": 800 },
    { "name": "mobile", "width": 375, "height": 812 }
  ],
  "output": { "dir": "reports", "formats": ["json", "html"] },
  "failOn": "violation"
}
```

```sh
clear-a11y scan --config clear-a11y.json http://localhost:3000/about
```

Flags override the file. Every option is listed in the [configuration reference](/reference/configuration/), including `index.enabled` and `index.path` for the [scan history](#scan-history).

## Pages behind a login

Save a logged-in session with Playwright (a storage-state file) and point `auth.storageState` at it in the config file. Never commit that file: it contains your session cookies.

## Recorded flows (sign-in, checkout)

`--flow flows/checkout.flow.json` replays a recorded journey after the listed URLs and scans the page at each of its `scan` steps. To make a flow from a recording in Chrome DevTools' Recorder panel (Export > JSON):

```sh
clear-a11y flow import checkout.json -o flows/checkout.flow.json
```

The conversion is offline and nothing in the recording runs. Typed text is never copied: each field gets a `${secret:name}` placeholder. Steps a flow can't express are written as TODO steps, and the flow won't run until you replace them (the command exits `1`). Read the flow before you use it. Details: [Recorded flows](/guides/flows/).

## Review findings on the live page

`clear-a11y review` opens the scanned pages in a real browser window and highlights each finding, so a tester can agree or disagree in one keystroke, log issues the scan missed and export an audit report:

```sh
clear-a11y review .clear-a11y/report.json --tester "Sam Rivera"
clear-a11y review http://localhost:3000/                       # scan first, then review
clear-a11y review .clear-a11y/review/<session id>              # resume
clear-a11y review .clear-a11y/report.json --import-answers clear-a11y-review-answers.json --no-browser
clear-a11y review .clear-a11y/review/<session id> --export-missed missed-drafts   # fixture drafts of issues you logged
clear-a11y review audit-2/report.json --out .clear-a11y        # after a retest: earlier verdicts carry over where nothing changed
clear-a11y review .clear-a11y/review/<session id> --reopen-carried                 # ask the carried questions again
clear-a11y review .clear-a11y/report.json --sample .clear-a11y/sample/sample.json   # walk a WCAG-EM page sample, page by page
```

See [Guided review](/guides/review/).

## Use it in CI

`--fail-on` sets the lowest tier that makes the command exit with code `1`:

```sh
clear-a11y scan http://localhost:3000/ --fail-on violation   # default: only deterministic barriers fail the build
clear-a11y scan http://localhost:3000/ --fail-on likely      # stricter
```

Exit codes: `0` success, `1` a finding at or above `--fail-on` (for `diff`: a new finding; for `issues`: a ticket could not be created, updated or closed; for `fix`: a location failed with an error), `2` usage or runtime error. On GitHub, prefer the [GitHub Action](/guides/github-action/), which scans only what a pull request changed and uploads SARIF.

## Scan a repo

Pass a directory instead of a URL to lint the source and scan its Storybook stories:

```sh
clear-a11y scan ./my-app
clear-a11y scan ./my-app --boot   # no Storybook: start the dev server (runs the repo's code)
```

See [Repo scanning](/guides/repo-scanning/).

## Scan a native app

Pass `app://` and the app's Android package name or iOS bundle id to scan a native iOS or Android app:

```sh
clear-a11y scan app://com.example.shop --app app-release.apk --screen myapp://home --screen myapp://settings
clear-a11y scan app://com.example.shop --platform ios --device "iPhone 16"          # already installed
clear-a11y scan app://com.example.shop --app app.apk --keyboard --explore --source-root ./src
```

Clear A11Y drives the app through [Appium](https://appium.io/) on an emulator, simulator or device that you start. Appium is not bundled: install it with its `uiautomator2` (Android) or `xcuitest` (iOS) driver and start it (`npx appium`). If Appium does not answer at `--appium-url` (default `http://127.0.0.1:4723`), the scan stops with a one-line message.

For each screen, Clear A11Y opens its deep link (or, with no `--screen`, the screen shown after launch) and checks it as it opens, at 200% text size and in landscape: labels, roles, reading order, target size, contrast, text scaling and orientation. Findings are reported on `app://<appId>/<screen>`, where the screen name is the link's last path segment.

| Option                      | What it does                                                                                                                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--app <path>`              | App build to install first: `.apk` or `.aab` (Android), `.app` (iOS simulator) or `.ipa`. Omit it when the app is already installed.                      |
| `--platform <android\|ios>` | The platform. Default: from the `--app` file extension.                                                                                                   |
| `--screen <link...>`        | Deep links to scan, one per screen. Repeat the flag for more screens.                                                                                     |
| `--appium-url <url>`        | The Appium server.                                                                                                                                        |
| `--device <name>`           | Emulator, simulator or device name. Default: the one Appium picks.                                                                                        |
| `--keyboard`                | Android only: walk each screen with an external keyboard (Tab) to check that every control is reachable, focus is visible, and there is no keyboard trap. |
| `--explore`                 | Tap each control once and also scan new screens it opens, within limits. It never types text.                                                             |
| `--screen-reader`           | Android only, opt-in: swipe through each screen with TalkBack and use what it says to confirm findings. Needs TalkBack on the emulator.                   |
| `--source-root <dir>`       | React Native source folder: findings on elements with a `testID` get the file and line that sets it.                                                      |
| `--record <dir>`            | Also save every screen capture (page source and screenshots) to this folder, so it can be scanned again without a device.                                 |

Except `--record`, these options also live in the `native` section of the config file (see the [configuration reference](/reference/configuration/)); flags win. Scan one app at a time, and don't mix an `app://` target with URLs or a repo path. `--previous <report.json>` retests an earlier app report: it scans the app again and gives each earlier finding a status. Pass the same `--screen` deep links as the earlier scan, since a report does not record them (see [Retest](/guides/retest/)).

## File tickets

```sh
clear-a11y issues .clear-a11y/report.json --tracker github --project acme/shop            # dry run
GITHUB_TOKEN=... clear-a11y issues .clear-a11y/report.json --tracker github --project acme/shop --create
```

`issues` files findings in GitHub Issues, Jira Cloud, Azure DevOps or a CSV file, never twice. Jira and Azure DevOps read their site address from the `tickets` section of a config file (`-c`). See [Ticket export](/guides/tickets/).

## Draft fixes

```sh
clear-a11y fix .clear-a11y/report.json --context                    # no model: fix context for your coding agent
clear-a11y fix .clear-a11y/report.json -c clear-a11y.json           # with fix.enabled and an AI provider
```

For repo findings, your own model drafts a patch and Clear A11Y keeps it only when a retest proves it. If the repo has moved since the scan, pass `--repo <path>`. See [Fix pull requests](/guides/fixes/).

## Chrome extension bridge

```sh
clear-a11y connect
```

Runs the engine for the [Chrome extension](/guides/extension/)'s Local mode on `127.0.0.1:7341` (`--port`) and prints a one-time pairing code. Each scan is saved to `.clear-a11y/extension` (`-o`; `--no-save` to keep nothing), where `review`, `retest`, `issues` and `fix` can use it. `-c` applies a config file, and `--extension-id` allows another build of the extension to connect.

When that config file sets `analytics.endpoint`, each Local scan sends one [run analytics](#run-analytics-opt-in) event with the source `extension`, after the extension has its result and whether or not the scan was saved. Extension events always count as `partial` and never mark a finding fixed, because the tab may be in any state. A scan without interactive checks is narrowed to engines and sends no page hashes. The extension's Solo mode never sends an event.

## AI judges

AI is off by default (`ai.provider` is `none`): no page content leaves your machine. To turn on the AI judges for judgment calls such as "is this alt text meaningful?", configure your own provider. See [AI providers](/guides/providers/).

Add `--recommend` (or `ai.recommend: true`) to have the judges also suggest better alt text, labels and messages. Suggestions are marked as AI-generated in every report and never change a finding's tier. Without a provider the flag has no effect, and the CLI says so.

### Use the AI you already have (Copilot, Claude Code, Codex)

No API key? If you're signed into GitHub Copilot CLI, or have Claude Code or OpenAI Codex set up with an API key, the judges can run through that tool:

```sh
clear-a11y ai check                                   # which tools are installed, signed in and locked down
clear-a11y scan http://localhost:3000/ --ai copilot   # or --ai claude, --ai codex
clear-a11y scan http://localhost:3000/ --ai copilot --ai-model <model id>
```

`--ai` works on `scan` and `retest` and sets `ai.provider: "cli"`. Your config file's `apiKeyEnv`, `cliCommand`, `baseUrl` and `model` carry over only when the file already picks that same tool, so one vendor's key never reaches another vendor's tool. Every call is locked down: the tool runs with its tools turned off, in an empty temporary folder, with only the environment variables it needs, and before each scan Clear A11Y checks that the tool can't create a file in that folder or read one planted there. Claude Code never uses a claude.ai login, and Codex never uses a ChatGPT sign-in. Copilot and Codex get the image crops (unless `ai.images: false`); Claude Code gets text only. Each judge call is one request on your plan, and `--ai` raises the scan's `timeoutMs` (the limit for loading each page and for each engine on each page and state) to 180000 unless your config file sets it. See [command-line tools you're already logged into](/guides/providers/#command-line-tools-youre-already-logged-into-cli).

## Run analytics (opt-in)

The CLI has no telemetry. If your organization runs a [Clear A11Y server](/guides/self-hosting/#run-analytics), it can ask you to send one summary per run of `scan`, `retest`, `watch` (one per session) or `fix` to it, so the accessibility team can see that scans ran before handoff and which findings got fixed:

```json
{
  "analytics": {
    "endpoint": "https://a11y.internal.example.com/runs",
    "tokenEnv": "CLEAR_A11Y_ANALYTICS_TOKEN"
  }
}
```

- **What's sent:** which command produced the run, whether it covered the whole repo or site, which opt-in check families were on (AI judges, PDF checks, persona tasks), counts by tier and WCAG criterion, each finding's id, rule id and tier, the repo name and commit, and the number of pages. A retest also sends its status counts and the ids of the findings it proved fixed; `fix` sends only its counts. Never page text, DOM, selectors, screenshots, URLs or user names.
- **Whole repo or part of it:** a `scan` of a whole repo counts as `full`, so findings missing from it count as fixed. URL scans and app scans count as `partial` (only the listed pages or screens were checked), and so does every narrowed run: a `scan` with `--engines`, `--max-stories` or `--previous` (sent as a `retest`), one that hit the story limit (50 by default), a `--crawl` that stopped at `--max-pages`, a repo scan that only linted (no Storybook stories and no `--boot`), ran out of runtime time (`repo.runtimeTimeoutMs`), whose `--boot` crawl reached `crawl.maxPages`, had a `repo.storyFilter`, or whose lint layer hit `repo.maxFiles` skipped files over `repo.maxFileBytes`, or left Angular templates unlinted (`repo.trustRepoPlugins: false`, or the Angular ESLint plugin failed to load), any run with an engine or a default check switched off in the config (for example `visual.contrast: false`, `at.probeForms: 0`, `states.viewports` or `widgets.contracts` leaving something out; for app scans `native.fontScales: []`, `native.orientation: false` or `native.audit: false`), and every retest and watch session. A run where an engine didn't finish on some page is `partial` too: it ran out of its per-page time budget (`states.budgetMs`, `widgets.budgetMs`, `at.budgetMs`, or engine-visual's 80% of `timeoutMs`) or `keyboard.maxFindingsPerRule` dropped findings, or it reached a read cap meant to cover the whole page (`keyboard.maxStops`, `keyboard.maxClickCandidates`, `at.virtualMaxStops`, `voice.maxControls`, the iframe limit of the keyboard walk (fixed; it can't be raised), and `native.maxTabStops` for app scans), or a read failed (the virtual screen reader, or the click-candidate or listener read), or the keyboard walk ended in a Tab cycle before it reached every tabbable element (a dialog that keeps focus inside is not counted). Those pages get no page hash, so findings missing there don't count as fixed. When an opt-in check has a gap on a page (`ai.maxCandidatesPerJudge` dropped AI candidates, an AI request failed or hit a call cap, a persona task was skipped), the run stays as it was but that check family is left out of the run's opt-in families. The JSON report lists every such page in `incompletePages`, with the engine, the reason (`time-budget`, `cap` or `incomplete`) and, when only one rule was affected, its `ruleId`. Volume caps such as `widgets.maxPerKind` don't narrow a run: they bound the work the same way every time. Reaching a read cap is reported as above (raise the option to trade the `partial` back; the iframe limit has no option); sampling caps such as `keyboard.focusVisibleMaxStops`, `states.maxStates` or `voice.maxClickables` are not reported, because most pages reach them. `analytics.scope` overrides this only for `clear-a11y scan` and the GitHub Action, and a `full` there is ignored for a narrowed run; other commands ignore it.
- **Engines:** a run with `--engines` sends no page hashes, because a page checked by only some engines is not covered for the others.
- **Separate streams:** findings from URL scans and from repo scans of the same repo are tracked apart, so a full repo scan never marks a URL scan's finding fixed. Findings of opt-in checks (`ai/...`, `pdf/...`, `persona/...`) count as fixed by a later run only if that run had the same checks on (an AI provider with every judge, `engines.pdf`, or persona tasks that can all run) and they finished: a run where veraPDF was missing, a PDF went unchecked, an AI judge hit its candidate cap, an AI request failed or hit a call cap or the time budget, or a persona task was skipped or crashed doesn't count for that family. The JSON report lists such families in `incompleteFamilies`.
- **Selector churn:** a finding's id includes its element's selector, so a change that renames a selector without fixing the problem shows the old finding as fixed and a new one as new.
- **Page hashes (opt-in):** with `analytics.pageHashes: true` and `analytics.pageHashSaltEnv` naming a variable that holds your organization's secret salt, each run also sends a salted hash of every page it scanned, never the URL, so partial runs can show fixes on the pages they covered. Anyone holding the salt can check a guessed URL against the hashes, so keep it secret. See [Self-hosting](/guides/self-hosting/#run-analytics).
- **Off by default:** `analytics.endpoint` is empty, so nothing is sent. `DO_NOT_TRACK=1` turns sending off even when an endpoint is set.
- **Failures:** a failed send prints one line to stderr and never changes the exit code.

## Analytics dashboard

`clear-a11y analytics` builds a dashboard from your server's run analytics:

```sh
export CLEAR_A11Y_ANALYTICS_TOKEN=...   # the server's CLEAR_A11Y_TOKEN
clear-a11y analytics --server https://a11y.internal.example.com --repo acme/checkout-web --since 2026-11-01
```

It reads `GET /runs/summary` and `GET /runs/lifecycle` and writes `analytics.json` and `analytics.html` to `.clear-a11y/analytics` (change it with `--out`). The HTML page is self-contained, has no scripts and is built to be accessible: open findings by tier, new and fixed findings, the median time to fix, a weekly trend, runs by repo and source, the top recurring rules, and retest, review and fix outcomes.

- `--server` is the server's base URL, without `/runs`.
- `--repo`, `--since` and `--until` narrow the data. Dates are `YYYY-MM-DD` (an `--until` date includes the whole day) or ISO date-times.
- The token is read from the variable named by `--token-env` (default `CLEAR_A11Y_ANALYTICS_TOKEN`) and is never printed or written to the files.
- `--json` prints `analytics.json` to stdout instead of the one-line summary.
- If the server can't be reached or answers with an error, the command says so and exits with code 1.

## Coverage map

`clear-a11y coverage` shows which pages of a site your saved scans have checked and which are left:

```sh
clear-a11y coverage https://example.com/
```

It lists the site's pages, compares each page view (a page at one viewport, in one state) with the local scan index (`.clear-a11y/index.jsonl`), and writes `coverage.json` and `coverage.html` to `.clear-a11y/coverage` (change it with `--out`). The HTML page is self-contained, has no scripts and is built to be accessible. Each page view gets one status:

| Status      | What it means                                                                                                                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Covered     | A scan with every engine finished this page view in the last 30 days (`--max-age`). A scan limited to some pages still counts; one limited to some engines doesn't.                                   |
| Partial     | Only scans limited to some engines (for example `scan --engines`) listed it, or the newest scan that reached it couldn't finish it (the page failed to load, or an engine failed or ran out of time). |
| Stale       | A scan with every engine finished it, but longer ago than `--max-age` days.                                                                                                                           |
| Not scanned | No saved scan lists it.                                                                                                                                                                               |

Scans from every entry point count: the CLI, `watch`, the Chrome extension, the MCP server and the Playwright reporter, as long as they wrote to the same index. Each page view also shows which entry points checked it, the opt-in checks that ran on it (AI, PDF, persona), when it was last scanned and that scan's report.

**Covered doesn't mean accessible.** It means someone checked that page view with Clear A11Y recently, not that it passes WCAG. Automated checks find only part of what a human audit finds, and a covered page view can still have findings: they're in its scan's report.

Where the pages come from:

- **By default**, from the site's sitemap (the `Sitemap:` lines of `robots.txt`, else `/sitemap.xml`) and its links, within your config's `crawl.include`, `crawl.exclude`, `crawl.robots` and `crawl.maxPages` (20 by default; the command says when it stopped there). It reads only the site you name: sitemap entries and links on other sites are dropped.
- **`--urls <file>`** reads the pages from a file instead, one URL per line (blank lines and lines starting with `#` are skipped). URLs on other sites are left out.
- **`--no-discover`** uses only the pages already in the scan index. With `--urls` or `--no-discover`, the command fetches nothing.
- **`--sample <file>`** reads a `sample.json` from [`clear-a11y sample`](#page-sample-wcag-em). Without `--urls` or `--no-discover`, the map lists every page the sample was chosen from and fetches nothing. A page the sample left out shows as **Represented, not scanned** once its template's sampled page is scanned at that viewport. It was not tested itself: see [scanned or represented](/guides/coverage-map/#scanned-or-represented).

Page views are each page at each viewport in your config (`viewports`, `desktop` by default), in its `default` state plus every state a scan recorded on that page, such as an open menu. Pages are matched by origin and path, so `?utm=...` and `#section` don't make a different page.

Other options:

- `--max-age <days>`: how old a scan can be and still count as covered (default 30).
- `--index <file>`: the scan index to read (default `index.path` from the config). Use it for the desktop app's index.
- `-c, --config <file>`: the config file with your viewports, crawl settings and index path.
- `-f, --format json,html`: which files to write.

Coverage works for URL scans only. Repo and app scans in the index are ignored. The [coverage map guide](/guides/coverage-map/) walks through planning an audit with it.

## Page sample (WCAG-EM)

`clear-a11y sample` proposes which pages to audit, the way the W3C's [WCAG-EM](https://www.w3.org/TR/WCAG-EM/) method picks a sample:

```sh
clear-a11y sample https://example.com/ --essential /cart,/checkout
```

It finds the site's pages (its sitemap and links, within your config's `crawl` settings, or `--urls <file>`), loads each one once and groups them into templates by their DOM structure (tags and ARIA roles only) and URL pattern. The sample is the home, contact, help, legal and accessibility statement pages it finds, the `--essential` pages, one page of each template, and a random extra 10%. It writes `sample.json` (templates, the sample with the reason for each page, and which sampled page covers each page left out) and `sample.txt` (the sampled URLs, one per line) to `.clear-a11y/sample` (change it with `--out`). It only fetches the site you name.

- `--essential <list>`: pages of essential flows, as URLs or paths on the site, comma-separated. Always included.
- `--per-template 1|2`: pages per template (default 1). The second is the page least like the first.
- `--random <percent>`: random extra pages as a percentage of the pages above, rounded up (default 10).
- `--seed <text>`: the seed for the random pages. Without it a new seed is made and printed; the same pages and seed give the same sample.
- `--urls <file>`: sample from these pages instead of crawling (one URL per line; other sites are left out).
- `-c, --config <file>`: the config file with your crawl settings, timeouts and login state.

Template grouping is a heuristic, so treat the sample as a proposal and check it. The [coverage map guide](/guides/coverage-map/#choose-a-sample-first-wcag-em) explains how the pages are picked.
