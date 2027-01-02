# Clear A11Y server

A self-hosted HTTP API for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y): submit a scan, poll its status, then fetch the findings and the JSON, HTML or SARIF report. It runs on a laptop with no extra services (SQLite queue) and in a container for a team (optionally with Redis and several workers).

The server is a thin NestJS app: it validates requests, puts jobs on the queue from [`@clear-a11y/queue`](../../packages/queue), and its worker calls `scan` (or `scanApp` for [native app scans](#native-app-scans)) from `@clear-a11y/runner` and the reporters from `@clear-a11y/reporter`. It has no detection logic of its own.

## Run it

```sh
pnpm install
pnpm nx run server:serve            # builds, then listens on http://127.0.0.1:3000
```

Or in a container with Docker or Podman (see [Containers](#containers-docker-or-podman)).

## API

All responses are JSON unless noted. When `CLEAR_A11Y_TOKEN` is set, every endpoint except `/health` needs `Authorization: Bearer <token>`. Errors look like `{ "statusCode": 400, "error": "Bad Request", "message": "...", "issues": [{ "path": "targets.0", "message": "..." }] }`; issues never repeat the values you sent.

| Method and path                                         | Does                                                                          |
| ------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `POST /scans`                                           | Queue a scan. `202` with the scan and a `Location` header.                    |
| `GET /scans?status=&limit=`                             | List scans, newest first (`limit` 1 to 200, default 50).                      |
| `GET /scans/:id`                                        | Status, progress, timestamps, error, summary when finished.                   |
| `DELETE /scans/:id`                                     | Cancel a queued or running scan.                                              |
| `GET /scans/:id/results`                                | The canonical JSON report (`ScanResult`). `409` until it succeeded.           |
| `GET /scans/:id/findings?tier=&wcag=`                   | Findings only, optionally filtered by tier and success criterion.             |
| `GET /scans/:id/report?format=html\|sarif\|json`        | A report file. HTML is served with a strict Content-Security-Policy.          |
| `POST /schedules`                                       | Create a recurring scan (cron, UTC). `201` with a `Location` header.          |
| `GET /schedules`                                        | List schedules, newest first.                                                 |
| `GET /schedules/:id`                                    | One schedule, with its next run time.                                         |
| `PATCH /schedules/:id`                                  | Change fields; `null` removes `name`, `config` or `webhookUrl`.               |
| `DELETE /schedules/:id`                                 | Delete the schedule and its run history (`204`). Scans stay.                  |
| `GET /schedules/:id/runs?limit=`                        | Run history, newest first, each with its diff summary.                        |
| `POST /schedules/:id/runs`                              | Run it now, outside the cron schedule. `202`.                                 |
| `GET /schedules/:id/latest-diff`                        | The newest run compared with the run before it.                               |
| `POST /runs`                                            | Store a run analytics event. `201` (`200` if known).                          |
| `GET /runs/summary?repo=&since=&until=&source=`         | Runs per repo and source, top 10 recurring rules, findings by tier, outcomes. |
| `GET /runs/lifecycle?repo=&since=&until=&findings=`     | Open, new, fixed and reopened findings, median time to fix, weekly trend.     |
| `GET /runs/export?format=csv\|json&kind=runs\|findings` | Runs or finding histories as JSON or CSV.                                     |
| `DELETE /runs/:runId`                                   | Delete one run and its findings.                                              |
| `DELETE /runs?repo=&before=`                            | Delete runs by repo and/or age (one filter required).                         |
| `/atlas/*`                                              | Atlas: stored scans, page history and search. See [Atlas](#atlas).            |
| `POST /mcp`                                             | Remote MCP endpoint (Streamable HTTP), when `CLEAR_A11Y_MCP=on`.              |
| `GET /health`                                           | `{ "status": "ok", "version", "queue" }`. No token needed.                    |

### Submit a scan

```sh
TOKEN=change-me-to-a-long-random-string
curl -s -X POST http://127.0.0.1:3000/scans \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
        "targets": ["https://example.com/", "https://example.com/contact"],
        "label": "nightly",
        "config": { "viewports": [{ "name": "mobile", "width": 375, "height": 667 }] }
      }'
```

```json
{
  "id": "6f1c0e7e-3a43-4a5e-9c1d-2f0b8c1d9a10",
  "status": "queued",
  "targets": ["https://example.com/", "https://example.com/contact"],
  "label": "nightly",
  "attempts": 0,
  "createdAt": "2026-10-31T10:00:00.000Z",
  "updatedAt": "2026-10-31T10:00:00.000Z",
  "links": { "self": "/scans/6f1c0e7e-3a43-4a5e-9c1d-2f0b8c1d9a10" }
}
```

The body is `{ targets: string[], config?: object, label?: string }`. `config` is the same shape as `clear-a11y.config.json` (see the CLI docs) and is validated by core's `ConfigSchema`; unknown keys are refused. The server also refuses settings that would make it touch things beyond the target: `auth.storageState` (a server file), `flows.files` and `flows.secretsFile` (server files; recorded flows aren't run yet, and when they are, they come inline and never use a secrets file on the server, per [ADR 0036](../../docs/adr/0036-flow-credentials.md)), `output.dir`, `crawl.sameOrigin: false`, `ai.baseUrl`, `ai.recordingsDir`, `ai.cli` and `ai.cliCommand` (the `cli` provider, which runs a local AI command-line tool, can't be chosen over the API), and limits the number of targets, `crawl.maxPages`, `timeoutMs` and viewports. App scans use a different body: see [Native app scans](#native-app-scans).

### Poll, then fetch

```sh
ID=6f1c0e7e-3a43-4a5e-9c1d-2f0b8c1d9a10
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3000/scans/$ID
# "status": "running", "progress": { "done": 1, "total": 2, "message": "https://example.com/contact" }
# ... later: "status": "succeeded", "summary": { "total": 7, "byTier": { ... } }

curl -s -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:3000/scans/$ID/findings?tier=violation"
curl -s -H "Authorization: Bearer $TOKEN" -o report.html "http://127.0.0.1:3000/scans/$ID/report?format=html"
curl -s -H "Authorization: Bearer $TOKEN" -o report.sarif "http://127.0.0.1:3000/scans/$ID/report?format=sarif"
curl -s -H "Authorization: Bearer $TOKEN" -X DELETE http://127.0.0.1:3000/scans/$ID   # cancel
```

A scan that throws ends `failed` with an `error` message and is not retried. A scan whose worker died (crash, container restart) is re-queued, up to 3 attempts.

### Native app scans

The server can also scan an Android or iOS app through an Appium server on its own machine ([Native apps](../../docs/native.md), ADR 0028). This is **off by default**, because an app scan drives a real emulator, simulator or device. To turn it on:

1. On the machine that runs the server's worker, install and start Appium 3 with the `uiautomator2` (Android) or `xcuitest` (iOS) driver, start an emulator, simulator or device, and install your app on it.
2. Set `CLEAR_A11Y_ALLOW_APP_SCANS=on` (also `true` or `1`), and `CLEAR_A11Y_APPIUM_URL` if Appium is not at `http://127.0.0.1:4723`.

Then send `kind: "app"`:

```sh
curl -s -X POST http://127.0.0.1:3000/scans \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
        "kind": "app",
        "appId": "com.example.shop",
        "platform": "android",
        "screens": ["myapp://home", "myapp://settings"],
        "label": "app nightly",
        "config": { "native": { "keyboard": true } }
      }'
```

The body is `{ kind: "app", appId: string, platform?: "android" | "ios", screens?: string[], config?: object, label?: string }`:

- `appId` is the Android package name or iOS bundle id, for example `com.example.shop`.
- `platform` is needed in practice: the server cannot tell it from a build, because builds are not accepted (see below). Without it the scan fails with "Cannot tell the platform".
- `screens` are deep links, one per screen, at most `CLEAR_A11Y_MAX_TARGETS`. Without them, the screen shown after the app launches is scanned. Links with the schemes `javascript:`, `data:`, `file:`, `vbscript:` and `blob:` are refused.
- `config` is the usual config. Other `native.*` options (`fontScales`, `orientation`, `keyboard`, `audit`, `screenReader`, `explore`, `timeoutMs` and so on) go in `config.native`.

The job lists its target as `app://<appId>`, and progress counts screens. Findings and reports come from the same endpoints as for web scans.

On top of the refusals for every scan request (`auth.storageState`, `flows.files`, `flows.secretsFile`, `output.dir`, `analytics.endpoint`, AI keys and URLs), an app scan request refuses:

| Field                                                                    | Why                                                                        |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `app`, `config.native.app`                                               | They name a build file on the server. Install the app on the device first. |
| `config.native.sourceRoot`                                               | It names a folder on the server.                                           |
| `config.native.appiumUrl`                                                | The Appium server is the operator's choice (`CLEAR_A11Y_APPIUM_URL`).      |
| `config.native.appId`, `config.native.platform`, `config.native.screens` | They go at the top level of the request (`appId`, `platform`, `screens`).  |
| `config.targets`                                                         | App scans have no web targets.                                             |

It also caps `config.native.timeoutMs` at `CLEAR_A11Y_MAX_TIMEOUT_MS` and `config.native.explore.maxScreens` at `CLEAR_A11Y_MAX_PAGES`. With app scans off, an app request gets `403`, and the worker also fails app jobs that were queued before the setting was turned off.

Things to know:

- The worker changes the text size with `adb` (Android) or `xcrun simctl` (iOS simulators), so those tools must be on the `PATH` of the machine that runs the worker, not only Appium's. The container image has neither: in a container, either run the worker on the device's host instead, or send `"config": { "native": { "fontScales": [] } }` to skip the larger text check.
- App scans open no web address, so `ALLOWED_TARGETS` and the SSRF guard do not apply to them. A request cannot point the server at another Appium server.
- Schedules and the remote MCP endpoint take web targets only.

## Scheduled scans

A schedule scans the same targets on a cron schedule, compares each run with the previous successful run, and can call a webhook when a run finds new violations.

```sh
curl -s -X POST http://127.0.0.1:3000/schedules \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{
        "name": "staging nightly",
        "targets": ["https://staging.example.com/"],
        "cron": "0 2 * * *",
        "config": { "crawl": { "enabled": true, "sitemap": true, "robots": true, "maxPages": 50,
                               "exclude": ["/admin"] } },
        "webhookUrl": "https://hooks.example.com/a11y"
      }'
```

```json
{
  "id": "b7c1d2e3-4f50-4a61-8b72-c3d4e5f60718",
  "name": "staging nightly",
  "targets": ["https://staging.example.com/"],
  "cron": "0 2 * * *",
  "timezone": "UTC",
  "config": {
    "crawl": {
      "enabled": true,
      "sitemap": true,
      "robots": true,
      "maxPages": 50,
      "exclude": ["/admin"]
    }
  },
  "enabled": true,
  "webhook": { "origin": "https://hooks.example.com" },
  "nextRunAt": "2026-12-05T02:00:00.000Z",
  "createdAt": "2026-12-04T15:12:09.120Z",
  "updatedAt": "2026-12-04T15:12:09.120Z",
  "links": {
    "self": "/schedules/b7c1…",
    "runs": "/schedules/b7c1…/runs",
    "latestDiff": "/schedules/b7c1…/latest-diff"
  }
}
```

- **Body.** `{ targets, cron, name?, config?, enabled?, webhookUrl? }`. `targets` and `config` follow the same rules as `POST /scans` (the SSRF guard, `ALLOWED_TARGETS` and the limits), checked when you save the schedule and again before every run.
- **Cron.** Five fields (`minute hour day-of-month month day-of-week`) or `@hourly`, `@daily`, `@weekly`, `@monthly`, `@yearly`, always in **UTC**. Ranges, steps, lists and names (`MON-FRI`, `JAN`) work. A schedule may not run more often than every `CLEAR_A11Y_MIN_SCHEDULE_MINUTES` (15 by default).
- **Discovery.** With `crawl.enabled`, `crawl.sitemap: true` also starts from the site's sitemap (the `Sitemap:` lines of robots.txt, else `/sitemap.xml`; same-origin sitemaps and pages only), and `crawl.robots: true` skips discovered pages that robots.txt disallows for the `clear-a11y` agent. The targets you list are always scanned. `crawl.include` and `crawl.exclude` apply to sitemap pages too, and `crawl.maxPages` caps the total.
- **Runs.** Every run is an ordinary scan (`/scans/:jobId`), labelled `schedule: <name>`. A run is skipped while the previous run of the same schedule is still queued or running. When the server was down through several run times, the schedule runs once when it comes back, not once per missed time.
- **Diff.** When a run succeeds, the server compares it with the schedule's previous successful run by finding id (see [Comparing runs](../../docs/reports.md#comparing-runs)): `new`, `fixed`, `recurring`, and `unverified` for findings on pages the new run could not check. `GET /schedules/:id/runs` shows the counts; `GET /schedules/:id/latest-diff` returns the full lists.

```sh
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3000/schedules/$SID/latest-diff
```

```json
{
  "scheduleId": "b7c1d2e3-…",
  "jobId": "a17b8857-…",
  "baselineJobId": "2fb5d830-…",
  "finishedAt": "2026-12-05T02:04:38.001Z",
  "diff": {
    "schemaVersion": 1,
    "summary": {
      "new": 1,
      "fixed": 1,
      "recurring": 0,
      "unverified": 0,
      "newByTier": { "violation": 1, "likely": 0, "needs-review": 0 },
      "fixedByTier": { "violation": 1, "likely": 0, "needs-review": 0 }
    },
    "new": [
      {
        "ruleId": "static/image-alt",
        "tier": "violation",
        "target": { "selector": "#deal" },
        "…": "…"
      }
    ],
    "fixed": [
      {
        "ruleId": "static/image-alt",
        "tier": "violation",
        "target": { "selector": "#hero" },
        "…": "…"
      }
    ],
    "recurring": [],
    "unverified": []
  }
}
```

### Webhooks

When a run finds **new violations** compared with the previous successful run, the server POSTs JSON to the schedule's `webhookUrl`. The first run has nothing to compare with, so it never calls the webhook. `likely` and `needs-review` findings alone don't trigger it.

```json
{
  "event": "clear-a11y.schedule.new_violations",
  "schedule": { "id": "b7c1d2e3-…", "name": "staging nightly" },
  "run": {
    "jobId": "a17b8857-…",
    "baselineJobId": "2fb5d830-…",
    "scheduledFor": "2026-12-05T02:00:00.000Z",
    "finishedAt": "2026-12-05T02:04:38.001Z"
  },
  "summary": {
    "new": 1,
    "fixed": 1,
    "recurring": 0,
    "unverified": 0,
    "newByTier": { "violation": 1, "…": 0 },
    "…": "…"
  },
  "newViolations": [
    {
      "ruleId": "static/image-alt",
      "wcag": ["1.1.1"],
      "url": "https://staging.example.com/deals",
      "selector": "#deal",
      "message": "Image has no text alternative…"
    }
  ],
  "links": {
    "diff": "/schedules/b7c1d2e3-…/latest-diff",
    "report": "/scans/a17b8857-…/report?format=html"
  }
}
```

- `newViolations` lists at most 20; the full list is at `links.diff`. Links are paths on this server.
- Headers: `Content-Type: application/json`, `X-Clear-A11y-Event: schedule.new_violations`, `X-Clear-A11y-Timestamp` (Unix seconds) and, when `CLEAR_A11Y_WEBHOOK_SECRET` is set, `X-Clear-A11y-Signature: sha256=<hex>`, the HMAC-SHA256 of `<timestamp>.<body>` with that secret. Check it, and reject old timestamps, before trusting the call.
- The webhook host must pass the same SSRF rules as scan targets, with `ALLOWED_WEBHOOKS` in place of `ALLOWED_TARGETS`: without it, only hosts that resolve to public addresses; with it, only the listed origins. It is checked when you save the schedule and again right before each call, and the connection goes to the address that was checked. Redirects are not followed. 10-second timeout, no retries; the outcome is in the run's `webhook` field.
- The API never shows the webhook URL back (it often contains a token), only its origin.

### Where schedules live

Schedules and their run history are stored in the SQLite file (`CLEAR_A11Y_DB`), also when the queue is BullMQ on Redis. With several containers, either let one of them run the scheduler (`CLEAR_A11Y_SCHEDULER=off` on the others) or put the SQLite file on the shared volume: claiming a due schedule is a single atomic update, so two schedulers never start the same run.

## Run analytics

Opt-in and off by default (ADR 0004, ADR 0026). When a team sets `analytics.endpoint` in its Clear A11Y config to this server's `/runs`, the CLI (`scan`, `retest`, `watch`, `fix`), the GitHub Action, the Playwright reporter and the desktop app each post one small event per run. Scheduled scans on this server are stored the same way, without a network call, under the repo name `schedules/<schedule id>`. The server stores events in SQLite (`CLEAR_A11Y_ANALYTICS_DB`, default `$DATA_DIR/analytics.db`) and summarizes them. Nothing else ever posts here. What each source sends, and when a finding counts as fixed, is in [ENTERPRISE.md](../../ENTERPRISE.md#analytics-proving-scans-ran-before-handoff).

`since`, `until` and `before` take a date (`2026-11-01`) or an ISO date-time. A date alone means the start of that UTC day, or the end of it for `until`. Write the `+` of a time zone offset as `%2B` in a query string; a bare `+` is read as a space.

### `POST /runs`

The body is a run event, validated against core's strict `RunEventSchema` (version 1 or 2; a version 1 event is stored as a `partial` run from the CLI). Unknown fields are refused with `400`, so the server never stores more than the counts, ids and hashes below. The response is `201 { "runId", "stored": true }` for a new run, or `200 { "runId", "stored": false }` when that `runId` was already stored (for example, a retried send).

```json
{
  "schemaVersion": 2,
  "runId": "57c0c433-896f-4d7e-8fcc-d18af97e0f11",
  "timestamp": "2026-12-05T02:51:06.308Z",
  "tool": { "name": "clear-a11y", "version": "0.1.0" },
  "repo": { "name": "acme/checkout-web", "commit": "7ff46ad8c12201e2777c6aafb7602f9928163b2d" },
  "source": "action",
  "target": { "type": "url", "pages": 2 },
  "coverage": {
    "scope": "partial",
    "pages": ["3f9a1c0be47d52a8c6e01f9d7b2a4c55", "a81d6e2f0c9b4735e1d8f6a2c0b9e347"],
    "optIn": ["ai"]
  },
  "counts": {
    "total": 1,
    "byTier": { "violation": 1, "likely": 0, "needs-review": 0 },
    "bySc": { "1.1.1": 1 }
  },
  "findings": [
    { "id": "0fa0aff03cecd7", "ruleId": "static/image-alt", "tier": "violation", "page": 0 }
  ]
}
```

- `source`: `cli`, `action`, `playwright`, `retest`, `fix`, `watch`, `schedule`, `desktop`, `extension` (the Chrome extension in Local mode) or `mcp` (the MCP server's scan tools).
- `coverage.scope`: `full` when the run checked the whole repo or site, otherwise `partial`. A load error or an engine error makes it `partial`, and so does a page where a default engine did not finish (the scan result's `incompletePages`: a time budget of states, widgets, at or visual, the `keyboard.maxFindingsPerRule` cap, or a read cap meant to cover the whole page: `keyboard.maxStops`, `keyboard.maxClickCandidates`, `at.virtualMaxStops`, `voice.maxControls`, the iframe limit of the keyboard walk, and `native.maxTabStops` for app scans; a read that failed (the virtual screen reader, the click-candidate read or its listener read), a keyboard walk that ended in a Tab cycle before it reached every tabbable element (not in a dialog), or a stuck native keyboard walk for `native/keyboard-unreachable`; sampling caps such as `states.maxStates` are not reported). Entries of the opt-in engines (AI judges, persona tasks) don't: they drop their family from `coverage.optIn` instead.
- `coverage.pages` (opt-in, `analytics.pageHashes`): salted HMAC-SHA256 hashes of each page, state and viewport scanned cleanly (no load error, engine error or default engine that did not finish), 32 hex characters each, at most 1000. A finding's `page` is an index into this list. The server never sees the salt or a URL.
- `coverage.optIn` (optional): the opt-in check families the run had on and finished, each at most once (a family in the scan result's `incompleteFamilies`, whose engine failed, or that has an `incompletePages` entry is left out): `ai` (an AI provider, every judge), `pdf` (`engines.pdf`), `persona` (persona tasks that can all run), `ocr` (`engines.ocr`), `flash` (`visual.flash`, with engine-visual on). App scans claim only `ai` (when a provider is on and `ai.judges` is empty or lists `native-label-quality`). Findings of those families (`ai/…`, `pdf/…`, `persona/…`, `ocr/…`, and `visual/flash-threshold` for `flash`) count as fixed by absence only in a run that lists the family. Stored in the `opt_in` column as a JSON array.
- `retest` (retest runs): `counts` per retest status and `fixed`, the ids of earlier findings the retest proved fixed.
- `review` (desktop guided reviews): `confirmed`, `rejected`, `skipped` and `manual` counts.
- `fix` (`clear-a11y fix`): `drafted`, `kept`, `dropped`, `skipped` and `error` counts.
- `repo` is optional. `findings` holds at most 1000 entries; when a run has more, or the event would not fit in 95 000 bytes, `truncated` is `true` and `counts` stay exact.

### `GET /runs/summary`

Filters (all optional): `repo`, `since`, `until`, `source`.

```sh
curl -s -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:3000/runs/summary?since=2026-12-01"
```

```json
{
  "runs": 4,
  "runsByRepo": [
    { "repo": "acme/account-app", "runs": 2, "lastRunAt": "2026-12-05T02:51:23.225Z" },
    { "repo": "acme/checkout-web", "runs": 2, "lastRunAt": "2026-12-05T02:51:15.813Z" }
  ],
  "topRecurringRules": [
    { "ruleId": "static/image-alt", "runs": 3, "repos": 2, "findings": 3 },
    { "ruleId": "repo/jsx-a11y/alt-text", "runs": 1, "repos": 1, "findings": 3 }
  ],
  "findingsByTier": { "violation": 6, "likely": 9, "needs-review": 1, "total": 16 },
  "bySource": [
    { "source": "cli", "runs": 2 },
    { "source": "action", "runs": 1 },
    { "source": "retest", "runs": 1 }
  ],
  "outcomes": {
    "retest": {
      "resolved": 3,
      "resolved-differently": 1,
      "still-open": 2,
      "changed": 0,
      "element-removed": 0,
      "not-verifiable": 1
    },
    "review": null,
    "fix": null
  }
}
```

- `runsByRepo`: most runs first. Runs that reported no repo name are grouped under `"repo": null`.
- `topRecurringRules`: the 10 rule ids found in the most runs, then by finding count. `repos` counts the distinct repos the rule appeared in.
- `findingsByTier`: sums the exact counts of every run.
- `bySource`: runs per source, most runs first.
- `outcomes`: the `retest`, `review` and `fix` counts summed over the matching runs; `null` when no run reported that block.

### `GET /runs/lifecycle`

Each finding's history, worked out from the stored runs per repo and target type (URL runs and repo runs are separate streams): when it was first and last seen, whether it is open or fixed, and how often it came back. A finding counts as fixed only when a later run from `cli`, `action`, `playwright`, `retest`, `watch`, `schedule` or `mcp` in the same repo, of the same target type, shows it is gone: a `full` run that was not truncated, a run whose page hashes include the finding's page, or a retest that lists its id. For a finding of an opt-in check family (rule id starting `ai/`, `pdf/`, `persona/` or `ocr/`, or the rule `visual/flash-threshold`), the first two count only when the run's `coverage.optIn` lists that family (`ai`, `pdf`, `persona`, `ocr` or `flash`). `fix`, `desktop` and `extension` runs never change a finding's status. Each listed finding carries its `target` (`url` or `repo`).

Filters (all optional): `repo`, `since`, `until`. `source` does not apply: the history spans every source. `findings=open`, `fixed` or `all` also lists the findings (at most 5000, then `"findingsTruncated": true`); the default, `none`, leaves the list empty.

```sh
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://127.0.0.1:3000/runs/lifecycle?repo=acme/checkout-web&since=2026-11-01&until=2026-11-30&findings=all"
```

```json
{
  "window": { "since": "2026-11-01T00:00:00.000Z", "until": "2026-11-30T23:59:59.999Z" },
  "summary": {
    "open": { "violation": 0, "likely": 1, "needs-review": 0, "total": 1 },
    "newInWindow": 2,
    "fixedInWindow": 1,
    "reopenedInWindow": 0,
    "timeToFix": {
      "count": 1,
      "medianMs": 259200000,
      "byTier": {
        "violation": { "count": 1, "medianMs": 259200000 },
        "likely": { "count": 0, "medianMs": null },
        "needs-review": { "count": 0, "medianMs": null }
      }
    }
  },
  "trend": [
    {
      "weekStart": "2026-11-02T00:00:00.000Z",
      "runs": 2,
      "open": { "violation": 0, "likely": 1, "needs-review": 0, "total": 1 },
      "new": 2,
      "fixed": 1,
      "reopened": 0
    }
  ],
  "findings": [
    {
      "repo": "acme/checkout-web",
      "target": "url",
      "id": "9b1c2d3e4f5a6b",
      "ruleId": "keyboard/focus-not-visible",
      "tier": "likely",
      "firstSeen": "2026-11-02T09:00:00.000Z",
      "lastSeen": "2026-11-05T09:00:00.000Z",
      "status": "open",
      "reopened": 0
    },
    {
      "repo": "acme/checkout-web",
      "target": "url",
      "id": "0fa0aff03cecd7",
      "ruleId": "static/image-alt",
      "tier": "violation",
      "firstSeen": "2026-11-02T09:00:00.000Z",
      "lastSeen": "2026-11-02T09:00:00.000Z",
      "status": "fixed",
      "reopened": 0,
      "fixedAt": "2026-11-05T09:00:00.000Z",
      "timeToFixMs": 259200000
    }
  ]
}
```

- `summary.open`: findings open at the end of the window, by tier.
- `newInWindow`, `fixedInWindow`, `reopenedInWindow`: how many findings were first seen, fixed or came back inside the window.
- `timeToFix`: the median time, in milliseconds, from a finding's latest opening (first seen, or its last reopen) to the run that showed it fixed, for findings fixed in the window, overall and by tier.
- The two "fixed" numbers differ on purpose: `fixedInWindow` counts fix transitions (a finding fixed, reopened and fixed again in the window counts twice), while `timeToFix.count` counts the findings that are fixed now and were fixed in the window.
- `trend`: one point per UTC week (starting Monday), at most 104: runs that week, open findings at the end of it, and how many were new, fixed and reopened. The first point covers its whole week, so it can include changes from just before `since`.

### `GET /runs/export`

For spreadsheets and BI tools. `kind=runs` (default) returns one row per run, filtered by `repo`, `since`, `until` and `source` like the summary, with the columns `run_id`, `timestamp`, `repo`, `commit`, `source`, `scope`, `target_type`, `pages`, `total`, `violation`, `likely`, `needs_review`, `truncated`. `kind=findings` returns each finding's history, filtered like the lifecycle, with the columns `repo`, `target`, `id`, `rule_id`, `tier`, `status`, `first_seen`, `last_seen`, `fixed_at`, `time_to_fix_ms`, `reopened`.

`format=json` (default) returns an array of rows. `format=csv` returns RFC 4180 CSV with a header row, as a download named `clear-a11y-runs.csv` or `clear-a11y-findings.csv`. A text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return (also after leading whitespace) gets a leading `'`, so spreadsheets don't run it as a formula. The export is not capped; `CLEAR_A11Y_ANALYTICS_RETENTION_DAYS` bounds it.

```sh
curl -s -H "Authorization: Bearer $TOKEN" -o runs.csv \
  "http://127.0.0.1:3000/runs/export?kind=runs&format=csv&repo=acme/checkout-web"
```

### `DELETE /runs/:runId` and `DELETE /runs`

`DELETE /runs/:runId` deletes one run and its findings: `200 { "deleted": 1 }`, or `404` when there is no such run. `DELETE /runs?repo=&before=` deletes every run of that repo, every run older than `before`, or, with both, runs of that repo older than `before`. At least one is required. It returns `{ "deleted": <count> }`.

### Retention and upgrades

- `CLEAR_A11Y_ANALYTICS_RETENTION_DAYS` (default `0`, keep everything): the server deletes runs older than this many days at start-up and then every 24 hours. Age comes from the event's `timestamp`, so runs loaded with an old timestamp are deleted at the next start-up or daily check.
- Finding histories are computed from the stored runs on every request, so deleting runs also removes them from the lifecycle.
- A new server migrates an existing `analytics.db` on its first start (new columns, timestamps rewritten to UTC). Back the file up before upgrading. Upgrade the server before the clients: older servers refuse version 2 events, and servers older than the `extension` and `mcp` sources refuse events from them.

## Atlas

Atlas ([RFC 0003](../../docs/rfcs/0003-atlas.md)) keeps every scan this server has run in one store at `$DATA_DIR/atlas.db`, with each page's history, finding statuses (open, fixed, not re-checked), a site map and search. Its routes are under `/atlas`. Uploads from other clients and the Atlas screens come in later releases.

### How scans get into Atlas

- Each scan is added when it finishes, sent by the client `server` ("Server scans"). At start-up the server also adds the newest 1,000 finished scans Atlas doesn't have yet, so an existing `DATA_DIR` fills Atlas on the first start. Adding a scan twice changes nothing.
- **Scheduled scans** carry an index entry with source `schedule`, the same description run analytics uses. So a later scheduled scan that covers a page in full can mark a finding fixed on it.
- **Scans started with `POST /scans`** carry no index entry. They open and reopen findings, but never mark one fixed. A later scan that doesn't show a finding leaves it visible as "not re-checked".
- Atlas never fails a scan. If a scan can't be added, the server logs a warning and adds it at the next start-up.

### Routes

Routes marked _admin_ change data. Everything else is _read_. Lists are paged with `limit` (1 to 1000, default 100) and `offset`, and answer with `total`, `limit` and `offset`. Pass `:origin` URL-encoded, for example `/atlas/sites/https%3A%2F%2Fexample.com/map`. Give each query parameter once: a repeated parameter gets `400`.

| Method and path                                        | Does                                                                                                                 |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `GET /atlas/info`                                      | `{ "openRead", "schemaVersion" }`. A UI shows the open-read banner from `openRead`.                                  |
| `GET /atlas/sites`                                     | Sites, with page counts and their maximum scan age.                                                                  |
| `GET /atlas/sites/:origin/map?maxAgeDays=`             | The site map: every known page, scanned or not, with coverage statuses and open findings. `404` for an unknown site. |
| `PATCH /atlas/sites/:origin` _admin_                   | Body `{ "displayName"?, "maxAgeDays"? }`. `maxAgeDays` is 1 to 3650, or `null` for the default (90).                 |
| `POST /atlas/sites/:origin/pages` _admin_              | Body `{ "urls": [...], "discoveredBy": "sitemap" \| "crawl" \| "link" }`. Every URL must be on that site.            |
| `GET /atlas/pages?site=`                               | Pages, optionally of one site.                                                                                       |
| `GET /atlas/pages/history?url=&viewport=`              | One page's versions, newest first: one per scan and viewport.                                                        |
| `GET /atlas/findings?url=&site=&status=&tier=`         | Finding statuses. `status` is `open`, `fixed` or `not-rechecked`.                                                    |
| `GET /atlas/scans?actor=`                              | Scans, newest first.                                                                                                 |
| `GET /atlas/scans/:id`                                 | One scan. Scan ids are the SHA-256 of its `report.json`.                                                             |
| `GET /atlas/scans/:id/findings?url=&viewport=`         | The findings one scan reported, optionally for one page.                                                             |
| `DELETE /atlas/scans/:id` _admin_                      | Removes a scan from Atlas and rebuilds the statuses of its pages. The report file stays.                             |
| `GET /atlas/compare?baseline=&current=&url=&viewport=` | Compares two scans, whole or for one page.                                                                           |
| `GET /atlas/search?q=&kind=findings\|pages\|all`       | Search with tokens such as `tier:violation`, `wcag:1.4.3`, `status:never-scanned` and `scanned:>90d`.                |
| `GET /atlas/search.csv?q=&kind=findings\|pages`        | The same search as CSV (`atlas-findings.csv` or `atlas-pages.csv`). At most 10,000 rows; see below.                  |
| `GET /atlas/saved-searches`                            | Saved searches, built-in ones first.                                                                                 |
| `POST /atlas/saved-searches` _admin_                   | Body `{ "name", "query" }`. `201`, or `200` when it replaces one. At most 500 saved searches.                        |
| `DELETE /atlas/saved-searches/:name` _admin_           | Deletes a saved search. Built-in searches can't be deleted (`400`).                                                  |

Bad input gets `400` with a message, an unknown site, page, scan or saved search gets `404`, and a known path with the wrong method gets `405` with an `Allow` header. Bodies must be `application/json` (`415` otherwise).

The CSV export writes at most 10,000 rows. `X-Atlas-Total` gives the number of matches. When there are more, `X-Atlas-Truncated` says so (`first 10000 of 12345 rows`): narrow the search, or page through `GET /atlas/search`. Cells that a spreadsheet would run as a formula start with `'`.

```sh
curl -H "Authorization: Bearer $CLEAR_A11Y_TOKEN" \
  "http://127.0.0.1:3000/atlas/search?q=tier:violation%20wcag:1.4.3&kind=findings"
```

### Read-only sharing (`ATLAS_OPEN_READ`)

Without a token (loopback only), every route is open to the machine itself. With `CLEAR_A11Y_TOKEN` set, Atlas needs the token like every other route.

`ATLAS_OPEN_READ=true` lets a team share Atlas before sign-in exists: the _read_ routes above answer without the token. Nothing else opens. Atlas _admin_ routes and every other route (`/scans`, `/schedules`, `/runs`, `/mcp`) still need the token.

> **Privacy:** with `ATLAS_OPEN_READ` on, anyone who can reach the server can read every uploaded URL, selector and screenshot, and every finding message. Turn it on only on a network where everyone who can reach the server may see all of that. `GET /atlas/info` reports `openRead: true`, so a UI can show a banner saying so.

### Where Atlas lives

Atlas is one SQLite file, `$DATA_DIR/atlas.db`, migrated forward at start-up. Back it up with the rest of `DATA_DIR`. Deleting it is safe: the server rebuilds it from the newest 1,000 finished scans at the next start-up. With several server processes (BullMQ), they share the file through `DATA_DIR`, which SQLite supports only when they run on the same host.

## Remote MCP endpoint

With `CLEAR_A11Y_MCP=on`, the server also serves Clear A11Y's MCP tools at `POST /mcp` (Streamable HTTP, stateless), so coding agents can scan the sites your team allows without installing anything:

```sh
claude mcp add --transport http clear-a11y-team https://a11y.example.com/mcp \
  --header "Authorization: Bearer $CLEAR_A11Y_TOKEN"
```

- Tools: `scan_url`, `keyboard_walk`, `get_findings` and `get_report`. Never `scan_repo`, `retest`, `--boot` or local paths, and not the knowledge tools (local stdio server only): results show no server paths, `get_report` returns markdown, JSON or SARIF inline, and HTML reports and screenshots are not offered.
- The endpoint always needs the bearer token, so `CLEAR_A11Y_MCP=on` refuses to start without `CLEAR_A11Y_TOKEN`. When `HOST` is not a loopback address it also refuses to start without `ALLOWED_TARGETS`.
- Every URL passes the same SSRF guard as `POST /scans`; crawls are capped by `CLEAR_A11Y_MAX_PAGES`.
- A request with an `Origin` header (a web page) is refused unless that origin is in `CLEAR_A11Y_MCP_ALLOWED_ORIGINS`. Agents and CLIs send none.
- Scans run in the server process with one shared headless browser, `CLEAR_A11Y_MCP_MAX_CONCURRENT` at a time (default 1); more are refused until one finishes. Progress notifications stream back while a scan runs. The 20 most recent scans are kept (in memory, files under `$DATA_DIR/mcp/`); older ones are deleted.
- `GET` and `DELETE /mcp` answer `405`: there are no sessions.

The tools are the same code as the local `@clear-a11y/mcp` server ([`@clear-a11y/mcp-tools`](../../packages/mcp-tools)). Agent setup and the differences from the local server: [MCP guide](../../docs/mcp.md#remote-a-shared-server).

## Environment variables

| Variable                              | Default                   | Meaning                                                                                                                                                                                   |
| ------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HOST`                                | `127.0.0.1`               | Address to bind. Anything but loopback requires `CLEAR_A11Y_TOKEN`.                                                                                                                       |
| `PORT`                                | `3000`                    | Port.                                                                                                                                                                                     |
| `CLEAR_A11Y_TOKEN`                    | (none)                    | Bearer token, at least 16 characters. `CLEAR_A11Y_API_TOKEN` is accepted as an alias.                                                                                                     |
| `DATA_DIR`                            | `./.clear-a11y/server`    | Scan results (`scans/<id>/report.json` plus screenshot crops) and the default SQLite file.                                                                                                |
| `CLEAR_A11Y_DB`                       | `$DATA_DIR/clear-a11y.db` | SQLite queue file.                                                                                                                                                                        |
| `CLEAR_A11Y_ANALYTICS_DB`             | `$DATA_DIR/analytics.db`  | SQLite file for run analytics (`/runs`). Migrated in place on upgrade; back it up first.                                                                                                  |
| `CLEAR_A11Y_ANALYTICS_RETENTION_DAYS` | `0`                       | Delete run analytics older than this many days, at start-up and every 24 hours (0 to 36500). `0` keeps everything.                                                                        |
| `REDIS_URL`                           | (none)                    | `redis://` or `rediss://` URL. When set, the queue is BullMQ on Redis instead of SQLite.                                                                                                  |
| `CLEAR_A11Y_WORKERS`                  | `1`                       | Scans this process runs at once (0 to 16). `0` = API only; run workers elsewhere (BullMQ).                                                                                                |
| `ALLOWED_TARGETS`                     | (none)                    | Comma-separated origins scans may target, e.g. `https://example.com,https://*.example.org,http://localhost:8080`.                                                                         |
| `CLEAR_A11Y_MAX_TARGETS`              | `20`                      | Targets per scan (`targets` plus `config.targets`).                                                                                                                                       |
| `CLEAR_A11Y_MAX_PAGES`                | `50`                      | Upper bound for `config.crawl.maxPages`.                                                                                                                                                  |
| `CLEAR_A11Y_MAX_TIMEOUT_MS`           | `120000`                  | Upper bound for `config.timeoutMs`.                                                                                                                                                       |
| `CLEAR_A11Y_MAX_FLOW_REPLAYS`         | `3`                       | Upper bound for `config.flows.maxReplaysPerScan` (0 to 50): each replay repeats a recorded flow's journey, sign-in included. Requests asking for more get `400`.                          |
| `RATE_LIMIT_PER_MINUTE`               | `30`                      | `POST /scans` per client IP per minute; `0` turns it off.                                                                                                                                 |
| `CLEAR_A11Y_MAX_BODY_BYTES`           | `100000`                  | Largest accepted request body. Run analytics events stay under 95 000 bytes, so keep it at 100000 or more.                                                                                |
| `CLEAR_A11Y_AI_KEY_ENVS`              | (none)                    | Environment variable names a request may reference as `ai.apiKeyEnv` (anthropic, openai). Empty = requests can only use `ai.provider: none` or `mock`.                                    |
| `TRUST_PROXY`                         | `false`                   | Set `true` behind a reverse proxy so rate limits see the client IP.                                                                                                                       |
| `CLEAR_A11Y_SCHEDULER`                | `on`                      | Run due schedules from this process (`on`/`off`). Turn it off on all but one container if they don't share the SQLite file.                                                               |
| `CLEAR_A11Y_MAX_SCHEDULES`            | `50`                      | Most schedules this server keeps.                                                                                                                                                         |
| `CLEAR_A11Y_MIN_SCHEDULE_MINUTES`     | `15`                      | Shortest allowed gap between two runs of a schedule.                                                                                                                                      |
| `ALLOWED_WEBHOOKS`                    | (none)                    | Comma-separated origins webhooks may call. Without it, any host that resolves only to public addresses.                                                                                   |
| `CLEAR_A11Y_WEBHOOK_SECRET`           | (none)                    | At least 16 characters. Signs webhook bodies (`X-Clear-A11y-Signature`).                                                                                                                  |
| `CLEAR_A11Y_MCP`                      | `off`                     | `on` serves the MCP tools at `/mcp`. Needs `CLEAR_A11Y_TOKEN`, and `ALLOWED_TARGETS` when `HOST` is not loopback.                                                                         |
| `CLEAR_A11Y_MCP_ALLOWED_ORIGINS`      | (none)                    | Comma-separated browser origins allowed to call `/mcp`. Requests with any other `Origin` header get `403`.                                                                                |
| `CLEAR_A11Y_MCP_MAX_CONCURRENT`       | `1`                       | Scans and keyboard walks `/mcp` runs at once (1 to 16).                                                                                                                                   |
| `CLEAR_A11Y_ALLOW_APP_SCANS`          | `off`                     | `on` (also `true` or `1`) accepts native app scans (`kind: "app"`). See [Native app scans](#native-app-scans).                                                                            |
| `CLEAR_A11Y_APPIUM_URL`               | `http://127.0.0.1:4723`   | The Appium server app scans drive (an `http://` or `https://` URL). Requests cannot change it.                                                                                            |
| `ATLAS_OPEN_READ_PER_MINUTE`          | `120`                     | Atlas reads without the token, per client IP per minute, while `ATLAS_OPEN_READ` is on; `0` turns it off. Requests with the token are never limited.                                      |
| `ATLAS_OPEN_READ`                     | `off`                     | `on` (also `true` or `1`) lets Atlas read routes answer without the token. Admin routes and every other route still need it. See [Read-only sharing](#read-only-sharing-atlas_open_read). |

## Security model

- **Local by default.** The server binds to `127.0.0.1`. Exposing it (`HOST=0.0.0.0`) refuses to start without a token. The token is compared in constant time and never logged or echoed.
- **SSRF guard.** Targets must be `http:` or `https:` URLs without credentials. With `ALLOWED_TARGETS` set, only those origins are accepted (private addresses included, because you listed them). Without it, a target's host must resolve only to public addresses: loopback, private (10/8, 172.16/12, 192.168/16), link-local (including cloud metadata at 169.254.169.254), CGNAT, multicast, IPv6 ULA/link-local and IPv4-mapped forms are refused. The check runs on resolved IPs, at submission and again just before the scan starts. Same-origin crawling only.
- **Egress guard during scans.** The scan browser sends every request through a local proxy that applies the same rules: each redirect hop, image, frame, script, fetch and WebSocket must go to an origin in `ALLOWED_TARGETS` or to a public address, and the connection goes to the address that was checked (no DNS rebinding). A page that ends, after redirects, outside the allowed targets is reported as a page error and not scanned. This covers API scans, scheduled scans and `/mcp` ([ADR 0012](../../docs/adr/0012-browser-egress-guard.md)). Running the container on a network with no route to internal services is still good defence in depth.
- **No secrets in requests.** AI settings may name an environment variable from `CLEAR_A11Y_AI_KEY_ENVS`, never contain a key; `ai.baseUrl` and file paths are refused so a request can't send your keys or files elsewhere.
- **Webhooks.** A webhook is an outbound request the server makes, so it gets the same SSRF guard as targets (with `ALLOWED_WEBHOOKS`), is re-checked right before each call, connects only to the address it checked, and never follows redirects. The URL is stored but never echoed by the API. Bodies carry finding summaries (rule, selector, URL, message), not screenshots.
- **Limits.** Body size, targets, pages, timeout and a per-IP rate limit on scan creation (also applied to creating, changing and manually running schedules). At most `CLEAR_A11Y_MAX_SCHEDULES` schedules, each at most once every `CLEAR_A11Y_MIN_SCHEDULE_MINUTES`. HTTP request timeout is 30 s; scans run in the worker, so `POST /scans` returns at once.
- **Run analytics.** `POST /runs` accepts only the strict run-event schema: counts, a repo name, a commit hash, and finding ids with rule id and tier. There is no field for URLs, selectors, page text or user names. `POST /scans` refuses `analytics.endpoint`, so a request can't make the server post anywhere.
- **Native app scans.** Off unless `CLEAR_A11Y_ALLOW_APP_SCANS` is on, because they drive a device on the server's machine. Requests choose the app id, platform and deep links, never the Appium server, a build file or a source folder.
- **Atlas.** Reads and writes need the token like every other route. `ATLAS_OPEN_READ` opens only the Atlas read routes, never a write, a scan or an existing route; with it on, anyone who can reach the server can read every stored URL, selector and finding. Query strings and bodies are checked before they reach the store, and every list is paged or capped.
- **Reports.** HTML reports are self-contained and served with `Content-Security-Policy: default-src 'none'; img-src data:; ...; frame-ancestors 'none'`, plus `X-Content-Type-Options: nosniff`.

- **Remote MCP.** `/mcp` is off by default. When on, it always needs the token, checks the `Origin` header against `CLEAR_A11Y_MCP_ALLOWED_ORIGINS` (DNS rebinding), and offers only tools that take URLs: nothing that reads the server's files or runs code. Off the loopback, `ALLOWED_TARGETS` is mandatory, so a leaked token can only scan the sites you listed.

Not in scope: user accounts, multiple tenants, a web UI. Put a reverse proxy with TLS in front when you expose it.

## Containers (Docker or Podman)

```sh
docker build -f apps/server/Dockerfile -t clear-a11y/server .      # or: pnpm nx run server:docker-build
# or
podman build --format docker --ignorefile apps/server/Dockerfile.dockerignore \
  -f apps/server/Dockerfile -t clear-a11y/server .                 # or: pnpm nx run server:podman-build

docker run --rm -p 3000:3000 \
  -e CLEAR_A11Y_TOKEN="$(openssl rand -hex 24)" \
  -e ALLOWED_TARGETS=https://staging.example.com \
  -v clear-a11y-data:/data \
  clear-a11y/server
```

For Podman, run the same command with `podman`. The image is based on `mcr.microsoft.com/playwright:v1.61.1-noble` (the same Playwright version as the workspace, so the browsers match), installs only production dependencies with `pnpm deploy`, runs as the non-root `pwuser`, keeps data in the `/data` volume, and has a `HEALTHCHECK` on `/health` (Podman keeps it only with `--format docker`). The image sets `HOST=0.0.0.0`, so `CLEAR_A11Y_TOKEN` is required.

With Redis and more workers, put both containers on one network (`--link` is legacy in Docker and missing in Podman):

```sh
docker network create clear-a11y
docker run -d --name redis --network clear-a11y docker.io/library/redis:7
docker run -d --network clear-a11y -e REDIS_URL=redis://redis:6379 -e CLEAR_A11Y_TOKEN=... \
  -e CLEAR_A11Y_WORKERS=2 -v clear-a11y-data:/data -p 3000:3000 clear-a11y/server
```

Every server sharing a Redis queue must share `DATA_DIR` (one volume), because results are files. Health checks and every difference between Docker and Podman: [Running in a container](../../docs/containers.md).

More: [docs/self-hosting.md](../../docs/self-hosting.md).

## Develop

```sh
pnpm nx test server               # unit and API tests (fake scan, no browser)
pnpm nx test-integration server   # real scans of local sites through the API, including a schedule end to end
```
