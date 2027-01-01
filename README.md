# Clear A11Y

**[Why it matters, how it works and where we're going](https://greenpioneersolutions.github.io/clear-a11y/)** · [Docs](https://greenpioneersolutions.github.io/clear-a11y/docs/)

An open-source accessibility testing engine that tests like a human accessibility expert, not just a rules scanner. Point it at a live website, a source repo or a native iOS or Android app and it finds the barriers people with disabilities actually run into: focus that jumps backward, menus that trap the keyboard, error messages a screen reader never hears, layouts that break at 320 pixels.

> **Status: alpha (0.x).** Everything below works and is tested, but APIs and the finding format may still change before 1.0. Read [How we measure](#how-we-measure) before quoting any coverage number.

## Why

Automated rules scanners such as [axe-core](https://github.com/dequelabs/axe-core) are excellent, but they only see part of the picture. Deque's own data says axe-core finds roughly 57% of real-world issues by volume; practitioners usually report 20–40% of what a manual audit finds. The rest only shows up through behavior: where keyboard focus actually goes, what a screen reader announces, whether content still works when zoomed, whether a dialog gives focus back when it closes.

Clear A11Y's goal is to find **80% or more of what a human accessibility audit finds**. That's a target, not a claim: we measure against seeded barriers today and will measure against real (sanitized) human audits, and we publish the method and the numbers.

## How it works

- **Deterministic engines first.** Anything that can be measured is measured in code, in a real browser:
  - `static`: axe-core, limited to WCAG A/AA rules
  - `keyboard`: focus order vs visual order, visible focus, traps, unreachable controls, skip links, focus return
  - `states`: opens menus, dialogs, accordions, tooltips and form error states so every other engine checks them too
  - `visual`: reflow at 320 px, 200% text, text spacing, real-pixel contrast over images and gradients, target size, hover content
  - `at`: the accessibility tree, names, roles and states, live regions and error announcements, plus a virtual screen reader that reads each page aloud (offline) to check reading order, heading and landmark navigation and repeated announcements
  - `widgets`: ARIA Authoring Practices keyboard contracts (tabs, menus, combobox, listbox, dialog, disclosure, grid, slider, radio group, tree view)
  - `voice`: simulates voice control ("click Subscribe", "show numbers") against accessible names, so controls a voice user can't reach by their visible label are found
  - `repo`: accessibility lint of React, React Native and Vue source (Angular templates opt-in), and scanning of Storybook stories
  - `pdf` (opt-in, needs [veraPDF](https://verapdf.org)): PDFs linked from scanned pages and PDFs in repos, checked against PDF/UA-1 and mapped to WCAG where the mapping is sound
  - `native`: iOS and Android apps, driven through [Appium](https://appium.io) and checked on captured screens (labels, roles, target size, contrast, text scaling, orientation, keyboard), with React Native source mapping
- **AI second, and only for judgment calls.** Is this alt text meaningful? Do the page's alt texts work together, the way an auditor reads them? Is this link's purpose clear? AI is **off by default** and you bring your own model ([providers](#ai-providers)). Persona agents can also try a task keyboard-only, screen-reader-only or by voice alone and report where they got stuck.
- **Every finding has a trust tier:**
  - `violation`: deterministic and high certainty. Allowed to fail CI.
  - `likely`: a strong signal with a small chance of a false positive.
  - `needs-review`: a person decides, answering a short yes/no question.

  AI findings are never `violation` on their own.

- **Evidence or it didn't happen.** Every finding carries the WCAG success criterion, the selector, the page, state and viewport, evidence (a screenshot crop, the focus path, an accessibility-tree snippet or the announcement), the engine that produced it, its confidence and, for repos, the source file and line.
- **Open and self-hostable.** No required SaaS, accounts or secrets. A fresh fork installs, builds, tests and benchmarks offline.

## Quickstart

### 1. Install

You need Node.js 22.23.4+, 24 or 26, and [pnpm](https://pnpm.io) through Corepack. Version 0.1.0 is tagged here but not on npm yet, so for now you run it from a clone:

```sh
git clone https://github.com/greenpioneersolutions/clear-a11y.git
cd clear-a11y
corepack enable
pnpm install
pnpm exec playwright install chromium     # the browser the engines drive
pnpm nx run cli:build
alias clear-a11y="node $PWD/apps/cli/dist/main.js"
```

Once it is published, `npm install -g clear-a11y` followed by `npx playwright install chromium` replaces all of that.

### 2. Try it on the seeded-barrier site

In one terminal, start the local test site (`pnpm nx run fixtures:serve`, port 4173). In another:

```sh
B=http://localhost:4173/keyboard
clear-a11y scan $B/keyboard-trap.html $B/focus-order-backward.html $B/focus-not-returned.html
```

axe-core alone finds nothing on these three pages. Clear A11Y presses the keys a person would:

```
VIOLATION  keyboard/keyboard-trap  #editor
  Keyboard focus gets stuck in "Comment": Tab, Shift+Tab and Escape do not move it out ...
LIKELY     keyboard/focus-order-backward  #last-name
  Tab moves from "Country" back up to "Last name", against the visual reading order ...
LIKELY     keyboard/focus-not-returned  #share-dialog
  After closing the dialog with Escape, focus lands on the page body instead of returning to
  the control that opened it (`#open-share`) ...
```

### 3. Scan your own site

```sh
clear-a11y scan https://your-site.example/ --format json,html --out reports
clear-a11y scan https://your-site.example/ --crawl --max-pages 20 --viewport desktop,mobile
clear-a11y scan http://localhost:3000/ --fail-on violation    # exit code 1 for CI
```

- Only the URLs you pass are scanned, plus same-origin links when you add `--crawl`.
- It's safe to run against a live site. While it opens menus and submits forms empty to see their error states, every form post and every navigation away from the page is blocked in the browser, so nothing reaches your server.
- Open `reports/report.html`. It's an accessible report with screenshot crops, focus-path diagrams and a yes/no queue for the `needs-review` items. `report.json` is the canonical output, and SARIF is available for code scanning.
- For pages behind a login, save a Playwright storage state and pass it with a config file: `{ "auth": { "storageState": "auth.json" } }` and `--config clear-a11y.json`. Never commit that file.
- Compare two runs with `clear-a11y diff old/report.json new/report.json`: it lists new, fixed and recurring findings, and `--fail-on violation` fails only on new ones.
- `clear-a11y scan --help` lists every option. The docs site has the full CLI and configuration reference.

### 4. Scan your repo

```sh
clear-a11y scan ./my-app                                      # source lint of React, React Native and Vue (never runs your code)
clear-a11y scan ./my-app --storybook-static storybook-static  # plus every Storybook story, in the browser
clear-a11y scan ./my-app --boot                               # opt-in: start the dev server and crawl it
```

Repo findings point at the file and line. See [docs/repo-scanning.md](docs/repo-scanning.md).

PDFs too: with [veraPDF](https://verapdf.org) installed and `"engines": { "pdf": true }` in your config, PDFs linked from scanned pages and PDFs in the repo are checked against PDF/UA-1, with findings mapped to WCAG where the mapping is sound. Without veraPDF the scan says so in one line and carries on. See [docs/pdf.md](docs/pdf.md).

Native apps too: with [Appium](https://appium.io) running and an emulator or simulator available, `clear-a11y scan app://com.example.shop --app app.apk --screen myapp://home` captures each screen you name and checks it for missing labels, small targets, low contrast, text that breaks at 200% and more, with the same tiers and report as web pages. See [docs/native.md](docs/native.md).

While you work, `clear-a11y watch . --url http://localhost:3000/` re-scans only the routes your edits affect on your local dev server and prints what is new and what is fixed. It only scans localhost.

### 5. Retest after fixing

```sh
clear-a11y retest .clear-a11y/report.json --format json,html
```

Retest reads the previous report, re-opens the same pages, finds each element again and checks that it was fixed the way the report said (for a clickable `div`: reachable with Tab, a button role, Enter and Space work). Every earlier finding becomes resolved, resolved differently, still open, changed, element removed or not verifiable, in a "Since your last report" section at the top of the new report. No AI and no database. See [docs/retest.md](docs/retest.md).

### 6. Review findings on the live page (manual audits)

```sh
clear-a11y review reports/report.json --tester "Sam Rivera"
```

A browser window opens on each scanned page with the finding highlighted. Agree (Alt+Shift+A) or disagree (Alt+Shift+D) and move on, log issues the scan missed, and get an audit report (`audit.html` and `audit.json`) with confirmed, rejected and tester-logged issues, the success criteria covered and the review time. Verdicts never change a finding's tier. See [docs/review.md](docs/review.md).

### 7. File tickets

```sh
clear-a11y issues .clear-a11y/report.json -c clear-a11y.json --tracker jira            # dry run: prints what it would file
clear-a11y issues .clear-a11y/report.json -c clear-a11y.json --tracker jira --create   # files them
```

Jira and Azure DevOps read their site address and project from the config file's `tickets` section; GitHub Issues needs only `--tracker github --project owner/repo`.

`clear-a11y issues` sends findings to Jira Cloud, Azure DevOps, GitHub Issues or a CSV file, with the message, WCAG criterion, tier, element, page, state and viewport, the evidence (screenshots attached where the tracker allows, the focus path as text), fix guidance with code, the source file and line for repo findings, and the retest command. A tracking key on each ticket means nothing is filed twice, and `--close-resolved` closes tickets a retest or diff proves fixed. Credentials come only from environment variables you name. See [docs/tickets.md](docs/tickets.md).

### 8. Draft fixes

```sh
clear-a11y fix .clear-a11y/report.json --context   # no model: one fix context bundle per location for your agent
clear-a11y fix .clear-a11y/report.json -c clear-a11y.json        # with fix.enabled and your model: verified .patch files
clear-a11y fix .clear-a11y/report.json -c clear-a11y.json --pr   # ...or draft pull requests labeled ai-suggested
```

For repo findings with a file and line, your own model drafts a patch, and Clear A11Y keeps it only if a retest in a scratch copy of the repo says every finding there is resolved and nothing new appears. A patch guard drops anything an accessibility fix never needs (URLs, scripts, imports, raw HTML, silenced checks), and source that reads like instructions to an AI is never sent. Off until `fix.enabled` is set, at most 10 locations per run, never pushed to the default branch and never merged. Without a model, `--context` or the MCP tool `fix_context` gives your coding agent the same context. See [docs/fixes.md](docs/fixes.md).

### In your Playwright tests

```ts
import { test, expect } from '@clear-a11y/playwright'; // instead of @playwright/test

test('checkout', async ({ page, a11y }) => {
  await page.goto('/cart');
  await expect(page).toHaveNoA11yViolations();
  await page.getByRole('button', { name: 'Edit address' }).click();
  await a11y.scan({ state: 'address-dialog' });
});
```

Your end-to-end tests already sign in and walk through flows; Clear A11Y rides along and scans every page and state they reach, with their login. Set `autoScan: 'navigation'` to scan without touching the tests. Tests fail on new violations (pick the tier, or keep a baseline so only new findings fail), and the `@clear-a11y/playwright/reporter` writes one merged JSON, SARIF and HTML report for the run. Engines that press keys or resize never touch the test's page: they are opt-in and run on a new tab in the same browser context. See [docs/playwright.md](docs/playwright.md) and the [sign-in example](fixtures/playwright-example/README.md).

### From your coding agent (MCP)

```sh
pnpm nx run mcp:build
claude mcp add clear-a11y -- node /path/to/clear-a11y/apps/mcp/dist/main.js
```

Your agent can scan, walk the keyboard focus path, judge `needs-review` items, get code-level fix guidance for each finding, fix the code and prove each fix with `retest`. It can also explain any rule or WCAG criterion (`explain_rule`, `lookup_wcag`, `aria_pattern`), answering from Clear A11Y's own rule docs with links to the W3C text, and check a component's widget markup before it lands (`check_widget`). Your own agent is the judge, so no API key is needed. In a terminal, `clear-a11y explain <rule or SC>` gives the same answers. See [docs/mcp.md](docs/mcp.md) and the bundled [SKILL.md](packages/mcp-tools/SKILL.md). Teams can also serve the scan tools from the self-hosted server at `/mcp` ([remote setup](docs/mcp.md#remote-a-shared-server)).

### In pull requests (GitHub Action)

Available once the first release publishes the `action-v0` branch:

```yaml
- run: npx playwright@1.61.1 install --with-deps chromium
- uses: greenpioneersolutions/clear-a11y@action-v0
  with:
    base-url: http://localhost:3000
    routes: '{ "src/pages/checkout/**": ["/checkout"] }'
```

It scans what the pull request changed and writes SARIF for code scanning plus a job summary. See [docs/github-action.md](docs/github-action.md).

### Self-hosted server and desktop app

- **Server**: a NestJS API with a SQLite (or Redis/BullMQ) job queue and a container image for Docker or Podman. See [docs/self-hosting.md](docs/self-hosting.md) and [docs/containers.md](docs/containers.md).
- **Desktop**: an Electron app to manage targets, run scans, view reports and answer review questions. See [docs/desktop.md](docs/desktop.md).

### Chrome extension

Audit the tab you are looking at, signed in and in any state. **Solo** mode runs axe-core in the page with nothing else to install. **Local** mode pairs with `clear-a11y connect` (run from your clone) and runs every engine on your machine. See [docs/extension.md](docs/extension.md).

## AI providers

AI is optional and **off by default** (`ai.provider: none`): no page content leaves your machine unless you configure a provider. Keys are read only from environment variables you name; they are never stored in config.

**No telemetry.** Clear A11Y never phones home. Opt-in run analytics (`analytics.endpoint`, empty by default) send one summary per scan only to a server you run, with counts and finding ids and no page content. `DO_NOT_TRACK=1` turns them off. See [ENTERPRISE.md](ENTERPRISE.md#analytics-proving-scans-ran-before-handoff).

| Provider                          | Config                                                                         | Key from                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Anthropic                         | `{ "ai": { "provider": "anthropic" } }`                                        | `ANTHROPIC_API_KEY`                                                                          |
| OpenAI                            | `{ "ai": { "provider": "openai", "model": "..." } }`                           | `OPENAI_API_KEY`                                                                             |
| Azure OpenAI                      | `{ "ai": { "provider": "azure", "baseUrl": "...", "model": "<deployment>" } }` | `AZURE_OPENAI_API_KEY`                                                                       |
| Ollama (local)                    | `{ "ai": { "provider": "ollama", "model": "..." } }`                           | none                                                                                         |
| Copilot CLI, Claude Code or Codex | `{ "ai": { "provider": "cli", "cli": "copilot" } }` or `--ai copilot`          | [the tool's own sign-in](docs/providers.md#command-line-tools-youre-already-logged-into-cli) |
| Bedrock, Vertex                   | planned (reachable today through Claude Code with `--ai claude`)               |                                                                                              |

Judges answer with a verdict and a short reason. To also get suggested alt text, labels and messages, turn on `ai.recommend` (or pass `--recommend`): every report marks them as AI-generated, with the provider and model, and they never change a tier.

No API key? Run the judges through an AI command-line tool you're already logged into, such as GitHub Copilot CLI (`clear-a11y ai check` tells you which tools are ready). Every call is locked down: no tools, an empty folder, a trimmed environment and a self-test before page content is sent. We only support a tool when its vendor documents scripted use under your plan, and we never use a claude.ai login ([ADR 0030](docs/adr/0030-cli-providers.md)). You can also use the MCP server from your own agent. Details: [docs/providers.md](docs/providers.md).

## How we measure

`fixtures/site/` holds small pages, each with one seeded barrier, plus correct-pattern pages that must produce no findings. `fixtures/expected/` lists what a human auditor would log for each page. `pnpm nx run bench:run` scans every page and reports recall (any tier) overall, by WCAG success criterion and by engine layer, and the precision of `violation` findings, which must stay at or above 0.95.

<!-- BENCH:START -->

<!-- Written by `pnpm nx run docs:readme-bench` from bench-results/. Do not edit by hand. -->

|                                                                                                                            | Recall (any tier) | Precision of `violation` | Noise on correct pages | Run        |
| -------------------------------------------------------------------------------------------------------------------------- | ----------------- | ------------------------ | ---------------------- | ---------- |
| axe-core only (113 issues)                                                                                                 | 14.2% (16/113)    | 100% (14/14)             | 1 finding              | 2026-11-01 |
| Clear A11Y, deterministic engines, no AI (the same 113 issues)                                                             | 85.8% (97/113)    | 100% (72/72)             | 0 findings             | 2026-11-01 |
| axe-core only (first scan, 22 issues)                                                                                      | 27.3% (6/22)      | 100% (8/8)               | 1 finding              | 2026-10-31 |
| Clear A11Y, deterministic engines, no AI (718 issues across 56 WCAG criteria)                                              | 98.6% (708/718)   | 100% (235/235)           | 0 of 523 pages         | 2027-01-01 |
| Clear A11Y with the AI layer on the mock provider (recorded answers: measures the plumbing, not model quality; 151 issues) | 90.7% (137/151)   | 100% (77/77)             | 2 findings             | 2026-12-05 |
| Repo layer (10 sample repos, 162 source files, 8 Storybook stories)                                                        | 100% (98/98)      | 100% (16/16)             | 0 findings             | 2027-01-01 |
| PDF layer (veraPDF, 2 fixture PDFs)                                                                                        | 100% (8/8)        | 100% (1/1)               | 0 findings             | 2027-01-01 |
| **External baseline:** pages and issue lists we did not write (4 outside sources, 445 issues), no AI                       | 92.1% (410/445)   | 100% (403/403)           | 6 of 339 pages         | 2027-01-01 |
| External baseline, axe-core layer only (4 outside sources, 445 issues)                                                     | 51.2% (228/445)   | 100% (409/409)           | 12 of 339 pages        | 2027-01-01 |

By layer (seeded fixtures, 1 January 2027 run): Static rules (axe-core) 79/79, Keyboard 105/105, Hidden states 79/79, Visual 113/114, Accessibility tree and announcements 261/261, ARIA widget patterns 41/41, Voice control 17/17, AI judges 9/18, Persona agents 4/4. The AI and persona layers run with no model configured here, so issues that need judgment count as missed; the mock-provider row runs the AI layer on recorded answers.

**External baseline.** 4 outside sources are vendored in `fixtures/external/` and scored against each source's own published list of what is wrong, offline, with no AI and no engine tuned to them. By source (1 January 2027 run): W3C ACT Rules test cases 91.9% (250/272), GDS accessibility tool audit test pages 96.3% (78/81), GOV.UK Design System patterns (input purpose) 100% (19/19), W3C WAI Before and After Demonstration (BAD) 86.3% (63/73). Precision of `violation` meets our 0.95 target on every source that has `violation` findings. GOV.UK Design System patterns (input purpose) has none. Caveats: the sources don't name elements, so a finding with the right criterion on the right page counts; these are test and demonstration pages, not a real audit. The misses, ranked, are in [docs/benchmark-external.md](docs/benchmark-external.md); the method is [ADR 0024](docs/adr/0024-external-benchmark.md). To score against your own sanitized audit, use `clear-a11y bench import-audit` ([guide](docs/audit-import.md)).

Source: [`bench-results/ai-mock/latest.json`](bench-results/ai-mock/latest.json), [`bench-results/axe-only/final-axe-only.json`](bench-results/axe-only/final-axe-only.json), [`bench-results/external/axe-only.json`](bench-results/external/axe-only.json), [`bench-results/external/latest.json`](bench-results/external/latest.json), [`bench-results/final.json`](bench-results/final.json), [`bench-results/latest.json`](bench-results/latest.json), [`bench-results/s01-axe-baseline.json`](bench-results/s01-axe-baseline.json).

<!-- BENCH:END -->

**Read this before quoting these numbers.** The fixtures were written alongside the engines that detect them, so a high recall shows the engines catch the barriers we designed; it does not yet show 80% of a real audit. The external baseline above is the first measurement on pages we didn't write; the next milestone is scoring against sanitized real-world audit findings. The full method, per-layer and per-criterion tables are on the docs site ("How coverage is measured") and in [`bench-results/latest.md`](bench-results/latest.md).

## Documentation

Start with [STRATEGY.md](STRATEGY.md) for the reasoning behind the project: what axe-core catches, what it can't, and how each engine closes the gap. Rolling it out across an organization? Read [ENTERPRISE.md](ENTERPRISE.md).

The site lives in [`apps/docs`](apps/docs/README.md) and deploys to GitHub Pages from `main` (`pnpm nx run docs:dev` locally). It has two parts:

- **[Website](https://greenpioneersolutions.github.io/clear-a11y/):** [why it matters now](https://greenpioneersolutions.github.io/clear-a11y/why-it-matters/), [how it works](https://greenpioneersolutions.github.io/clear-a11y/how-it-works/), [where we're going](https://greenpioneersolutions.github.io/clear-a11y/vision/) and [what we believe](https://greenpioneersolutions.github.io/clear-a11y/what-we-believe/). Start here if you are deciding whether to use Clear A11Y.
- **[Docs](https://greenpioneersolutions.github.io/clear-a11y/docs/):** [getting started](https://greenpioneersolutions.github.io/clear-a11y/getting-started/), guides, architecture, the generated CLI, configuration and rules references, and contributor guides.

## Development

```sh
corepack enable
pnpm install
pnpm exec playwright install chromium
pnpm nx run-many -t lint typecheck test build   # everything
pnpm nx run-many -t test-integration            # browser tests against fixtures/
pnpm nx run bench:run                           # precision/recall report
```

```
apps/       Thin shells: CLI, MCP server, GitHub Action, server, desktop, Chrome extension, docs site
packages/   All real logic: core, browser, device, engines/*, ai, runner, reporter, knowledge, repo, queue, ...
fixtures/   Seeded-barrier pages, sample repos, a native fixture app and expected findings
tools/      Benchmark harness and Nx generators
docs/       Roadmap, decisions, ADRs, RFCs, rule pages
```

See [docs/adr/0001-architecture.md](docs/adr/0001-architecture.md) and [docs/ROADMAP.md](docs/ROADMAP.md).

## Contributing

Contributions are welcome, especially false-positive and missed-issue reports with a minimal HTML reproduction, because those become fixtures. Read [CONTRIBUTING.md](CONTRIBUTING.md) (new rules start with `pnpm nx g @clear-a11y/workspace-plugin:rule`), and please follow our [Code of Conduct](CODE_OF_CONDUCT.md). Questions go to [SUPPORT.md](SUPPORT.md); security issues to [SECURITY.md](SECURITY.md).

## License

[Apache License 2.0](LICENSE). Third-party attributions are in [NOTICE](NOTICE).
