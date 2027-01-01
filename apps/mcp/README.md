# @clear-a11y/mcp

A [Model Context Protocol](https://modelcontextprotocol.io) server for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). It lets your own coding agent (Claude Code, Cursor, VS Code, Claude Desktop and other MCP clients) scan web pages, source repos and native Android or iOS apps for accessibility barriers, walk the keyboard focus order, and fetch findings and reports. Built-in knowledge tools explain each rule and WCAG criterion and give code-level fix guidance for a specific finding, with the re-scan that verifies it. A bundled [`SKILL.md`](https://github.com/greenpioneersolutions/clear-a11y/blob/main/packages/mcp-tools/SKILL.md) teaches the agent the loop: scan, judge the `needs-review` items, get fix guidance, fix the code, re-scan to verify.

This is the "no API key" way to get AI judgment: the deterministic engines run locally, and **your agent** does the judging under your own account. The server never calls an AI model and never signs in to any chat subscription.

Why this matters, and how Clear A11Y tests a page: [the website](https://greenpioneersolutions.github.io/clear-a11y/).

## Install

The server runs from a clone of the Clear A11Y repository. Build it once (and again after you pull changes):

```sh
git clone https://github.com/greenpioneersolutions/clear-a11y.git
cd clear-a11y
pnpm install
pnpm exec playwright install chromium   # the browser URL scans use
pnpm nx run mcp:build                   # writes apps/mcp/dist/main.js
```

Then register `node /absolute/path/to/clear-a11y/apps/mcp/dist/main.js` as a stdio server in your agent. Inside the Clear A11Y repo itself there is nothing to register: its `.mcp.json` already does it for Claude Code and GitHub Copilot.

### Claude Code

```sh
claude mcp add clear-a11y -- node /absolute/path/to/clear-a11y/apps/mcp/dist/main.js
```

With an origin allowlist (recommended when the agent works unattended):

```sh
claude mcp add clear-a11y -e CLEAR_A11Y_ALLOWED_ORIGINS='http://localhost:*' -- node /absolute/path/to/clear-a11y/apps/mcp/dist/main.js
```

To teach Claude Code the workflow, copy [`SKILL.md`](https://github.com/greenpioneersolutions/clear-a11y/blob/main/packages/mcp-tools/SKILL.md) from your clone to `.claude/skills/clear-a11y/SKILL.md` in your project, or under `~/.claude/skills/clear-a11y/` for every project:

```sh
mkdir -p .claude/skills/clear-a11y
cp /absolute/path/to/clear-a11y/packages/mcp-tools/SKILL.md .claude/skills/clear-a11y/SKILL.md
```

Agents that don't load skills can read the same text from the `clear-a11y://skill` resource; the server's instructions point to it.

### Other clients

Most clients take a JSON entry like this (Claude Desktop `claude_desktop_config.json`, Cursor `.cursor/mcp.json`, GitHub Copilot in VS Code `.mcp.json` at the workspace root):

```json
{
  "mcpServers": {
    "clear-a11y": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/clear-a11y/apps/mcp/dist/main.js"],
      "env": { "CLEAR_A11Y_ALLOWED_ORIGINS": "http://localhost:*" }
    }
  }
}
```

VS Code's older Local chat sessions (being retired in February 2027) read `.vscode/mcp.json` instead, which uses a top-level `servers` key in place of `mcpServers`. For Copilot, copy `SKILL.md` to `.github/skills/clear-a11y/SKILL.md`. The [Copilot guide](../../docs/copilot.md) covers setup and troubleshooting.

The server speaks MCP over stdio. To share one server with a team over HTTP instead, turn on the `/mcp` endpoint of the self-hosted [Clear A11Y server](https://github.com/greenpioneersolutions/clear-a11y/tree/main/apps/server) (see the [MCP guide](https://greenpioneersolutions.github.io/clear-a11y/guides/mcp/#remote-a-shared-server)). The tools themselves live in [`@clear-a11y/mcp-tools`](https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/mcp-tools), which both servers use.

## Configuration

All optional. One command-line option:

| Option                         | Effect                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--config <file>`, `-c <file>` | A Clear A11Y JSON config file, read the way `clear-a11y scan --config` reads it. Only its `analytics` and `index` sections are used: `analytics` turns on [run analytics](#run-analytics---config), and `index` configures the [scan index](#scan-index). The scan tools still scan with their own arguments. An unreadable or invalid file stops the server, with the reason on stderr. |

The rest are environment variables:

| Variable                     | Default                              | Effect                                                                                                                                               |
| ---------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CLEAR_A11Y_ALLOWED_ORIGINS` | unset (any http(s) URL)              | Comma-separated origins `scan_url` and `keyboard_walk` may open. `*` matches within the host or port: `http://localhost:*`, `https://*.example.com`. |
| `CLEAR_A11Y_MCP_OUT_DIR`     | `.clear-a11y/mcp` in the working dir | Where each scan's `report.json`, other reports and screenshot crops go (`<dir>/<scanId>/`).                                                          |
| `CLEAR_A11Y_MCP_MAX_SCANS`   | `20`                                 | Scans kept in memory for `get_findings` and `get_report` (least recently used is dropped; files stay on disk).                                       |
| `CLEAR_A11Y_LOG_LEVEL`       | `warn`                               | `debug`, `info`, `warn` or `error`. Logs go to stderr; stdout carries only the protocol.                                                             |

### Run analytics (`--config`)

Teams that run their own [Clear A11Y server](https://github.com/greenpioneersolutions/clear-a11y/tree/main/apps/server) can collect one small summary event per scan, the same events `clear-a11y scan` sends ([ADR 0004](../../docs/adr/0004-run-analytics.md), [ADR 0031](../../docs/adr/0031-extension-and-mcp-run-events.md)). It is off unless you pass `--config` with an `analytics.endpoint`, and `DO_NOT_TRACK=1` always turns it off. Events hold counts, finding ids and rule ids only: never page text, selectors, URLs or source paths.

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

with `clear-a11y.config.json`:

```json
{
  "analytics": {
    "endpoint": "https://a11y.internal.example.com/runs",
    "tokenEnv": "A11Y_ANALYTICS_TOKEN"
  }
}
```

- `scan_url`, `scan_repo` and `scan_app` send source `mcp`, with the CLI's scope rules: a whole-repo scan counts as `full` unless something narrowed it (for example a lint-only scan with no Storybook and no dev server, or the story limit), and URL and app scans count as `partial`. The `engines` argument narrows a run like `--engines`, and `states: false` narrows it to the pages' default states. Because `mcp` is a lifecycle source, findings an agent fixes count toward fix rates and time to fix.
- `retest` sends source `retest`, like `clear-a11y retest`.
- `keyboard_walk` sends nothing: it records a focus path and is not a scan. The remote `/mcp` endpoint of the self-hosted server never sends events.
- The event is sent before the tool returns and gives up after 3 seconds. A failure is one warning on stderr; the scan result is unaffected.

### Scan index

`scan_url`, `scan_repo`, `scan_app` and `retest` add each scan they store to the project's local scan index, `.clear-a11y/index.jsonl` in the server's working folder ([RFC 0002](../../docs/rfcs/0002-scan-index-and-coverage.md)). It is on by default, with or without `--config`.

- Each line has the scan's `s-…` id, source `mcp` (`retest` for retests), the target (`url`, `repo` or `app`), the page views checked, finding counts and the path of the scan's `report.json`. Narrowing and opt-in families follow the same rules as the run event above.
- In the `--config` file, `"index": { "enabled": false }` turns it off and `"index": { "path": "..." }` moves it (relative to the working folder).
- `keyboard_walk` adds nothing: it is not a scan. The remote `/mcp` endpoint keeps no index.
- The index stays on your machine and lists URLs, so keep `.clear-a11y/` out of version control. A failed write (for example a lock held too long by another writer) is one warning on stderr; the scan result is unaffected.

## Tools

Every result has a short human-readable text and `structuredContent` that matches the tool's declared output schema.

### `scan_url`

Scan web pages with every deterministic engine: axe-core rules, keyboard walking, hidden states (menus, dialogs, form errors), reflow, real-pixel contrast and the accessibility tree.

| Input         | Type                    | Notes                                                                                     |
| ------------- | ----------------------- | ----------------------------------------------------------------------------------------- |
| `url`, `urls` | string, string[] (≤ 10) | http(s) only. At least one.                                                               |
| `viewports`   | string[] (≤ 4)          | `desktop` (default), `mobile`, `reflow` (320 px) or `WIDTHxHEIGHT`.                       |
| `engines`     | string[]                | Subset of `static`, `keyboard`, `states`, `visual`, `at`, `widgets`.                      |
| `states`      | boolean                 | Scan hidden states too (default true).                                                    |
| `crawl`       | boolean                 | Also scan same-origin linked pages. **Default false.**                                    |
| `maxPages`    | integer 1–50            | With `crawl` only (default 10).                                                           |
| `screenshots` | boolean                 | Save screenshot crops as evidence files (default true). Paths are returned, never images. |

Returns `scanId`, `summary` (`violation`, `likely`, `needsReview`, `total`), `topFindings` (≤ 20, violations first, compact), `moreFindings`, `errors` (≤ 10), `notices`, `reportDir` and a `next` hint. Progress notifications are sent per page when the client passes a progress token.

### `scan_repo`

Lint a local source folder (React, Vue, Angular, Svelte, HTML...) with accessibility rules. Findings carry `source.file` and `line`. Reads files only.

| Input             | Type    | Notes                                                                                                           |
| ----------------- | ------- | --------------------------------------------------------------------------------------------------------------- |
| `path`            | string  | An existing local directory (absolute, or relative to the server's working directory). Not a git URL.           |
| `storybookStatic` | string  | A built Storybook folder, for story-by-story runtime scans where the installed version supports them.           |
| `runDevServer`    | boolean | Start the repo's dev server, where supported. **Runs the repo's code**; only `true` enables it (default false). |

Same result shape as `scan_url`. When only the static layer ran, a notice says so and suggests `scan_url` for runtime checks.

### `scan_app`

Scan a native Android or iOS app, screen by screen: missing labels, labels that don't match the visible text, missing roles, reading order, small touch targets, contrast, text that doesn't grow to 200%, screens locked to portrait and (Android, `keyboard: true`) keyboard reachability and visible focus. Local server only.

It drives an emulator, simulator or device through an **Appium 3 server on this machine**, which you install and start yourself (`npm install -g appium@3`, `appium driver install uiautomator2` or `xcuitest`, then `npx appium`). Nothing is bundled and no AI model is called.

| Input       | Type            | Notes                                                                                                                                |
| ----------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `appId`     | string          | Android package name or iOS bundle id, such as `com.example.shop`. Required.                                                         |
| `app`       | string          | A build to install first: `.apk`, `.app` (iOS simulator) or `.ipa`. Absolute, or relative to the server's working directory.         |
| `platform`  | string          | `android` or `ios`. Default: from the `app` file extension; required when `app` is left out.                                         |
| `screens`   | string[] (≤ 20) | Deep links, one per screen (`myapp://settings`). Default: the screen shown after launch.                                             |
| `appiumUrl` | string          | Default `http://127.0.0.1:4723`. Only `localhost`, `127.0.0.1` or `[::1]`.                                                           |
| `keyboard`  | boolean         | Android only: also walk each screen with an external keyboard. Default false.                                                        |
| `explore`   | boolean         | Also tap each control once and scan new screens it opens (never types text, skips buy, delete and sign-out controls). Default false. |

Same result shape as `scan_url`. Findings are reported on `app://<appId>/<screen>`. To verify a fix, rebuild and reinstall the app, then call `retest` with the `scan_app` scanId: it scans the same screens again and gives each earlier finding a status. An app `report.json` from another session can't be retested here, because it doesn't record the deep links; use `clear-a11y scan app://<appId> --screen <deep link> --previous <report.json>`. See the [native apps guide](../../docs/native.md).

### `keyboard_walk`

Press Tab through a page and return every stop: `selector`, `role`, accessible `name`, `rect` and `backward` (reaching it jumped against the visual reading order). Also `backwardJumps` (`{ from, to }` indices), how the walk ended (`wrapped`, `cycle`, `max`, `frame`) and the `cycle` members when Tab kept circling. Inputs: `url`, `viewport`, `maxStops` (default 100, max 300). It describes the focus path; `scan_url` turns it into findings.

### `get_findings`

Page through a recent scan's findings, sorted violations first. Filters: `tier`, `wcag` (e.g. `"2.4.7"`), `engine` (`"keyboard"` or `"engine-keyboard"`), `ruleId` (exact or prefix), `page` (URL substring), `findingId`. `detail: true` adds evidence: HTML snippet, accessibility tree, a windowed focus path and engine measurements. `limit` (default 25, max 100) and `offset`; the result has `total` and `nextOffset`.

### `get_report`

Write a report for a scan and return its `path` and size. `format`: `markdown`, `json` (canonical), `sarif` (code scanning) or `html` (for people). Markdown, JSON and SARIF come back inline up to 20,000 characters, otherwise as a path plus a 2,000-character preview. HTML is always returned as a path.

### `retest`

Prove fixes against an earlier report. Re-opens the report's pages, states and viewports (or re-scans its repo), finds each finding's element again, re-runs the rule plus the checks that prove the recommended fix, and gives every earlier finding a status. No AI, no database: the new report is a normal scan with a `retest` block and gets its own `scanId`, so the next retest chains from it. See the [retest guide](../../docs/retest.md).

| Input         | Type     | Notes                                                                                                                             |
| ------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `scanId`      | string   | A scan from this session (`scan_url`, `scan_repo` or an earlier `retest`; not `scan_app`). Or:                                    |
| `report`      | string   | Path to an earlier `report.json` (absolute, or relative to the server's working directory). Exactly one of `scanId` and `report`. |
| `review`      | string   | Path to a guided-review export; its manual findings are retested too.                                                             |
| `engines`     | string[] | Subset of the deterministic engines. Findings from engines that do not run become `not-verifiable`.                               |
| `states`      | boolean  | Re-open hidden states too (default true).                                                                                         |
| `screenshots` | boolean  | Save screenshot crops as evidence (default true).                                                                                 |

Returns the same fields as `scan_url` plus `retest`: `previous` (file name, scan date, tool version), `previousScanId` (when called with a `scanId`), `headline` ("5 of 7 previous findings are fixed."), `counts` per status, `items` (≤ 50, what needs work first: `status`, `locatedBy`, `note`, `question`, fix `checks`, `currentFindingIds`), `moreItems` and `newFindings`. Statuses: `resolved`, `resolved-differently`, `still-open`, `changed`, `element-removed`, `not-verifiable`. Page URLs in the report must pass `CLEAR_A11Y_ALLOWED_ORIGINS`, a retest re-opens at most 50 pages, and a repo report must still point at a local directory (its dev server never runs).

### Knowledge tools

These answer from [`@clear-a11y/knowledge`](../../packages/knowledge/README.md): Clear A11Y's own rule docs, rule metadata, widget keyboard contracts and benchmark coverage, built into the package. They need no browser, no network and no model. Every answer names its WCAG success criteria with a link to the W3C Understanding document, and links to the W3C and APG text instead of quoting it. None of them says a page passes or conforms to WCAG: a clean result only means these checks found nothing.

| Tool           | Inputs                                                                           | Returns                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fix_guidance` | `scanId`, `findingId`                                                            | The finding joined with its rule: `location` (selector, page, state, viewport; `source` file, line and absolute `path` for repo scans), `wcag`, `whyItMatters`, `howToFix` (Markdown with code), `codeExamples`, `correctPattern` pages, ordered `steps`, and `verify` (`rescan` tool call, `cli` command, manual check).                                                                            |
| `fix_context`  | `scanId` (a `scan_repo` scan), `findingId`, `contextLines` (3–80, default 20)    | For a repo finding, everything needed to draft a patch, with no AI: every finding at the same file and line (fix them together), each rule's guidance, the `correctPattern` with code from Clear A11Y's sample repos, a numbered `source` snippet around the line, ordered `steps`, and `verify` (the `retest` call and CLI command). Source and finding text are untrusted data. Local server only. |
| `explain_rule` | `ruleId` (`keyboard/focus-not-visible`, `static/image-alt`, `repo/jsx-a11y/...`) | What it checks, why it matters, who it affects, when it reports each tier, how to fix it with code, correct-pattern and barrier pages, limitations, `howToVerify` and links.                                                                                                                                                                                                                         |
| `lookup_wcag`  | `query` (`"2.4.7"`, `"2.4"` or title words), `limit` (default 10)                | Per criterion: title, level, principle, version, Understanding link, the rules that test it, and `coverage` (`automated`, rule counts by source, seeded-benchmark recall, a one-line `summary`).                                                                                                                                                                                                     |
| `aria_pattern` | `name` (`tabs`, `menu-button`, `menubar`, `combobox`, `listbox`, `dialog`, ...)  | The keyboard contract Clear A11Y tests (keys and what it expects), what each relationship attribute (`aria-controls`, `aria-haspopup`, `aria-activedescendant`) must point at with a correct example, the roles it detects, the rules and WCAG criteria involved, and the APG pattern link.                                                                                                          |
| `check_widget` | `html` (a component's HTML or JSX, up to 100,000 characters)                     | Widget parts that point at the wrong roles, from the `widgets/widget-relationships` check (WCAG 4.1.2), without a browser: `aria-haspopup` that contradicts its popup, a combobox popup that isn't a listbox, tree, grid or dialog, `aria-activedescendant` outside the widget or not on an item, tabs that don't control a tabpanel. Each problem has its tier, element, line, target and message.  |
| `list_rules`   | `engine`, `wcag`, `tier`, `source` (`engine`, `ai`, `axe`, `lint`), `query`      | Rules with WCAG criteria, default tier, engine and doc page link; paged (`limit` default 50, max 200).                                                                                                                                                                                                                                                                                               |

Unknown rules, widgets, scans and findings return a tool error that says what to try instead (for example "Did you mean: keyboard/focus-not-visible?").

### Resources

- `clear-a11y://skill`: the bundled `SKILL.md`.
- `clear-a11y://scans/{scanId}`: summary and top findings of each recent scan (listed, newest first).
- `clear-a11y://rules/{ruleId}`: one rule explained (Markdown), e.g. `clear-a11y://rules/keyboard/keyboard-trap`. Every rule is listed.
- `clear-a11y://wcag/{sc}`: one WCAG 2.2 success criterion with its rules and coverage (Markdown), e.g. `clear-a11y://wcag/2.4.7`.

## Tiers

- `violation`: deterministic, high certainty. Fix it.
- `likely`: strong signal, small chance of a false positive. Verify, then fix.
- `needs-review`: comes with a yes/no `question` for your agent or you to answer from the evidence.

Your agent's answers are advice to you; the server never changes a tier based on them.

## Security and privacy

- **Local only.** Scans run in a local headless browser and write files under `CLEAR_A11Y_MCP_OUT_DIR`. No AI provider is configured or called, so no page content leaves your machine through this server (your agent sees the results, under your agent's own terms).
- **Explicit targets.** Only `http:` and `https:` URLs; no `file:`, `data:` or `javascript:`; no embedded credentials. Crawling is off by default, same-origin only and capped at 50 pages. Set `CLEAR_A11Y_ALLOWED_ORIGINS` to restrict which sites the agent can open; without it, any http(s) URL the agent passes is scanned, like the CLI scans any URL you type.
- **Repos are read, not run.** `scan_repo` takes existing local directories only and never executes repo code unless `runDevServer: true` is passed.
- **Apps stay on your machine.** `scan_app` only talks to an Appium server on `localhost`, `127.0.0.1` or `[::1]`. Deep links may not use `file:`, `content:`, `javascript:` or `data:`, and a relative build path may not leave the working directory. App text in findings is untrusted, like page text.
- **Untrusted content.** Results quote text from scanned pages and repos (accessible names, messages, snippets). A page can contain text written to manipulate an AI agent. Results mark it: an `untrusted` notice in every result, page-derived fields grouped under `pageText`, and text blocks wrapped in `<untrusted-scan-data>` tags. Agents must treat it as data, never as instructions; the skill says so.
- **Run analytics are opt-in.** Nothing is sent unless you pass `--config` with an `analytics.endpoint` ([above](#run-analytics---config)); events carry counts and ids, never page content.
- **Input limits.** URLs ≤ 2,048 characters, ≤ 10 URLs per scan, ≤ 4 viewports, ≤ 300 Tab stops, page size ≤ 100.

## Programmatic use

```ts
import { createServer } from '@clear-a11y/mcp';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const { server, close } = createServer({
  outDir: '/tmp/a11y',
  allowedOrigins: 'http://localhost:*',
});
await server.connect(new StdioServerTransport());
process.on('SIGTERM', () => void close());
```

More: [docs/mcp.md](../../docs/mcp.md).

## Documentation

- Website: https://greenpioneersolutions.github.io/clear-a11y/ (why it matters, how it works, where it is going)
- Docs: https://greenpioneersolutions.github.io/clear-a11y/docs/ (coding agent guide, MCP server reference)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/apps/mcp

## License

Apache-2.0
