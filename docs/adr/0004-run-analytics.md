# ADR 0004: Opt-in run analytics sent to your own server

- Status: Accepted
- Date: 2026-12-04

## Context

Enterprise accessibility teams receive work from developers and can't tell whether anyone ran an accessibility check before handoff. They also can't see which problems keep coming back across teams. They want to be able to tell leadership "developers found and fixed X issues before the audit, and these rules recur most".

That needs some record of scans, and AGENTS.md sets firm limits on any such record:

- **Open and self-hostable:** no required SaaS, no required secrets, and nothing may depend on a vendor service.
- **Security and privacy:** page and repo content is untrusted and private. Nothing leaves the machine unless the user configured where it goes, and the default sends nothing.
- **Practice what we preach:** a tool that tests sites for barriers must not quietly report on its own users.

## Decision

Add **run analytics**: one small summary event per CLI scan, sent only to an endpoint the user configures, normally the organization's own Clear A11Y server.

**Off by default.** A new config section has three fields:

```json
{
  "analytics": {
    "endpoint": "https://a11y.internal.example.com/runs",
    "repo": "acme/checkout-web",
    "tokenEnv": "CLEAR_A11Y_ANALYTICS_TOKEN"
  }
}
```

- `endpoint` defaults to `""`. When it is empty, the CLI makes no network call and doesn't run any git command. There is no built-in or vendor endpoint, and there never will be.
- `DO_NOT_TRACK=1` (or `true`) turns sending off, even when an endpoint is configured.
- `tokenEnv` names an environment variable that holds the server's bearer token. As with `ai.apiKeyEnv`, the token itself is never stored in config.
- `repo` overrides the repo name. By default the name is read from the git `origin` remote, keeping only the last two path segments (`acme/checkout-web`). The host, port, user name and any credentials are dropped.

**The event** is described by `RunEventSchema` in `@clear-a11y/core`. The schema is strict, so a field that isn't listed is rejected:

| Field           | Content                                                                              |
| --------------- | ------------------------------------------------------------------------------------ |
| `schemaVersion` | `1`                                                                                  |
| `runId`         | Random UUID per run                                                                  |
| `timestamp`     | When the scan finished                                                               |
| `tool`          | `{ name: "clear-a11y", version }`                                                    |
| `repo`          | `{ name?, commit? }`, when known                                                     |
| `target`        | `{ type: "url" \| "repo" \| "app", pages }`: distinct pages (or app screens) scanned |
| `counts`        | `{ total, byTier, bySc }`                                                            |
| `findings`      | `[{ id, ruleId, tier }]`, at most 1000 (`truncated: true`)                           |

The event never contains page text, DOM, selectors, accessible names, messages, evidence, screenshots, source paths, URLs (with or without query strings), page titles or user names. The builder (`buildRunEvent` in `@clear-a11y/runner`) copies only those fields. Each field is restricted by a pattern: rule ids, SC numbers, hex commit hashes, plain repo names and 64-character id tokens. Finding ids that aren't already hashes are hashed. A test plants distinctive strings in every page-derived field of a scan result and asserts that none of them, or any fragment of them, appears in the event.

**Sending** (`reportRun` in `@clear-a11y/runner`, called by the CLI after it writes reports):

- one `POST` of `application/json`, with a 3-second timeout;
- redirects are refused, so the token only ever goes to the configured URL;
- on any failure, one line goes to stderr and the function returns. It never throws, and it never changes the scan's exit code.

**Receiving** (`apps/server`):

- `POST /runs` validates against the same strict schema and stores the event in SQLite at `<DATA_DIR>/analytics.db` (`CLEAR_A11Y_ANALYTICS_DB`). It returns `201` for a new run and `200` for a run id it already has.
- `GET /runs/summary` returns runs per repo, the 10 rules found in the most runs, and total findings by tier.
- Both endpoints use the existing bearer-token guard.
- `POST /scans` refuses `analytics.endpoint`, because server scans don't send events and a request must not be able to make the server POST to a URL of its choosing.

**Placement.** The schema is in `core`, because both the CLI and the server use it and it stays dependency-free. The builder, git detection and sender are in `runner`. The CLI makes one call, and the server has one controller and a small store. Neither app contains analytics logic.

## Consequences

- Organizations can show that scans ran before handoff, see which rules recur, and track findings by tier, all on a server they run.
- New public API:
  - the `analytics` config key;
  - `RunEventSchema` and its types in core;
  - `buildRunEvent`, `reportRun`, `sendRunEvent`, `analyticsOffReason`, `detectGitInfo` and `repoNameFromRemote` in runner;
  - `POST /runs` and `GET /runs/summary` on the server;
  - the `CLEAR_A11Y_ANALYTICS_DB` setting.

  These are called out in the changelog through the commit messages.

- The Finding schema doesn't change.
- Finding ids are 53-bit hashes of rule, target and state. They let a server tell findings apart and spot the same finding in later runs, but someone who already knows a page's selectors could confirm a guess. The ids are included because the feature needs them, and the server receiving them belongs to the same organization that owns the pages.
- With several API containers, events go to whichever container receives them. Point `analytics.endpoint` at one instance, or put the analytics file on storage that safely supports SQLite. SQLite on a network file system is not recommended.
- There's no retention policy or deletion endpoint yet. The data is a single SQLite file that the operator owns.
- Out of scope: dashboards, per-user tracking, diffing runs, and sending from the MCP server, the GitHub Action or the desktop app.

## Alternatives considered

- **Built-in or vendor endpoint, opt-out:** rejected. It breaks "no SaaS" and "nothing leaves the machine by default", and a project-run endpoint would be phoning home.
- **Sending the full `report.json`:** rejected. It contains URLs, selectors, HTML snippets and screenshots. Teams that want full reports can already submit scans to the server through `POST /scans`.
- **Hashing repo names:** rejected. The organization owns both the repos and the server, and a hash would make the summary unreadable.
- **The event schema in runner only:** rejected. The server would then have to import runner to validate events, and the schema is a shared contract, which belongs in core.
- **A CLI flag instead of config:** rejected for now. Analytics are an organization policy, so they belong in the shared config file. `DO_NOT_TRACK` is the per-user off switch.
