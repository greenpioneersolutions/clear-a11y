# clear-a11y

Command line for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y): accessibility testing that works like a human expert. It checks keyboard focus order, hidden states, reflow and the accessibility tree, not only rules.

Why this matters, and how Clear A11Y tests a page: [the website](https://greenpioneersolutions.github.io/clear-a11y/).

## Install

Clear A11Y runs from a clone of its repository. You need Node.js 22.23.4+, 24 or 26, and pnpm through Corepack:

```sh
git clone https://github.com/greenpioneersolutions/clear-a11y.git
cd clear-a11y
corepack enable
pnpm install
pnpm exec playwright install chromium     # the browser the engines drive
pnpm nx run cli:build
alias clear-a11y="node $PWD/apps/cli/dist/main.js"
```

The examples below use that `clear-a11y` alias. Without it, run `node /path/to/clear-a11y/apps/cli/dist/main.js` instead. Run `pnpm nx run cli:build` again after you pull changes.

## Scan a site

```sh
clear-a11y scan https://localhost:3000/ --format json,html --out reports
clear-a11y scan https://localhost:3000/ --crawl --max-pages 20
clear-a11y scan https://localhost:3000/ --fail-on violation   # exit 1 in CI when violations exist
```

Only the URLs you pass are scanned (plus same-origin links with `--crawl`). No page content leaves your machine: the AI provider defaults to `none`.

## Scan a source repo

```sh
clear-a11y scan ./my-app                              # any existing directory is treated as a repo
clear-a11y scan ./my-app --format sarif --fail-on violation
clear-a11y scan ./my-app --max-stories 100            # built Storybook: scan up to 100 stories
clear-a11y scan ./my-app --storybook-url http://localhost:6006/
clear-a11y scan ./my-app --boot                       # no Storybook: start the dev server (runs repo code)
```

When the target is an existing local directory, Clear A11Y scans it in two layers and writes one report:

1. **Source lint.** It detects the frameworks (React, Next.js, Vue, Nuxt, Angular, Svelte, Vite...) and lints the source with accessibility rules under its own fixed configuration. Every finding has a file and line, and SARIF output shows them in GitHub code scanning. The repo's own code, scripts and lint config are never run; inline `eslint-disable` comments are ignored.
2. **Runtime.** When the repo has a built Storybook (`storybook-static/`, from your own `storybook build`), every story is opened in a headless browser and tested with the full engine set: keyboard, states, reflow, contrast, the accessibility tree and widget patterns. Findings point at the component file when it can be found reliably, otherwise at the story. Without Storybook, `--boot` starts the app's dev script and crawls it like a site.

| Flag                       | What it does                                                                                                                                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--storybook-static <dir>` | Built Storybook folder inside the repo (default: a detected `storybook-static/`).                                                                                                                                           |
| `--storybook-url <url>`    | Read stories from a Storybook already running on this machine (`localhost` or `127.0.0.1` only).                                                                                                                            |
| `--max-stories <n>`        | Scan at most `n` stories (default 50). Use `repo.storyFilter` in the config file to pick which.                                                                                                                             |
| `--boot`                   | Start the repo's `dev` (or `start`, `serve`) script and crawl it (`--max-pages`, default 20). **Runs the repo's code on your machine**: only for repos you trust. Never installs dependencies; stops the server afterwards. |
| `--trust-repo-plugins`     | Load the Angular template rules from the repo's own `node_modules`. Runs code from the repo: only for repos you trust.                                                                                                      |

- Scan one repo directory at a time; don't mix a directory with URLs. A target that is neither an existing directory nor an http(s) URL is a usage error (exit code 2).
- Without a Storybook and without `--boot`, only the source is linted; the summary says how to enable runtime checks.
- Options such as `include`, `exclude`, `maxFiles`, `storyFilter`, `bootScript` and `bootTimeoutMs` go in the `repo` section of the `--config` file.

Details: [docs/repo-scanning.md](../../docs/repo-scanning.md).

## Scan a native app

```sh
npx appium   # start Appium first: it is not bundled
clear-a11y scan app://com.example.shop --app app.apk --screen myapp://home
clear-a11y scan app://com.example.shop --platform android --screen myapp://home --screen myapp://cart --keyboard
```

An `app://<appId>` target scans an iOS or Android app instead of a web page. `<appId>` is the Android package name or iOS bundle id. Clear A11Y drives the app through an [Appium](https://appium.io/) server you run, on an emulator, simulator or device you provide, and checks each screen for missing or misleading labels, missing roles, small touch targets, low contrast, text that doesn't scale and screens locked to portrait. Findings are reported on `app://<appId>/<screen>`, in the same report formats as web scans.

| Flag                        | What it does                                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `--app <path>`              | App build to install first: `.apk` or `.aab` (Android), `.app` or `.ipa` (iOS). Leave it out when the app is already installed. |
| `--platform <android\|ios>` | `android` or `ios` (default: from the `--app` file extension).                                                                  |
| `--screen <link>`           | A deep link that opens one screen to scan. Repeat it for more screens. Without it, the screen shown after launch is scanned.    |
| `--appium-url <url>`        | The Appium server (default `http://127.0.0.1:4723`).                                                                            |
| `--device <name>`           | Emulator, simulator or device name (default: the one Appium picks).                                                             |
| `--keyboard`                | Android only: press Tab through each screen to check every control is reachable, focus is visible and nothing traps the focus.  |
| `--explore`                 | Tap each control once and also scan the new screens it opens, within limits. Never types text.                                  |
| `--screen-reader`           | Android only, experimental: swipe through each screen with TalkBack and use what it says to confirm findings.                   |
| `--source-root <dir>`       | React Native source folder, so findings on elements with a `testID` point at the file and line that sets it.                    |
| `--record <dir>`            | Also save every screen capture to this folder, to scan again later without a device.                                            |

- Scan one app at a time; don't mix an `app://` target with URLs or a directory (exit code 2).
- `--previous` retests an earlier app report by scanning the app again: pass the same `--screen` deep links as the earlier scan. `clear-a11y retest <report.json>` takes them from the config's `native.screens`.
- Other options (text sizes, orientation, exploring limits) go in the `native` section of the `--config` file.

Details: [docs/native.md](../../docs/native.md).

## Recorded flows

`clear-a11y scan <url> --flow flows/checkout.flow.json` replays a recorded journey (sign in, add to basket, check out) and scans the page at each of its `scan` steps. Turn a Chrome DevTools Recorder export into a flow file with:

```sh
clear-a11y flow import checkout.json -o flows/checkout.flow.json   # also: flow convert
```

Offline, and nothing in the recording runs. Typed text is never copied (each field gets a `${secret:name}` placeholder), steps a flow can't express become TODO steps that keep the flow from running until you fix them (exit code `1`), and an existing file is only overwritten with `--force`. Details: [Recorded flows](https://greenpioneersolutions.github.io/clear-a11y/guides/flows/).

## Report formats

`--format` takes a comma-separated list (default `json`). Files are written to `--out` (default `.clear-a11y`):

| Format  | File           | What it is                                                                                                                                                 |
| ------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `json`  | `report.json`  | The canonical finding list. Everything else is derived from it.                                                                                            |
| `sarif` | `report.sarif` | SARIF 2.1.0 for GitHub code scanning and IDE viewers.                                                                                                      |
| `html`  | `report.html`  | One self-contained, accessible page: findings by tier and WCAG criterion, screenshots, focus-path diagrams and a yes/no review queue. No network requests. |

Screenshot crops go to `<out>/artifacts/` and are embedded into `report.html`.

## Retest after fixing

```sh
clear-a11y retest reports/report.json --out reports-2 --format json,html
```

Reads a previous `report.json`, re-opens its pages, states and viewports (or re-lints its repo), finds each element again and re-runs the rule plus the checks that prove the recommended fix. Every earlier finding gets a status (`resolved`, `resolved-differently`, `still-open`, `changed`, `element-removed`, `not-verifiable`) in a "Since your last report" section. `--review <file>` adds a guided review's manual findings; `--repo <path>` points a repo report at the repo's current location. `scan --previous <report.json>` scans and compares in one step. Reports from app scans are refused. `--recommend` (on `scan` and `retest`) asks the configured AI provider for suggested alt text, labels and messages, marked as AI-generated; it never changes a tier. See [docs/retest.md](../../docs/retest.md).

## Re-render a report

```sh
clear-a11y report .clear-a11y/report.json --format html,sarif --out site/
```

Reads an existing `report.json` (screenshots from its folder) and writes the requested formats. `--out` defaults to the folder of the input file; `--format` defaults to `html`.

## Watch mode

```sh
clear-a11y watch . --url http://localhost:3000/ --routes a11y-routes.json
clear-a11y watch ./my-app --boot   # start the dev script (runs repo code; only for repos you trust)
```

Watches the source folders and, after each change, re-scans only the routes it affects (route map, Next.js conventions, else `--route`, default `/`) on a dev server **on this machine**, then prints the new and fixed findings. Non-loopback URLs are refused. The latest state is written to `--out/report.json` (default `.clear-a11y/watch`).

## Compare two reports

```sh
clear-a11y diff old/report.json new/report.json
clear-a11y diff old/report.json new/report.json --fail-on violation --json
```

Lists the findings that are new, fixed or recurring, matched by stable finding id. A finding only counts as fixed when the newer scan checked the same page, state and viewport again; the rest are reported as not re-checked. `--fail-on` exits with code 1 when a new finding at or above that tier appears.

## Scan history

```sh
clear-a11y history                          # every saved scan in this project, newest first
clear-a11y history --source retest --since 2026-12-01 --json
clear-a11y history prune                    # drop entries whose report.json is gone
clear-a11y history prune --before 2026-06-01
```

`scan`, `retest` and `watch` add one line per saved report to the project's scan index, `.clear-a11y/index.jsonl` in the folder you run them from: when the scan finished, which command ran it, the page views it covered, findings by tier and the path of its `report.json`. `history` lists them (filters: `--source`, `--target`, `--url <prefix>`, `--since <date>`; `--json`; `--index <file>` for another index). `history prune` removes entries whose report no longer exists and, with `--before`, older ones. The index lists scanned URLs and stays on your machine: add `.clear-a11y/` to `.gitignore`. Turn it off with `"index": { "enabled": false }` or move it with `index.path`.

## Benchmark

```sh
clear-a11y bench --site fixtures/site --expected fixtures/expected
```

Prints precision of `violation` findings and recall by WCAG success criterion and engine layer.

To measure Clear A11Y against your own last human audit, locally:

```sh
clear-a11y bench import-audit audit.csv
```

See [docs/audit-import.md](../../docs/audit-import.md).

## Guided review

```sh
clear-a11y review .clear-a11y/report.json --tester "Sam Rivera"
```

Opens each scanned page with the finding highlighted, so a tester agrees or disagrees, logs issues the scan missed and gets an audit report. It also takes URLs, or a session folder to resume. `--import-answers` reads needs-review answers from a file, and `--no-browser` only imports answers and writes the report. `--export-missed <dir>` turns the issues you logged in a session into sanitized fixture drafts and missed-issue reports (local files only). A new session fills in the verdicts of earlier sessions of the same pages where nothing changed (`--previous-session`, `--no-carry`, `--reopen-carried`). `--sample <sample.json>` walks a page sample from `clear-a11y sample` in order, page by page, and the audit report states the sample and how much of it was reviewed. Details: [docs/review.md](../../docs/review.md).

## File tickets

```sh
clear-a11y issues .clear-a11y/report.json --tracker github --project acme/shop   # dry run
clear-a11y issues .clear-a11y/report.json -c clear-a11y.json --tracker jira --create
```

Files findings in GitHub Issues, Jira Cloud, Azure DevOps or a CSV file, never twice; `--close-resolved` closes tickets a retest or diff proves fixed. Verdicts from a guided-review session of the same scan are used: findings a reviewer marked not a problem are not filed, confirmed ones say so, and issues the tester logged are filed with the findings (`--review-session <path>`, `--no-review-session`). Jira and Azure DevOps need the `tickets` section of a config file. Details: [docs/tickets.md](../../docs/tickets.md).

## Draft fixes

```sh
clear-a11y fix .clear-a11y/report.json --context            # no model: fix context for your coding agent
clear-a11y fix .clear-a11y/report.json -c clear-a11y.json   # with fix.enabled and an AI provider
```

Your model drafts a patch for each repo finding, and Clear A11Y keeps it only when a retest proves it. `--repo <path>` points at the repo if it moved since the scan. Details: [docs/fixes.md](../../docs/fixes.md).

## Chrome extension bridge

```sh
clear-a11y connect
```

Runs the engine for the Chrome extension's Local mode on `127.0.0.1:7341` (`--port`) and prints a pairing code. Scans are saved to `.clear-a11y/extension` (`-o`, or `--no-save`). Details: [docs/extension.md](../../docs/extension.md).

## Explain a rule or a WCAG criterion

```sh
clear-a11y explain keyboard/focus-not-visible   # a rule from a finding
clear-a11y explain 2.4.7                         # a WCAG 2.2 success criterion (or a guideline: 2.4)
clear-a11y explain focus visible                 # words from a criterion title
clear-a11y explain static/image-alt --json       # structured output
```

For a rule: what it checks, why it matters (its WCAG criteria with W3C Understanding links), who it affects, how to fix it with code, correct-pattern example pages and how to verify the fix (the re-scan command and a manual check). For a criterion: its level, Understanding link, the rules that test it and whether automated coverage exists. Answers come from the rule docs built into Clear A11Y: offline, no AI. They never say a page conforms to WCAG. Exits `1` when nothing matches, with suggestions.

## Run analytics

Off by default. With `analytics.endpoint` in your config pointing at your own [Clear A11Y server](../server/README.md#run-analytics), `scan`, `retest`, `watch` (once per session) and `fix` each send one summary event: counts, finding ids, rule ids and tiers, never page text, URLs or user names. `DO_NOT_TRACK=1` turns it off, and a failed send never changes the exit code.

```sh
CLEAR_A11Y_ANALYTICS_TOKEN=... clear-a11y analytics --server https://a11y.internal.example.com --since 2026-11-01
```

Reads `GET /runs/summary` and `GET /runs/lifecycle` from that server and writes `analytics.json` and a self-contained, accessible `analytics.html` dashboard to `.clear-a11y/analytics` (`--out` to change): open findings by tier, new and fixed findings, median time to fix, a weekly trend, runs by repo and source, top recurring rules, and retest, review and fix outcomes. `--repo`, `--since` and `--until` narrow it; `--token-env` names the token variable (default `CLEAR_A11Y_ANALYTICS_TOKEN`).

## Coverage map

```sh
clear-a11y coverage https://example.com/
```

Lists the site's pages (its sitemap and links within your `crawl` settings, a `--urls <file>`, or with `--no-discover` the pages already in the scan index), compares each page view with the local scan index, and writes `coverage.json` and a self-contained, accessible `coverage.html` to `.clear-a11y/coverage` (`--out` to change). Each page view is covered, partial, stale (older than `--max-age` days, default 30) or not scanned. With `--sample .clear-a11y/sample/sample.json`, a page the sample left out shows as represented, not scanned, once its template's sampled page is scanned. Covered means someone checked it recently, not that it passes WCAG. Only fetches the site you name. Details: [CLI guide](https://greenpioneersolutions.github.io/clear-a11y/guides/cli/#coverage-map).

## Page sample (WCAG-EM)

```sh
clear-a11y sample https://example.com/ --essential /cart,/checkout
```

Proposes a WCAG-EM style sample: groups the site's pages into templates by DOM structure and URL pattern, then picks the home, contact, help, legal and accessibility statement pages, the `--essential` pages, one page per template (`--per-template 2` for two) and a seeded random extra 10% (`--random`, `--seed`). Writes `sample.json` and `sample.txt` (one URL per line, for `scan` and `coverage --urls`) to `.clear-a11y/sample`. Details: [CLI guide](https://greenpioneersolutions.github.io/clear-a11y/guides/cli/#page-sample-wcag-em).

Exit codes: `0` success, `1` findings at or above `--fail-on` (for `diff`: a new finding; for `issues`: a ticket action failed; for `fix`: a location failed with an error), `2` usage or runtime error.

## Documentation

- Website: https://greenpioneersolutions.github.io/clear-a11y/ (why it matters, how it works, where it is going)
- Getting started: https://greenpioneersolutions.github.io/clear-a11y/getting-started/
- Full CLI reference (every command and option): https://greenpioneersolutions.github.io/clear-a11y/reference/cli/
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/apps/cli

## License

Apache-2.0
