# Clear A11Y in the enterprise

A guide for engineering leaders, platform and developer-experience teams, accessibility program owners and security reviewers who want to roll out Clear A11Y across many teams and applications. It explains the strategy to take, the order to roll it out in, how it fits into your pipelines and how developers use it day to day.

## Read these first

Clear A11Y is built around a small number of firm principles. Your rollout will go better if the people leading it understand them before they write any pipeline code.

1. **[STRATEGY.md](STRATEGY.md):** why the project exists, what axe-core catches and what it misses, and how each engine closes the gap. Start here. Everything below assumes it.
2. **[README.md](README.md):** what it does, the quickstart and the current benchmark.
3. **[AGENTS.md](AGENTS.md)** and **[CLAUDE.md](CLAUDE.md):** the technical contract: architecture, trust tiers, the Finding format, security and privacy rules, and how AI coding agents are expected to work in the codebase. Read them even if you never contribute. They tell you exactly what the tool will and won't do with your pages, code and data.
4. **Operational guides in [`docs/`](docs/):**
   - [repo scanning](docs/repo-scanning.md)
   - [GitHub Action](docs/github-action.md)
   - [MCP server](docs/mcp.md)
   - [AI providers](docs/providers.md)
   - [self-hosting](docs/self-hosting.md)
   - [desktop app](docs/desktop.md)
   - [reports](docs/reports.md)
   - [release process](docs/release.md)
5. **[SECURITY.md](SECURITY.md)** and **[GOVERNANCE.md](GOVERNANCE.md)** for your vendor and open-source review.

## Set expectations honestly

- **It's 0.x software.** The Finding format and APIs may change before 1.0. Pin versions and read the changelog before upgrading.
- **It isn't on npm yet.** Version 0.1.0 is tagged in this repository, but much of what this guide uses (`retest`, `issues`, `fix`, `analytics`, `watch`, `diff`) landed after it. Until packages are published, build from `main` (see [Install for your organization](#install-for-your-organization)). The GitHub Action becomes available as `@action-v0` with the first npm release.
- **The benchmark is promising but unproven on your sites.** On seeded fixtures, Clear A11Y finds 82.8% of issues against 14.2% for axe-core alone. Those fixtures were written alongside the engines, though; on outside test pages we didn't write (GDS, W3C BAD, W3C ACT Rules) it finds 62.8%. Your own pilot (step 1 below) is what tells you how much of _your_ audits it catches.
- **It doesn't replace human audits.** It makes audits cheaper and catches regressions between them. Keep a periodic expert audit, and use Clear A11Y so the auditor spends time on judgment instead of rediscovering keyboard traps.

## The operating model: four loops

A healthy rollout runs Clear A11Y in four places. Each one catches problems at a different cost.

| Loop                | Where                                            | Who                            | What it catches                                                                      | What it may block                        |
| ------------------- | ------------------------------------------------ | ------------------------------ | ------------------------------------------------------------------------------------ | ---------------------------------------- |
| **1. Inner loop**   | Developer laptop and coding agent                | Every developer                | Barriers in the page or component being built, before commit                         | Nothing. It's advice                     |
| **2. Pull request** | CI on every PR                                   | App teams                      | New `violation`s in the routes, stories and files the PR changed                     | Merge, on `violation` only               |
| **3. Scheduled**    | Nightly or weekly against staging and production | Platform or accessibility team | Regressions from content, configuration, third-party scripts and pages no PR touched | Nothing. It feeds dashboards and tickets |
| **4. Audit**        | Periodic expert review                           | Accessibility specialists      | Judgment calls, `needs-review` answers, real assistive-technology testing            | Releases, by your policy                 |

The tiers decide what flows where. Only `violation` findings should ever block a merge. `likely` findings become tickets, and `needs-review` findings go to a person who answers a yes/no question.

## Roll it out in phases

Don't switch it on everywhere at once. One false failure that blocks a release can cost the program its credibility, so earn trust first.

### Phase 1: Evaluate on one application (2–4 weeks)

1. Pick an application that has a **recent manual audit report**.
2. Scan its staging environment: the audited pages, at desktop and mobile sizes, logged in if needed.
3. **Score it yourself.** Go through the audit's issues and mark which ones Clear A11Y found (any tier). That's your real recall. Then go through Clear A11Y's `violation` findings and mark any that are wrong. That's your real precision. `clear-a11y bench import-audit <audit.csv>` does the matching for you, locally ([guide](docs/audit-import.md)).
4. Report false positives and missed issues upstream with the issue forms, each with a minimal HTML reproduction. They become fixtures and fixes for everyone.
5. Decide go/no-go on the evidence. The project's own bar is 95% or better precision on `violation`.

### Phase 2: Developers use it locally

Give every developer the CLI and the MCP server (see [Developers: the local workflow](#developers-the-local-workflow)) before any gate exists. People adopt a tool that helps them faster than one that blocks them.

### Phase 3: Report-only in pull requests

Add the PR scan with `fail-on: never`. For two to four weeks, teams see findings in the job summary and code scanning without being blocked. Watch for false positives and fix configuration such as route maps, crawl exclusions and login.

### Phase 4: Gate on `violation` for changed code

Switch to `fail-on: violation` with `changed-only: true`. New code must not add deterministic violations; existing debt doesn't block anyone. Expand from the pilot team to others one team at a time.

### Phase 5: Scheduled scans and the debt backlog

Run full-site scans on a schedule, track the totals over time and turn existing findings into backlog items, prioritized by the user journeys that matter most (sign-up, checkout, account, support).

### Phase 6: Program maturity

Add AI judges with an approved provider, persona tasks for your key journeys, and the desktop app for auditors answering `needs-review` questions. Measure recall against each new manual audit.

## Install for your organization

**Today (from source, `main`).** Build in CI or on an internal build agent:

```sh
git clone https://github.com/greenpioneersolutions/clear-a11y.git
cd clear-a11y
corepack enable && pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm nx run-many -t build -p tag:publish:public
node apps/cli/dist/main.js --version
```

**Once on npm.** Packages are published from CI with **npm provenance**, so your supply-chain tooling can verify they were built from this repository by its release workflow. Mirror `clear-a11y` and `@clear-a11y/*` through your internal registry (Artifactory, Nexus, GitHub Packages), pin exact versions and let Renovate or Dependabot propose upgrades.

**Browsers.** The engines drive Chromium through Playwright, pinned at 1.61.1. Pre-install the matching browser in your CI images (`npx playwright@1.61.1 install --with-deps chromium`) and cache it, so pipelines don't download it on every run.

## Configuration as code

Keep a shared config in a central repository and let teams extend it. Every option is described in the docs site's configuration reference.

```json
{
  "viewports": [
    { "name": "desktop", "width": 1280, "height": 800 },
    { "name": "mobile", "width": 390, "height": 844 }
  ],
  "crawl": { "enabled": true, "maxPages": 50, "exclude": ["/logout", "/admin/*"] },
  "auth": { "storageState": "auth/staging-user.json" },
  "ai": { "provider": "none" },
  "output": { "formats": ["json", "sarif", "html"] }
}
```

- **Logged-in pages.** Create a Playwright storage-state file for a **dedicated test account** in a setup step, and treat it as a secret: never commit it, delete it after the job, and rotate the account's password.
- **Viewports.** Always include a mobile size. Reflow, target-size and text-resize problems often show up only there.
- **Crawl exclusions.** Exclude sign-out, admin and any URL that changes state on GET. The scanner already blocks form posts and destructive-looking controls, but defense in depth is cheap.

## Pipelines

### GitHub Actions

```yaml
name: Accessibility
on: pull_request

jobs:
  a11y:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      security-events: write # upload SARIF to code scanning
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # needed to find the files the PR changed
      - run: npm ci && npm run build && (npm start &) # or point base-url at a preview deployment
      - run: npx playwright@1.61.1 install --with-deps chromium
      - uses: greenpioneersolutions/clear-a11y@action-v0 # available once the first release publishes the action-v0 branch
        with:
          base-url: http://localhost:3000
          routes: .github/a11y-routes.json # which source files affect which routes
          storybook-static: storybook-static # optional: scan changed stories
          config: .github/clear-a11y.json
          changed-only: 'true'
          fail-on: violation # use "never" during the report-only phase
      - uses: github/codeql-action/upload-sarif@v4
        if: always()
        with:
          sarif_file: clear-a11y-report/report.sarif
```

The Action works out what the PR changed (`git diff` against the base, no API token needed), maps changed files to routes (Next.js is detected automatically) and to Storybook stories, scans only those, and writes SARIF, HTML and a job summary. Story findings are mapped back to source files, so they appear as code-scanning annotations on the right line. Findings that only have a page URL stay in the SARIF file but aren't displayed by code scanning; the job summary and the HTML report cover them, so upload `clear-a11y-report/` as an artifact too. Use the `pull_request` event, never `pull_request_target`: the job builds and runs the PR's code, which must not run with write permissions or secrets. Full details are in the [Action README](apps/action/README.md).

### GitLab CI, Azure DevOps, Jenkins and others

Use the CLI directly. It needs no platform integration:

```sh
clear-a11y scan "$PREVIEW_URL" --config clear-a11y.json \
  --format json,sarif,html --out a11y-report --fail-on violation
```

- **Exit codes:** `0` means nothing at or above the `--fail-on` tier was found; `1` means the gate failed.
- **Artifacts:** publish `a11y-report/report.html` as a build artifact so reviewers can open the accessible report with screenshots and focus paths.
- **SARIF:** feed `report.sarif` to any tool that reads it. `report.json` is the canonical output for your own dashboards.
- **Source scanning without a browser:** `clear-a11y scan .` lints React and Vue source and never runs your code. It's a cheap first job on every commit.

### Handling existing accessibility debt

Most enterprise applications start with findings. Don't let that debt block every team on day one:

- Gate **only changed code** (`changed-only: true` in the Action, or scan only the routes a change affects).
- Gate **only on `violation`**. `likely` and `needs-review` should never fail a build.
- Gate **only new findings**: keep the last accepted `report.json` as a baseline and run `clear-a11y diff baseline/report.json report.json --fail-on violation`, which exits 1 only for new findings at or above that tier. In Playwright tests, use the fixture's `baseline` option.

### Retests in the audit loop

After an audit, keep its `report.json` (and the guided-review export, if testers logged issues by hand). When the team says the fixes are in, run:

```sh
clear-a11y retest audit-2026-q4/report.json --review audit-2026-q4/review-session.json --out retest-1 --format json,html
```

Each audit item gets a status: `resolved` (fixed the way the report said, proven by fix checks such as "Enter and Space activate it"), `resolved-differently` (fixed another way; still counts as fixed), `still-open`, `changed` (a different issue now on that element), `element-removed` or `not-verifiable`. The last two come with a yes/no question, so the specialist only looks at what the tool could not settle. The new report records which report it compared against, so `retest-1/report.json` becomes the input for the next round, and a chain of retests is the audit trail. No database is needed. See [docs/retest.md](docs/retest.md).

Use it to close tickets ("resolved" items), to send back incomplete fixes with the failing check in the ticket, and to scope the specialist's retest to the questions.

`clear-a11y issues` does the ticket part for you: it files findings in Jira Cloud, Azure DevOps or GitHub Issues (or a CSV file) with the evidence and the retest command, skips findings that already have a ticket, and with `--close-resolved` comments on and closes the tickets a retest marks `resolved` or `resolved-differently`. Pass `--new-only` with a retest result (or a `clear-a11y diff --json` file) to file only what is new. See [docs/tickets.md](docs/tickets.md).

For repo findings, `clear-a11y fix` can draft the fixes with your own model and open them as draft pull requests labeled `ai-suggested`, keeping only the patches a retest proves. It is off until a team sets `fix.enabled`, because it sends source snippets to the configured provider. See [docs/fixes.md](docs/fixes.md).

### Scheduled scans

Run a nightly job, or the self-hosted server, against staging and production with a crawl. Store each `report.json` and chart `summary.byTier` and `summary.bySc` over time. A spike usually means a shared component, a content change or a third-party script, none of which a PR gate would catch. Schedules on the self-hosted server also appear in [run analytics](#analytics-proving-scans-ran-before-handoff) as the repo `schedules/<id>`.

## Developers: the local workflow

The cheapest accessibility fix is the one made before the commit.

**1. Scan what you're building.**

```sh
clear-a11y scan http://localhost:3000/checkout --format html --out .clear-a11y
clear-a11y scan . --storybook-static storybook-static      # every story, mapped to source
```

**2. Read the report.** Each finding gives the WCAG criterion, the element, who's affected, evidence and a suggested fix. Fix `violation`s first. They're certain, and they'll fail the PR anyway.

**3. Use your coding agent.** Register the MCP server in Claude Code or any MCP client, and the agent can scan, walk the keyboard focus path, judge `needs-review` items, fix the code and prove each fix with `retest` in one loop. The developer's own agent is the judge, so **no API key and no extra AI spend** is needed. See [docs/mcp.md](docs/mcp.md) and the bundled [SKILL.md](packages/mcp-tools/SKILL.md). To skip installing it on every laptop, turn on the server's remote `/mcp` endpoint ([docs/mcp.md](docs/mcp.md#remote-a-shared-server)).

**4. Learn while fixing.** Every rule has a docs page explaining what it catches and how to fix it, written for web developers new to accessibility. Link those pages from your engineering handbook.

Suggested team norms:

- Run the scan before opening a PR for any UI change.
- Add a Storybook story for every new interactive component. Stories are scanned in isolation and mapped to source.
- When you disagree with a finding, file a false-positive report with a minimal reproduction instead of ignoring it.

## AI: policy and data governance

AI is **off by default** (`"provider": "none"`). Nothing from a page leaves the machine unless someone configures a provider, so the deterministic engines alone are a safe default for every team.

When you enable AI:

- **Choose a provider your data policy already approves.** Azure OpenAI in your own tenant and Ollama on your own hardware keep data inside your boundary. Anthropic and OpenAI APIs are also supported. Bedrock and Vertex are planned.
- **Keys come only from environment variables you name** (`apiKeyEnv`). They're never stored in config files or reports. Use your secret manager.
- **AI can't fail a build.** AI findings are capped at `likely` unless a deterministic check confirms them, and this is enforced in the core library.
- **It resists prompt injection.** Page and repo text is treated as data, never as instructions, and a fixture proves a hostile page can't change a judge's verdict.
- **Know what each judge sends.** The per-element judges send one element's data; `alt-text-set` sends all of a page's content images in one request (alt text, file names, captions, nearby text, the page title and main heading, and up to 8 image crops when screenshots are on); `aria-communication` sends the page's suspicious ARIA labels, descriptions and status messages with their surrounding text, never screenshots or form values. [docs/providers.md](docs/providers.md) lists every field.
- **Generated text is opt-in and labelled.** With `ai.recommend` off (the default), AI findings carry a verdict and a short reason, and no generated alt text or labels are written into reports. Turn it on with `--recommend` to get suggested text; every report marks it as AI-generated with the provider and model, and it never changes a tier. Teams that must review generated content before it ships can keep it off in CI and on for the specialist's runs.
- **Reports say what AI checked.** Elements an AI judge reviewed and found sufficient are listed in `report.json` under `checked`, so an auditor can see what was covered, not only what failed. These records never close a finding.
- **There are cost controls:** limit which judges run (`ai.judges`) and run AI in scheduled scans rather than on every PR. See [docs/providers.md](docs/providers.md).
- **Consumer chat subscriptions aren't supported.** Developers who want AI judgment without a key use the MCP server from their own agent.

## Security review checklist

- **It doesn't change scanned sites.** While exploring, every non-GET request and every navigation away from the page is blocked in the browser, and controls named like delete, pay, log out or unsubscribe are never clicked.
- **It scans only the targets you list,** plus same-origin links when crawling. The Action refuses route maps that point outside `base-url`.
- **Repo code runs only on opt-in.** Starting a dev server (`--boot`) or loading a repo's own lint plugins (`--trust-repo-plugins`) requires an explicit flag. Plain repo scans never execute repository code.
- **The self-hosted server:**
  - binds to loopback by default;
  - requires `CLEAR_A11Y_TOKEN` when exposed;
  - restricts targets with `ALLOWED_TARGETS` and refuses private and metadata addresses (SSRF guard);
  - refuses AI keys in requests.

  Run it on a network segment without access to internal services if untrusted users can submit URLs. See [docs/self-hosting.md](docs/self-hosting.md).

- **Run analytics are off by default.** When enabled, they send counts and finding ids, never page content, only to the endpoint you configure. Salted page hashes are sent only if you also turn on `analytics.pageHashes`. `DO_NOT_TRACK=1` turns them off. See [Analytics](#analytics-proving-scans-ran-before-handoff).
- **Login state files** are secrets. Use a dedicated test account.
- **Supply chain:**
  - Apache-2.0 license; third-party notices in [NOTICE](NOTICE) (axe-core is MPL-2.0);
  - npm provenance on releases;
  - CodeQL runs on the repository;
  - pin versions.
- **Vulnerabilities** are reported privately per [SECURITY.md](SECURITY.md).

## A self-hosted accessibility platform

For organizations that want central scanning instead of, or alongside, per-repo CI:

- **The API server** is NestJS with a job queue: SQLite on one machine, Redis/BullMQ for more workers. It ships as a Dockerfile you build and scan with your own image pipeline. Teams submit scans through the API, and reports are stored per scan.
- **The desktop app** is for auditors and QA. It manages targets, runs scans, shows reports and answers `needs-review` questions. Those answers are the calibration data that will let tier thresholds be tuned to real audits.

## Roles and ownership

| Role                      | Owns                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| Platform / DevEx team     | CI templates, browser images, the shared config, the self-hosted server, version upgrades   |
| App teams                 | Route maps, Storybook coverage, fixing findings in their code, keeping their gate green     |
| Accessibility specialists | Answering `needs-review` questions, periodic audits, scoring recall in each audit, training |
| Security                  | Reviewing the AI provider choice, login-state handling and server exposure                  |
| Engineering leadership    | The gating policy, the debt-reduction target, and making accessibility part of "done"       |

## Measuring success

Track a few numbers per application and across the portfolio. The ones marked "analytics" come from opt-in [run analytics](#analytics-proving-scans-ran-before-handoff) on your own server, through `clear-a11y analytics` or the `/runs/*` endpoints.

- **New `violation`s merged:** the goal is zero once the gate is on.
- **Open findings by tier, trending down** (analytics): `summary.open` in `GET /runs/lifecycle`, and the weekly `trend` (open, new, fixed and reopened findings per week). For open findings by WCAG criterion, use `summary.bySc` in each scheduled scan's `report.json`.
- **Fixed before the audit** (analytics): `summary.fixedInWindow` in `GET /runs/lifecycle`, with `since` set to the start of the work and `until` set to the audit date. `reopenedInWindow` shows how many fixes did not hold. `fixedInWindow` counts fix events, so a finding fixed, reopened and fixed again counts twice; `summary.timeToFix.count` counts the findings that are fixed now and were fixed in the window.
- **Time from detection to fix** (analytics): `summary.timeToFix` in `GET /runs/lifecycle`, the median overall and per tier. It is measured from the finding's latest opening (when it was first seen, or when it last came back) to the run that showed it fixed, so time a finding spent fixed never counts.
- **Retest outcomes per audit round:** the share of audit items `resolved` or `resolved-differently`, and how many came back `still-open` after a fix was claimed. Each retest report has them; with analytics, `outcomes.retest` in `GET /runs/summary` sums them over a period.
- **`needs-review` questions answered,** and how often the answer was "yes, it's a problem". Guided reviews in the desktop app send their confirmed, rejected, skipped and manually logged counts, which `GET /runs/summary` sums in `outcomes.review`.
- **Recall against each manual audit:** the share of the auditor's issues Clear A11Y had already found. This is the number that shows the program is working.
- **Scans before handoff and recurring rules** (analytics): `runsByRepo`, `bySource` and `topRecurringRules` in `GET /runs/summary`.
- **False positives reported:** these should fall as reports turn into upstream fixes.

## Analytics: proving scans ran before handoff

Accessibility teams often can't tell whether developers checked their work before handing it over, which problems keep coming back, or whether findings actually get fixed. Run analytics answer these questions using a server you run yourself.

**Off by default, and only to your server.** Clear A11Y sends nothing anywhere unless someone sets `analytics.endpoint`. There is no built-in, vendor or project endpoint, now or later. Events go only to the URL you configure, normally your own [self-hosted server](docs/self-hosting.md#run-analytics). Setting `DO_NOT_TRACK=1` in any environment turns sending off, even when an endpoint is configured.

**Turn it on in the shared config:**

```json
{
  "analytics": {
    "endpoint": "https://a11y.internal.example.com/runs",
    "tokenEnv": "CLEAR_A11Y_ANALYTICS_TOKEN"
  }
}
```

Developers and CI jobs set `CLEAR_A11Y_ANALYTICS_TOKEN` to the server's `CLEAR_A11Y_TOKEN`. The token is never written to the config file. Each repo's name is read from its git `origin` remote (`acme/checkout-web`, with host and credentials stripped), or set it with `analytics.repo`.

**Upgrade the server first.** Current clients send version 2 events, which older servers refuse. Servers from before the `extension` and `mcp` sources were added ([ADR 0031](docs/adr/0031-extension-and-mcp-run-events.md)) also refuse events from those two sources, and servers from before `coverage.unchecked` was added ([ADR 0026](docs/adr/0026-run-analytics-v2.md), Amendment 2) refuse events that carry it: a run sends it only when a rule had too little text to judge some page, so most events still reach them. A current server still accepts version 1 events from older clients.

### Where events come from

Every event names its source. Each source sends one event per run, except a GitHub Action run that scanned both pages and repo sources: it sends one URL event and one repo event, so each finding stays in its own stream (below).

| Source       | Sent by                                                                                    | When                                          | Counts as |
| ------------ | ------------------------------------------------------------------------------------------ | --------------------------------------------- | --------- |
| `cli`        | `clear-a11y scan`                                                                          | After each scan                               | See below |
| `mcp`        | [MCP server](docs/mcp.md#run-analytics---config) scan tools, with `--config`               | After each scan                               | See below |
| `retest`     | `clear-a11y retest`                                                                        | After each retest                             | `partial` |
| `watch`      | `clear-a11y watch`                                                                         | When the session ends, if it scanned anything | `partial` |
| `fix`        | `clear-a11y fix`                                                                           | After each fix run                            | `partial` |
| `action`     | The [GitHub Action](apps/action/README.md), with `analytics` in the file named by `config` | After each run (two events for a mixed run)   | `partial` |
| `playwright` | The [Playwright reporter](docs/playwright.md), with its `analytics` option                 | When the test run ends                        | `partial` |
| `schedule`   | [Scheduled scans](docs/self-hosting.md#scheduled-scans) on the self-hosted server          | After each successful scheduled run           | `full`    |
| `desktop`    | The [desktop app](docs/desktop.md), in **Settings → Run analytics**                        | When a guided review (**Review live**) ends   | `partial` |
| `extension`  | `clear-a11y connect`, for the [Chrome extension](docs/extension.md)'s Local mode           | After each Local scan                         | `partial` |

- A `clear-a11y scan` of a whole repo counts as `full`. A URL scan counts as `partial`.
- MCP scans (`scan_url`, `scan_repo`, `scan_app`) follow the CLI's scope rules: a `scan_repo` of a whole repo counts as `full` unless narrowed, `scan_url` and `scan_app` count as `partial`, and the `engines` argument narrows a run like `--engines`. Like CLI scans, they can mark findings fixed. The MCP `retest` tool sends `retest`. `keyboard_walk` and the self-hosted server's remote `/mcp` endpoint send nothing.
- A narrowed run always counts as `partial`, even with `analytics.scope` set to `full`. A `clear-a11y scan` is narrowed by `--engines`, `--max-stories`, `--previous` (that run is sent as a `retest`), the story limit (50 by default) when it left stories unscanned, or a `--crawl` that stopped at `--max-pages`. A repo scan is also narrowed when it was lint only (no Storybook stories scanned and no `--boot`), when its runtime time budget (`repo.runtimeTimeoutMs`) ran out, when its `--boot` crawl reached `crawl.maxPages`, when a non-empty `repo.storyFilter` chose the stories, or when its lint layer hit `repo.maxFiles`, skipped files over `repo.maxFileBytes`, or left Angular templates unlinted (the repo has Angular and `repo.trustRepoPlugins` is off, or the plugin didn't load; frameworks with no lint rules at all don't count). `repo.include`/`repo.exclude` and `crawl.include`/`crawl.exclude`/`crawl.robots` don't narrow a run: they define the area scanned, which stays the same from run to run. Retests and watch sessions are always narrowed to what they re-checked, and also to engines with `--engines`. A GitHub Action run is narrowed when `changed-only` limited it to the changes, `max-pages` cut it short, or its repo scan was lint only (no `storybook-static`, or no story to scan), stopped early, had a `repo.storyFilter`, hit the lint file limits or left Angular templates unlinted; a scheduled scan, when its crawl reached `crawl.maxPages`.
- Any run whose config switches off an engine or check that runs by default is narrowed to engines: an engine in `engines` (for example `"engines": { "keyboard": false }`), `at.virtualScreenReader: false`, `at.narrowReadingOrder: false`, a `visual` check set to `false` (`reflow`, `textResize`, `textSpacing`, `contrast`, `nonTextContrast`, `linkColor`, `targetSize`, `hover`, `motion`, `orientation`), `0` for an option that turns a check off (`visual.maxContrastCandidates`, `visual.maxNonTextCandidates`, `visual.maxHoverTriggers`, `at.probeButtons`, `at.probeForms`, `at.probeFields`, `at.transientMessages`, `keyboard.focusVisibleMaxStops`, `keyboard.focusVisibleMaxWidgets`, `keyboard.focusVisibleForcedColorsMaxStops`, `keyboard.maxOverlayProbes`, `keyboard.maxPointerProbes`, `keyboard.maxHoverContentProbes`, `keyboard.maxStateParityChecks`, `keyboard.maxStateParityPaths`, `keyboard.zoomWalkMaxStops`, `states.maxStates`, `states.maxForms`, `states.maxInputs`, `widgets.maxDialogProbes`), `states.viewports` leaving out a scanned viewport, or `widgets.contracts` leaving out a widget kind. App scans don't use `engines` or `at`; they are narrowed to engines by `native.fontScales: []`, `native.orientation: false` or `native.audit: false` (also on Android, where the iOS audit doesn't run: when in doubt, claim less).
- Volume caps, such as `widgets.maxPerKind`, don't narrow a run: they bound the work per page the same way every run. Only `0`, which switches a check off, counts. Read caps, which are meant to cover the whole page, are reported when a page reaches them: `keyboard.maxStops` (150 Tab presses; the entry covers every keyboard finding on the page view), `keyboard.maxClickCandidates` (300 click candidates; the entry covers `keyboard/click-not-focusable` only), `keyboard.focusVisibleForcedColorsMaxStops` (8 focus styles measured again with forced colors emulated; the entry covers `keyboard/focus-not-visible-forced-colors` only), `keyboard.maxStateParityChecks` (10 states opened by a click or hover, checked again from the keyboard; the entry covers `keyboard/pointer-only-state` only), `keyboard.zoomWalkMaxStops` (60 Tab presses in each of the runner's walks at 320 CSS px and 200% text; the entry covers `keyboard/reflow-tab-stop-lost` or `keyboard/text-resize-tab-stop-lost` only), `at.virtualMaxStops` (1,500 virtual-screen-reader items; one entry per virtual-screen-reader rule) and `voice.maxControls` (300 controls; one entry per rule that reads them), the iframe limit of the keyboard walk (50 presses inside one iframe, fixed: it can't be raised; the entry covers every keyboard finding), and for app scans the native keyboard walk cap `native.maxTabStops`. The engine lists that page view in `incompletePages` with the reason `cap`. That costs the same as the keyboard findings cap below: the run is `partial` and the page view has no page hash, so raise the option to trade it back (the iframe limit has no option). Sampling caps are not reported, because they cap expensive work on purpose and most pages reach them: `keyboard.focusVisibleMaxStops`, `keyboard.focusVisibleMaxWidgets`, `keyboard.maxOverlayProbes`, `keyboard.maxPointerProbes`, `keyboard.maxHoverContentProbes`, `keyboard.maxStateParityDepth`, `keyboard.maxStateParityPaths`, `widgets.maxPerKind`, `states.maxStates`, `states.maxCandidates`, `at.probeButtons`, `at.probeFields`, `voice.maxClickables`, the visual engine's fixed text and control reads, and native `explore.maxScreens`, `explore.maxTaps` and the TalkBack confirmation read. A finding past a sampling cap can look fixed when a later run samples other items first. Two caps drop findings or AI candidates instead: `keyboard.maxFindingsPerRule` keeps the first findings of a rule on each page state, and `ai.maxCandidatesPerJudge` sends each AI judge's first candidates (for the aria-communication judge, its first labels and messages in its one request). When one of them drops something, the engine lists that page view and rule in `incompletePages` with the reason `cap`. That entry keeps run diffs and retests from calling that rule's findings on that page view fixed. In run analytics, a keyboard cap makes the run `partial` and leaves that page view out of the page hashes, so the cost is real: raise `keyboard.maxFindingsPerRule` to trade it back. An AI cap drops `ai` from `optIn` instead, as a call cap or the AI time budget does (raise `ai.maxCandidatesPerJudge` to trade that back for model calls). The `ai/alt-text-set` judge sends one candidate, so it has its own cap: it judges the first 20 content images of a page and reports `cap` for `ai/alt-text-set` when it found more. The AI judges' in-page reads report their limits the same way: at most 500 links (link-purpose), 200 controls (label-in-name), 300 headings and labels (descriptive) and 40 focus stops (focus-order); a page that fills one gets a `cap` entry for that judge, which drops `ai` from `optIn`. On busy pages or multi-page scans that is common, so expect `ai/…` findings to be confirmed fixed mostly by retests.
- The per-page time budgets (`states.budgetMs`, `states.inputBudgetMs` for the 3.2.2 input probe (its entry covers `states/context-change-on-input` only; the probe's `states.maxInputs` cap reports `cap` the same way), `widgets.budgetMs`, `at.budgetMs`, and engine-visual's budget of 80% of `timeoutMs`, at least 5 seconds, for its contrast, non-text contrast and hover checks) are different: they depend on machine speed, so a slow runner can skip checks a fast one ran. When one runs out on a page, the engine reports it and the scan report lists that page, state and viewport in `incompletePages`, with the engine and the reason (`time-budget`). Entries with the reason `cap` (a cap above dropped findings, or a page reached a read cap) or `incomplete` (an opt-in engine had another gap on that page: a failed AI request, the AI call cap, a persona task that was skipped or crashed; or the virtual screen reader failed to read the page, which lists the five `at/` virtual-screen-reader rules; engine-keyboard's click-candidate or listener read failed, or its walk ended in a Tab cycle before it reached every tabbable element (not in a dialog); a stuck native keyboard walk) work the same way; an entry with a `ruleId` covers only that rule's findings. The Playwright reporter writes `incompletePages` and `incompleteFamilies` into its `report.json` the same way; the extension's solo scan runs only axe and has none. An entry of a default engine makes a `full` run `partial`, and the page view is left out of the run's page hashes, so findings missing there don't count as fixed. An entry with the reason `too-little-text` (the rule finished, but the page had too little text for it to judge) is not a gap: the run stays `full` and the page keeps its hash, and the event lists the rule in `coverage.unchecked` instead, so that rule's findings missing there don't count as fixed either. An entry of an opt-in engine (AI judges, persona tasks) drops its family from `optIn` instead and costs neither: the server already ignores that family's missing findings for the run. A PDF that went unchecked has no entry: it is listed among the pages with an error, or not listed at all, and its family drops out of `optIn`. It is not an error: it adds no finding and doesn't change the exit code. State discovery running out of time is listed for the page's `default` state with engine `engine-states`. engine-states runs in `default` but reports findings in the states it opened (such as `form-empty#signup`), so its entries on `default` are also listed for each of the page's states. `states.maxStates` is a sampling cap and is not listed. The same entries keep run diffs (`--baseline`) from listing a finding as fixed there (it is `unverified`), and a retest calls a finding whose engine failed or ran out of time on its page `not-verifiable`, not fixed.
- A run narrowed to some engines (`--engines`, engines switched off in the config, and every Playwright reporter run, because the fixture runs only some engines) sends no page hashes either: a page checked by some engines is not covered for the others. Runs narrowed only to some pages, stories or files still send page hashes, because every engine ran on those pages.
- A retest also sends its status counts and the ids of earlier findings it proved fixed (`resolved` or `resolved-differently`).
- A fix run sends only counts: patches drafted, kept, dropped, skipped and errored. It lists no findings.
- A desktop review sends only counts: findings confirmed, rejected and skipped, and issues logged by hand. It lists no findings or pages, and the app never reads git information from its working folder, so the repo name comes only from the repo field in its settings.
- An extension event comes from a Local-mode scan of the [Chrome extension](docs/extension.md), sent by `clear-a11y connect` when the file passed to `--config` sets `analytics.endpoint`. It always counts as `partial` and never marks a finding fixed (below). Its scope, opt-in families and page hashes follow the rules for a CLI URL scan; a scan without interactive checks runs only some engines, so it is narrowed to engines and sends no page hashes. A scan that failed sends nothing. Solo mode never sends an event: it runs only axe-core inside the browser, and the extension makes no network calls of its own.
- Scheduled scans are stored straight into the server's own database (nothing goes over the network) under the repo name `schedules/<schedule id>`. They need no client config.
- A page that failed to load, any engine error, or a page a default engine didn't finish (`incompletePages`: a time budget, a cap that dropped findings, a read cap the page reached, or the virtual screen reader failing to read the page) makes a `full` run `partial`. An opt-in engine's gap drops its family from `optIn` instead.
- A page with too little text for a rule to judge (`incompletePages` with the reason `too-little-text`, such as a short sign-in page for `at/page-language-mismatch`) is not a gap: the run stays `full` and the page keeps its hash. The event lists the rule instead (`coverage.unchecked`), with the page's hash index when page hashes are on, so that rule's earlier findings on that page don't count as fixed. Each rule and page is listed once, at most 1000 of them; a run that would list more counts those pages as gaps instead (`partial`, no hash for them). An entry without a rule id is a gap.
- Each scan, retest, watch, Action, scheduled and extension event lists the opt-in check families the run had on and finished (`coverage.optIn`), described below. Fix and desktop events list no findings, so they don't carry it. Playwright reporter events don't either: they are narrowed to engines and never fix a finding by absence.

**What each event holds:**

- a random run id, a timestamp and the tool version;
- the source, whether the run counts as `full` or `partial`, and which opt-in check families were on;
- the repo name and git commit, when available;
- whether a URL or a repo was scanned, and how many pages;
- counts by tier and by WCAG success criterion;
- each finding's id, rule id and tier;
- for retests, fix runs and desktop reviews, the outcome counts above;
- the rule ids that had too little text to judge some page, if any (`coverage.unchecked`);
- only if you turn on page hashes: a salted hash of each page scanned, which hash each finding was on, and which hash each of those rules couldn't judge.

**What it never sends:** page text, DOM, selectors, accessible names, finding messages, screenshots, source paths, URLs (with or without query strings), page titles or user names. Both the clients and the server enforce this with a strict schema, so the server refuses any event with extra fields. A test proves that content planted in every page-derived field never reaches the event.

**Events stay small.** Each event is kept under 95 000 bytes, below the server's default 100 000-byte body limit. If a run has too much to fit, page hashes are dropped first, then the findings list is shortened and the event is marked `truncated`. The findings list also stops at 1000. The counts stay exact either way.

**A failed send never fails a scan.** The sender waits at most 3 seconds, prints one warning line and carries on, and the exit code is unchanged.

### When a finding counts as fixed

The server works out each finding's history (open, fixed, reopened) from the stored runs, per repo and target type. URL runs (URL scans, Action URL runs, Playwright, watch, scheduled scans) and repo runs are separate streams, so a full repo scan never fixes a finding a URL scan reported, and the other way round. A finding that disappears is not automatically fixed: a pull request scan of one page says nothing about the other pages. So a finding counts as fixed only when a later run in the same repo, of the same target type, from `cli`, `action`, `playwright`, `retest`, `watch` or `schedule`, shows it is gone:

- the run covered everything (`full`) and its findings list was not truncated; or
- the run scanned the finding's page again (needs page hashes, below); or
- a retest proved that finding fixed.

The first two don't count when the run lists the finding's rule in `coverage.unchecked` for the finding's page: the rule had too little text there to judge it, so its absence proves nothing. An entry without a page (the run had no page hashes) covers every page of the run, and so does a finding stored without a page hash. Other rules on that page can still count as fixed. Runs stored before this list existed have none.

Findings from checks that run only when you turn them on need more. These opt-in families are:

| Family    | Rule ids    | On when                                                                                                                        |
| --------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `ai`      | `ai/*`      | `ai.provider` is not `none` and `ai.judges` is empty (every judge runs)                                                        |
| `pdf`     | `pdf/*`     | `engines.pdf` is `true`                                                                                                        |
| `persona` | `persona/*` | `personas.tasks` lists tasks, and none of them needs the AI planner without an AI provider (the engine would skip those tasks) |

For a finding of one of these families, the first two ways count only for a run whose `coverage.optIn` lists the family, because a run without it could never have found the finding. A retest that proved one fixed still counts. Events from older clients don't list any family, so their runs never fix these findings by absence.

App scans claim only `ai`, and only when `ai.provider` is not `none` and `ai.judges` is empty or lists `native-label-quality` (the one native judge): the native engine set has no PDF or persona engine, so `engines.pdf` and `personas.tasks` in the config don't count for them.

A family that is on but doesn't finish is left out of `coverage.optIn` for that run, so its missing findings don't count as fixed. The scan report lists such families in `incompleteFamilies`:

- `pdf`: veraPDF (or Java) wasn't available when a PDF needed checking, `pdf.maxDocuments` left PDFs unchecked, or a PDF was over `pdf.maxBytes`, failed to download or couldn't be read by veraPDF. A scan whose pages link no PDF is not affected.
- `ai`: a model request failed, the candidate cap (`ai.maxCandidatesPerJudge`, or the 20-image cap of `alt-text-set`) dropped elements, a call cap (`ai.maxCallsPerPage`, `ai.maxCallsPerScan`) or the time budget left elements unjudged, or the AI judges stopped after a fatal provider error (a bad key, for example). An answer the model got wrong in form is not a gap: it becomes a `needs-review` finding.
- `persona`: a persona task was skipped or crashed. A task that got blocked is a result, not a gap.
- Any of the three when its engine failed outright on a page, or listed a page in `incompletePages`.

`fix` and `desktop` events are counted in the summary but never change a finding's status, because they describe an earlier scan. `extension` events are counted the same way and don't change a status either: the extension scans a tab in whatever state the user left it, so a finding missing from that scan says nothing about the page's usual state. `mcp` events change statuses like `cli` events. A fixed finding that shows up again counts as reopened. Scheduled scans have their own repo name, so they never fix findings that developers' runs reported, and the other way round.

**Known limitation: id churn.** A finding's id is a hash of its rule, the element's selector, the page URL, the state and the viewport. If a change gives an element a new selector without fixing it, or the page moves to a new URL, or the viewport's name changes, the old id counts as fixed and the new one as new. Expect fix counts to run a little high across large refactors, URL changes and viewport changes.

**Scope example.** A nightly CI job runs `clear-a11y scan .` on the whole `acme/checkout-web` repo (`full`). On Monday it reports `static/image-alt` in the cart component. On Tuesday's run that finding is gone, so it counts as fixed on Tuesday. If Tuesday's only run had been a URL scan of the account page (`partial`), the finding would stay open, because that run never looked at the cart component.

To change the default, set `analytics.scope` to `full` or `partial`. It applies only to `clear-a11y scan` and the GitHub Action, whose coverage you control, and `full` is ignored for a narrowed run. Retests, watch sessions, fix runs, the Playwright reporter, the desktop app and scheduled scans ignore it and use their own scope. Put `"scope": "full"` only in a config file used by a job that really covers everything, for example a GitHub Action workflow on `main` with `changed-only: false` and `storybook-static` set, so the repo scan covers stories and not just lint. A run that anything narrowed stays `partial` whatever this says.

### Page hashes: fixes from partial runs

Most pull request runs are `partial`, so on their own they never mark anything fixed. Page hashes fix that without sending URLs:

```json
{
  "analytics": {
    "endpoint": "https://a11y.internal.example.com/runs",
    "tokenEnv": "CLEAR_A11Y_ANALYTICS_TOKEN",
    "pageHashes": true,
    "pageHashSaltEnv": "CLEAR_A11Y_PAGE_SALT"
  }
}
```

Each run then sends a hash of every page, state and viewport it scanned cleanly (no load error, no engine error, no engine out of time), and says which of those hashes each finding was on. The hash is an HMAC-SHA256 of the viewport, the state and the URL without its query string or fragment (a Storybook story keeps its `id`), keyed with your salt and cut to 32 hex characters. If the salt variable is empty, the run prints a warning and sends no hashes.

**Page hash example.** A pull request scan of `https://shop.example.com/checkout` at the `desktop` viewport reports `static/image-alt` on that page. A later pull request scans `/checkout` again, at the same viewport and state, and the finding is gone. Its page hash is in the later run, so the finding counts as fixed. Findings on `/account`, which the later run did not scan, stay open.

**The privacy trade-off.** The server never sees a URL, and without the salt nobody can turn a hash back into a URL. But anyone who holds the salt can hash a URL they guess and check whether it is in your data. So:

- keep the salt secret: store it in your CI secret store and in developers' environments, never in a config file or repository;
- use the same salt across your organization, or the hashes from different machines won't match;
- turn page hashes on deliberately. They are off by default. If you change the salt, old hashes stop matching, and findings from before the change can then only be fixed by a `full` run or a retest.

### Read the results

The server answers these, all behind the same bearer token:

- `GET /runs/summary`: runs per repo and per source, the 10 rules found in the most runs, findings by tier, and retest, review and fix outcomes. Filter with `repo`, `since`, `until` and `source`.
- `GET /runs/lifecycle`: open findings by tier, findings new, fixed and reopened in the window, the median time to fix, and a weekly trend. Add `findings=open`, `fixed` or `all` to list the findings too.
- `GET /runs/export?format=csv|json&kind=runs|findings`: every run, or every finding's history, for a spreadsheet or BI tool.
- `DELETE /runs/:runId` and `DELETE /runs?repo=&before=`: delete stored runs.

Parameters and examples are in [docs/self-hosting.md](docs/self-hosting.md#run-analytics).

```sh
curl -s -H "Authorization: Bearer $CLEAR_A11Y_TOKEN" \
  "https://a11y.internal.example.com/runs/lifecycle?repo=acme/checkout-web&since=2026-11-01"
```

**The dashboard.** `clear-a11y analytics` reads the summary and the lifecycle from your server and writes two files:

```sh
CLEAR_A11Y_ANALYTICS_TOKEN=... clear-a11y analytics --server https://a11y.internal.example.com \
  --repo acme/checkout-web --since 2026-11-01 --until 2026-11-30
```

`analytics.html` is one accessible page with no scripts: open findings by tier, new and fixed findings, the median time to fix, the weekly trend, runs by repo and source, the top recurring rules, and retest, review and fix outcomes. `analytics.json` holds the same data. Both go to `.clear-a11y/analytics` unless you pass `--out`. The token is read from the variable named by `--token-env` (default `CLEAR_A11Y_ANALYTICS_TOKEN`) and never printed. The server has no dashboard page of its own, so no token ever reaches browser JavaScript, and you can scan the file with Clear A11Y like any other page.

Use it to:

- **Confirm a scan before handoff:** check that the repo shows recent runs from the sources you expect.
- **Track recurring problems:** the top recurring rules make good targets for training, shared components and lint rules.
- **Report to leadership:** open findings over time, how many were fixed before the audit, and how long fixes take.

**Retention.** The server keeps runs forever by default. Set `CLEAR_A11Y_ANALYTICS_RETENTION_DAYS` to delete runs older than that many days, at start-up and then every 24 hours, or delete runs on demand with the `DELETE` endpoints. Finding histories are worked out from the stored runs, so once a run is deleted its findings' earlier history goes with it: keep runs for longer than the period you report on.

Per-user tracking is not included, by design: events carry no user names. The data lives in one SQLite file you own (`<DATA_DIR>/analytics.db`), so you can export it, query it directly or load it into your own BI tool. The design and its privacy rules are recorded in [ADR 0004](docs/adr/0004-run-analytics.md) and [ADR 0026](docs/adr/0026-run-analytics-v2.md).

## Give back

Every false positive and missed issue you report with a minimal HTML reproduction becomes a fixture, a fix and a benchmark data point for every user, your other teams included. Sanitized findings from real audits are the most valuable contribution of all, because they're how the project proves, or disproves, the 80% target. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Rollout checklist

- [ ] Leads have read STRATEGY.md, README.md, AGENTS.md and CLAUDE.md.
- [ ] A pilot app with a recent audit has been scanned and scored (recall and precision).
- [ ] False positives and missed issues have been reported upstream.
- [ ] The CLI and MCP server are available to developers, and the handbook links the rule docs.
- [ ] The shared config is published, covering viewports, crawl exclusions and login.
- [ ] The PR scan is running in report-only mode (`fail-on: never`).
- [ ] The PR gate is on for `violation` with `changed-only`.
- [ ] Scheduled scans are running against staging and production, with trends tracked.
- [ ] Existing debt is triaged into the backlog by key user journeys.
- [ ] An AI provider decision has been made (or AI is deliberately left off).
- [ ] Recall is scored at every manual audit.
- [ ] Optional: run analytics point at your own server (upgraded before the clients), a retention period is set, and the accessibility team builds the dashboard with `clear-a11y analytics` on a regular schedule.
