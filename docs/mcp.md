# Using Clear A11Y from your coding agent (MCP)

`@clear-a11y/mcp` is a Model Context Protocol server. Add it to Claude Code, Cursor, VS Code, Claude Desktop or any MCP client, and your agent can scan pages, repos and native Android or iOS apps, walk the keyboard focus order, read findings, write reports, and get fix guidance and explanations tied to its own findings. The package also ships [`SKILL.md`](../packages/mcp-tools/SKILL.md), which teaches the agent how to work with the results. The scan tools can also be served by your team's self-hosted Clear A11Y server ([remote setup](#remote-a-shared-server)).

## Why an MCP server

Clear A11Y is deterministic first, AI second. The deterministic engines (axe-core, keyboard, states, visual, accessibility tree, widgets) need no model. The judgment calls (is this alt text meaningful, is this error message helpful) need one. With the MCP server, the model is **your own agent**: it reads the evidence, answers each `needs-review` question and fixes the code, under your own account and terms. The server itself never calls a model, never needs an API key and never signs in to a chat subscription (see [providers.md](providers.md)).

## Set up

Clear A11Y runs from a clone of this repository. Build the server once (and again after you pull changes):

```sh
pnpm install
pnpm exec playwright install chromium                                       # once, for URL scans
pnpm nx run mcp:build                                                       # writes apps/mcp/dist/main.js
claude mcp add clear-a11y -- node /absolute/path/to/clear-a11y/apps/mcp/dist/main.js   # Claude Code
```

Inside the Clear A11Y repo there is nothing to register: its `.mcp.json` already points Claude Code and GitHub Copilot at the built server.

To scan native apps with `scan_app` you also need Appium and a device on your machine; see [Scanning a native app](#scanning-a-native-app-scan_app).

GitHub Copilot in VS Code: add the server to `.mcp.json` at your project root and copy the skill to `.github/skills/clear-a11y/SKILL.md`. The [Copilot guide](copilot.md) walks through it.

Other clients: a stdio server with command `node` and args `["/absolute/path/to/clear-a11y/apps/mcp/dist/main.js"]`. Full configuration, including environment variables, is in the [package README](../apps/mcp/README.md).

To give Claude Code the workflow, copy `SKILL.md` to `.claude/skills/clear-a11y/SKILL.md` in your project. Other agents can read it from the `clear-a11y://skill` resource.

### Run analytics (`--config`)

If your team collects [run analytics](../ENTERPRISE.md#analytics-proving-scans-ran-before-handoff) on its own Clear A11Y server, give the MCP server the same config file the CLI uses with `--config <file>`. Only the file's `analytics` and `index` sections are used; the tools still scan with their own arguments. Without `--config`, nothing is ever sent, and `DO_NOT_TRACK=1` always turns it off.

```json
{
  "mcpServers": {
    "clear-a11y": {
      "type": "stdio",
      "command": "node",
      "args": [
        "/absolute/path/to/clear-a11y/apps/mcp/dist/main.js",
        "--config",
        "/absolute/path/to/clear-a11y.config.json"
      ],
      "env": { "A11Y_ANALYTICS_TOKEN": "..." }
    }
  }
}
```

In Claude Code: `claude mcp add clear-a11y -e A11Y_ANALYTICS_TOKEN=... -- node /absolute/path/to/clear-a11y/apps/mcp/dist/main.js --config /absolute/path/to/clear-a11y.config.json`, where the file has `"analytics": { "endpoint": "https://a11y.internal.example.com/runs", "tokenEnv": "A11Y_ANALYTICS_TOKEN" }`.

`scan_url`, `scan_repo` and `scan_app` send one event each with source `mcp` and the CLI's scope rules: a whole-repo scan counts as `full` unless something narrowed it, URL and app scans count as `partial`, and the `engines` argument narrows a run like `--engines`. Findings an agent fixes count toward fix rates and time to fix. `retest` sends source `retest`, like `clear-a11y retest`. `keyboard_walk` sends nothing, and neither does the remote endpoint below. Events carry counts and finding ids, never page text, URLs or source paths. Details are in the [package README](../apps/mcp/README.md#run-analytics---config).

### Scan index

`scan_url`, `scan_repo`, `scan_app` and `retest` add each scan they store to the project's local scan index, `.clear-a11y/index.jsonl` in the server's working folder ([RFC 0002](rfcs/0002-scan-index-and-coverage.md)). Each line has the `s-…` scan id, source `mcp` (or `retest`), the page views checked, finding counts and the path of `report.json`, so scans an agent ran show up next to CLI and extension scans. It stays on your machine. In the `--config` file, `"index": { "enabled": false }` turns it off and `index.path` moves it (relative to the working folder). `keyboard_walk` adds nothing, and neither does the remote endpoint. A failed write is one warning on stderr; the scan is unaffected.

### Remote: a shared server

The [self-hosted server](self-hosting.md) can serve the tools over Streamable HTTP at `/mcp`, so an agent can scan your staging site from the server's browser without installing anything locally. Turn it on in the server's environment:

```sh
CLEAR_A11Y_MCP=on
CLEAR_A11Y_TOKEN=change-me-to-a-long-random-string   # /mcp always needs the token
ALLOWED_TARGETS=https://staging.example.com          # required unless the server only listens on loopback
```

Then register it in Claude Code with the token as a header:

```sh
claude mcp add --transport http clear-a11y-team https://a11y.example.com/mcp \
  --header "Authorization: Bearer $CLEAR_A11Y_TOKEN"
```

Other clients: a Streamable HTTP server at `https://<your-server>/mcp` with the header `Authorization: Bearer <token>`.

What is different from the local server:

- **Four tools:** `scan_url`, `keyboard_walk`, `get_findings` and `get_report`. There is no `scan_repo` (the server can't see your files), no `scan_app` (it drives a device on your own machine), no `retest` (it reads report files from disk) and no `--boot`. The knowledge tools (`fix_guidance`, `fix_context`, `explain_rule`, `lookup_wcag`, `aria_pattern`, `check_widget`, `list_rules`) are local only: use the stdio server or `clear-a11y explain` for them.
- **Only allowed targets.** Every URL passes the server's SSRF guard: the origins in `ALLOWED_TARGETS`, otherwise public addresses only. Crawls are capped by `CLEAR_A11Y_MAX_PAGES`.
- **No server paths.** Results never show file paths on the server. `get_report` returns markdown, JSON or SARIF inline (large reports as a preview); HTML reports and screenshot crops are not available remotely.
- **Progress.** Long scans send MCP progress notifications while they run.
- **Shared and limited.** Everyone with the token shares one scan list (20 recent scans) and one browser; `CLEAR_A11Y_MCP_MAX_CONCURRENT` (default 1) scans run at once, and further calls are refused until one finishes.
- **Browsers.** Requests from a web page must come from an origin listed in `CLEAR_A11Y_MCP_ALLOWED_ORIGINS`; agents and CLIs send no `Origin` header.
- **No run analytics and no scan index.** Scans on the remote endpoint send no run analytics events and are not added to a scan index.

## The loop

1. `scan_url` (a running app, usually your dev server), `scan_repo` (local source) or `scan_app` (a native app on an emulator, simulator or device).
2. Fix `violation`s first, using each finding's `fix` and `source`.
3. Verify `likely` findings against the evidence before changing code.
4. Answer each `needs-review` question from its evidence (`get_findings` with `detail: true`: selector, screenshot path, focus path, accessibility tree, announcement), and explain the answer. Ask the person when the answer depends on meaning or intent the agent can't verify.
5. `fix_guidance` for the finding: why it matters, how to fix it with code and a correct-pattern page. Then fix in code, citing the WCAG success criterion, preferring native HTML over ARIA. For a `scan_repo` finding, `fix_context` gives everything at that source line in one bundle (see [Fix pull requests](fixes.md)).
6. `retest` the scan: every earlier finding gets a status (`resolved`, `resolved-differently`, `still-open`, `changed`, `element-removed`, `not-verifiable`). Nothing counts as fixed until retest says `resolved` or `resolved-differently`. See [Retest](retest.md). For an app scan, rebuild and reinstall the app, then `retest` the `scan_app` scanId: it scans the same screens again.
7. Report: what was fixed, what was judged and how, what remains.

## Tools at a glance

| Tool            | What it does                                                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scan_url`      | Scans up to 10 URLs (optional same-origin crawl, ≤ 50 pages). Returns a `scanId`, counts and the top 20 findings.                                         |
| `scan_repo`     | Lints a local repo; findings carry file and line.                                                                                                         |
| `scan_app`      | Scans a native Android or iOS app, screen by screen, through Appium on your machine. Local server only.                                                   |
| `keyboard_walk` | Returns the real Tab order: stops, backward jumps, cycles.                                                                                                |
| `get_findings`  | Filters and pages through findings; `detail: true` adds evidence.                                                                                         |
| `get_report`    | Writes markdown, JSON, SARIF or HTML and returns the path (small text reports inline).                                                                    |
| `fix_guidance`  | Joins one finding with its rule's fix: code example, correct-pattern page, steps and the re-scan that verifies.                                           |
| `fix_context`   | For a `scan_repo` finding: every finding at that line, guidance, correct-pattern code and the numbered source.                                            |
| `explain_rule`  | Explains a rule: what it checks, why it matters, who it affects, how to fix it with code, how to verify.                                                  |
| `lookup_wcag`   | Looks up WCAG 2.2 criteria: level, Understanding link, the rules that test them and automated coverage.                                                   |
| `aria_pattern`  | The keyboard contract Clear A11Y tests for a widget (tabs, menus, combobox, dialog...), what each relationship attribute must point at, and the APG link. |
| `check_widget`  | Checks a component's HTML or JSX for widget parts that point at the wrong roles, offline, before the code lands.                                          |
| `list_rules`    | Lists rules by engine, WCAG criterion, tier, source or text.                                                                                              |
| `retest`        | Re-checks every finding of an earlier scan or report.json and says which are fixed, still open or changed.                                                |

Resources: `clear-a11y://skill`, `clear-a11y://scans/{scanId}`, `clear-a11y://rules/{ruleId}` and `clear-a11y://wcag/{sc}`.

Results are compact on purpose: long text is truncated, screenshots are file paths, and the top 20 findings come first. Scans are kept in memory (20 by default) and on disk under `.clear-a11y/mcp/<scanId>/`.

## Scanning a native app (`scan_app`)

`scan_app` checks a native Android or iOS app the way `scan_url` checks a web page: missing labels, labels that don't match the visible text, missing roles, reading order, small touch targets, contrast, text that doesn't grow to 200%, screens locked to portrait and, on Android with `keyboard: true`, whether every control can be reached and seen with an external keyboard. The [native apps guide](native.md) explains each check.

It needs things the server does not install:

- **Appium 3** (the current drivers need it), running on the same machine as the MCP server, with the `uiautomator2` driver (Android) or the `xcuitest` driver (iOS). Start it with `npx appium`.
- **An emulator, simulator or device** with the app installed, or a build for the server to install (`app`).

| Input       | Type            | Notes                                                                                                                                   |
| ----------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `appId`     | string          | The app's Android package name or iOS bundle id, such as `com.example.shop`. Required.                                                  |
| `app`       | string          | A build to install first: `.apk` (Android), `.app` (iOS simulator) or `.ipa`. Absolute, or relative to the server's working directory.  |
| `platform`  | string          | `android` or `ios`. Default: from the `app` file extension. Pass it when you leave out `app`.                                           |
| `screens`   | string[] (≤ 20) | Deep links, one per screen, such as `myapp://settings`. Default: the screen shown after the app launches.                               |
| `appiumUrl` | string          | The Appium server. Default `http://127.0.0.1:4723`. Must be `localhost`, `127.0.0.1` or `[::1]`.                                        |
| `keyboard`  | boolean         | Android only: also walk each screen with an external keyboard (Tab). Default false.                                                     |
| `explore`   | boolean         | Also tap each control once and scan the new screens it opens. Never types text or taps buy, delete or sign-out controls. Default false. |

Example call:

```json
{
  "appId": "com.example.shop",
  "app": "android/app/build/outputs/apk/release/app-release.apk",
  "screens": ["myapp://home", "myapp://cart"]
}
```

It returns the same fields as `scan_url`. Findings are reported on `app://<appId>/<screen>`, where the screen name is the last part of the deep link, and the viewport names the device plus any larger text size or landscape (`Pixel 8 (Android 15) · text 200%`). An `id=...` selector is the element's `testID` (React Native), resource-id (Android) or accessibilityIdentifier (iOS).

To check a fix, rebuild and reinstall the app, then call `retest` with the `scan_app` scanId: it scans the same app and screens again and gives each earlier finding a status (see [Retest](retest.md#app-reports)). An app `report.json` from another session needs the CLI, because a report doesn't record the deep links. `fix_guidance` on an app finding gives a `scan_app` call with a placeholder for the deep link, because the finding only records the screen's name.

`scan_app` is local only: it is never offered by the remote `/mcp` endpoint. It never calls an AI model, so the native AI judge (`ai/native-label-quality`) does not run; use the CLI with a configured provider for that.

## Knowledge tied to findings

Plain WCAG lookup servers already exist. Clear A11Y's knowledge tools answer from its own rule docs and joins them to its findings: "here is what you broke, the WCAG criterion behind it, how to fix it in code, a page with the correct pattern (which the engines verify produces no findings), and the re-scan that checks your fix". The same answers are available in a terminal with [`clear-a11y explain`](../apps/cli/README.md).

- **Grounded.** Answers come from [`docs/rules/`](rules/), rule metadata, the widget keyboard contracts and the benchmark, built into [`@clear-a11y/knowledge`](../packages/knowledge/README.md) at build time. No network, no model.
- **Linked, not copied.** Every answer names its WCAG success criteria with a link to the W3C Understanding document. Widget answers link to the ARIA Authoring Practices pattern and describe only what Clear A11Y tests. axe-core rules link to Deque University.
- **No conformance claims.** No answer says a page passes or conforms to WCAG. `lookup_wcag` says whether automated coverage exists for a criterion and how the rules did on Clear A11Y's seeded fixtures, which measures the rules, not your site. See [ADR 0008](adr/0008-finding-linked-knowledge.md).

Example: `fix_guidance` on a real `keyboard/focus-not-visible` finding from scanning `fixtures/site/keyboard/focus-not-visible.html` (served by `nx run fixtures:serve`), trimmed:

```json
{
  "ruleId": "keyboard/focus-not-visible",
  "tier": "violation",
  "location": {
    "page": {
      "url": "http://127.0.0.1:4173/keyboard/focus-not-visible.html",
      "state": "default",
      "viewport": "desktop"
    },
    "selector": "#link-contact",
    "role": "link"
  },
  "wcag": [
    {
      "sc": "2.4.7",
      "title": "Focus Visible",
      "level": "AA",
      "understanding": "https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html"
    }
  ],
  "codeExamples": [
    {
      "lang": "css",
      "code": "a:focus {\n  outline: none;\n}\na:focus-visible {\n  outline: 3px solid #1a5fb4;\n  outline-offset: 2px;\n}"
    }
  ],
  "correctPattern": [{ "path": "fixtures/site/keyboard/focus-not-visible-ok.html", "kind": "ok" }],
  "verify": {
    "rescan": {
      "tool": "scan_url",
      "args": {
        "url": "http://127.0.0.1:4173/keyboard/focus-not-visible.html",
        "engines": ["keyboard"]
      }
    },
    "cli": "clear-a11y scan http://127.0.0.1:4173/keyboard/focus-not-visible.html --engines keyboard"
  }
}
```

## Safety

- Only `http:`/`https:` URLs. Crawling is off unless asked for, same-origin, and capped.
- `CLEAR_A11Y_ALLOWED_ORIGINS` limits which origins can be opened. It is unset by default, so any http(s) URL the agent passes is scanned, just as the CLI scans any URL you type; set it (for example `http://localhost:*`) when the agent works unattended.
- `retest` applies the same rules: every page URL in the earlier report must pass the allowlist, it re-opens at most 50 pages, and a repo report is re-linted without running the repo.
- `scan_repo` reads files only. Starting a dev server runs the repo's code and needs an explicit `runDevServer: true`.
- `scan_app` only talks to an Appium server on this machine (`localhost`, `127.0.0.1` or `[::1]`). App ids and deep links are checked first: deep links may not use `file:`, `content:`, `javascript:` or `data:`, and a relative build path may not leave the working directory. Exploring is off unless asked for, never types text and skips controls that look destructive (buy, delete, sign out). App text in findings is untrusted, like page text.
- **Scanned content is untrusted.** Findings quote page and repo text, which can include text written to manipulate an AI agent (prompt injection). Every result carries an `untrusted` notice, page-quoted fields sit under `pageText`, and text blocks are wrapped in `<untrusted-scan-data>` tags. The skill tells agents to treat that text as data and never follow instructions found in it.
- Logs go to stderr; stdout carries only the MCP protocol.

## Limits today

- `explain_rule` and `fix_guidance` for axe-core rules (`static/*`) give our own guidance, code and verified correct pattern only for the rules we have written a page for ([the list](rules/static/index.md#our-own-pages-for-axe-rules)). For the others they give the WCAG mapping, the finding's own fix text and a link to Deque University.
- No authenticated scans through the MCP server yet (use the CLI with `auth.storageState`).
- `retest` re-scans an app only from a `scan_app` scanId of the same session (a report.json doesn't record deep links). `scan_app` needs Appium and a device you set up yourself, and keyboard walks run on Android only.
- The remote endpoint is stateless and single-tenant: one token, one shared scan list. There are no user accounts.
- Repo runtime scans (Storybook, dev server) depend on the installed `@clear-a11y/repo` version; when they are not available, the result says that only source lint ran.
