# ADR 0031: Run events from the Chrome extension and the MCP server

- Status: Accepted
- Date: 2026-12-09

## Context

ADR 0004 and ADR 0026 define opt-in run analytics: each run sends one small event to a server the team runs, and `clear-a11y analytics` turns the stored runs into `analytics.html`. The event's `source` says which entry point produced the run. Today the sources are `cli`, `action`, `playwright`, `retest`, `fix`, `watch`, `schedule` and `desktop`.

Two entry points never send an event:

- **The Chrome extension.** In Local mode the extension hands the tab to the bridge (`clear-a11y connect`), which runs every engine and saves a normal report (ADR 0027). The bridge already has the user's config, but it never calls `reportRun`. In Solo mode the extension runs only axe-core inside the tab. No Node process is involved and nothing is saved.
- **The MCP server.** `scan_url`, `scan_repo`, `scan_app` and `retest` run the same scanner as the CLI, but the server reads no config file, so it has no `analytics` settings and sends nothing.

Teams that work mostly through the extension or a coding agent therefore don't show up on the dashboard. Their fixes are invisible too.

The privacy rules from ADR 0004 and ADR 0026 still apply. Nothing is sent unless `analytics.endpoint` is set, `DO_NOT_TRACK` always wins, and events never carry URLs, selectors, page text, names, messages, evidence or source paths.

## Decision

1. **Two new sources.** `RUN_EVENT_SOURCES` in `@clear-a11y/core` gains `extension` and `mcp`. Only the enum grows, so the event schema stays version 2. The schema is strict, so a server that predates this change refuses events from these sources. As ADR 0026 says, upgrade the server before the clients. `reportRun` never throws: an old server's refusal becomes a warning.

2. **`mcp` moves the finding lifecycle.** `mcp` joins `LIFECYCLE_SOURCES`. The MCP tools run the same engines and the same scanner as the CLI, so their runs prove the same things.
   - `scan_url`, `scan_repo` and `scan_app` send `source: 'mcp'`. Scope, narrowing, `coverage.optIn` and page hashes follow the CLI's rules exactly. A whole-repo scan is `full` unless it was narrowed. URL and app scans are `partial`. `analytics.scope` overrides an MCP scan that was not narrowed, the same way it overrides a CLI scan.
   - The `retest` tool sends `source: 'retest'`, as `clear-a11y retest` does. A retest means the same thing whichever entry point ran it.
   - `keyboard_walk` sends nothing. It records a focus path and is not a scan.

3. **`extension` is counted but doesn't move the lifecycle.** Each Local-mode scan sends `source: 'extension'`, `scope: 'partial'` and `target: 'url'`. The event is stored, counted and shown per source, like `desktop` events, but `extension` is not added to `LIFECYCLE_SOURCES`. The extension scans the tab in whatever state the user left it: a menu open, a form half filled, a step of a flow. Its page key can't say which of those states was scanned. A finding missing from that scan proves nothing about the page's usual state. Page hashes follow the usual `analytics.pageHashes` rule, so a later coverage view can count these scans.

4. **Where the settings come from.**
   - The bridge reads `analytics` from the config that `clear-a11y connect --config` already loads, and calls `reportRun` once a Local scan has finished, whether or not its report was saved.
   - The MCP server gets a `--config <file>` option (`ServerOptions.config` in `@clear-a11y/mcp-tools`). Without it, no event is sent. Warnings go to stderr, because stdout carries the protocol.

5. **One copy of the scope rules.** `cliNarrowing` and `cliScanScope` move from `apps/cli/src/analytics-scope.ts` to `@clear-a11y/runner`, renamed `scanNarrowing` and `scanScope`. The CLI, the bridge and the MCP tools call the same functions, so the three entry points can't drift, and the apps stay thin.

6. **Not covered by this decision.**
   - **Solo mode sends nothing.** It runs only axe-core. Sending from the extension itself would need a network permission to the analytics endpoint, which ADR 0027 deliberately avoids. The docs say so.
   - **The remote MCP endpoint (`/mcp` on the server) sends nothing.** Those scans run on the server that stores the events. Recording them directly in the run store is later work.

## Consequences

- The dashboard can show extension and agent activity next to CLI, Action and Playwright runs. Fixes found by an agent through the MCP tools count toward fix rates and time to fix.
- Extension runs add to counts and per-source breakdowns but never mark a finding fixed. A team that audits mainly in the browser still has to fix-verify through a retest, a CLI scan or a scheduled scan.
- Public API changes, which go in the changelog:
  - `@clear-a11y/core`: two new `RUN_EVENT_SOURCES` values, and `mcp` in `LIFECYCLE_SOURCES`.
  - `@clear-a11y/runner`: `scanNarrowing` and `scanScope`.
  - `@clear-a11y/mcp-tools`: `ServerOptions.config`.
  - The MCP server's `--config` option.

  The Finding schema does not change.

- Old servers refuse events from the new sources. The analytics docs and the upgrade notes say so.
- Docs to update: ENTERPRISE.md, the analytics guide, the `connect` section of the CLI guide, the MCP guide, and the extension guide (including the note that Solo mode is never reported).

## Alternatives considered

- **Make `extension` a lifecycle source.** Rejected for now. A scan of a page in an unknown state could mark findings in the usual state as fixed. If the extension later records which state it scanned (for example by matching the tab against the states the state explorer finds), this can be revisited in a new ADR.
- **Send Solo-mode events from the extension.** Rejected. It needs a host permission for the endpoint and a place to keep the token in the browser, it reports axe-core alone, and ADR 0027 keeps the extension free of network calls of its own.
- **Send MCP retests as `mcp`.** Rejected. `retest` already has its own meaning in the lifecycle (rule c in ADR 0026), and splitting it by entry point would make retest counts depend on who asked.
- **One `agent` source for every AI tool.** Rejected. The MCP server is the only agent entry point, and `mcp` names it precisely.
