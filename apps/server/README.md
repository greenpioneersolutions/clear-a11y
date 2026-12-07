# Clear A11Y server

A self-hosted HTTP API for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y): submit a scan, poll its status, then fetch the findings and the JSON, HTML or SARIF report. It runs on a laptop with no extra services (SQLite queue) and in a container for a team (optionally with Redis and several workers).

The server is a thin NestJS app: it validates requests, puts jobs on the queue from [`@clear-a11y/queue`](../../packages/queue), and its worker calls `scan` (or `scanApp` for [native app scans](#native-app-scans)) from `@clear-a11y/runner` and the reporters from `@clear-a11y/reporter`. It has no detection logic of its own.

## Run it

```sh
pnpm install
pnpm nx run server:serve            # builds, then listens on http://127.0.0.1:3000
```

Or with Docker (see [Docker](#docker)).

## API

All responses are JSON unless noted. When `CLEAR_A11Y_TOKEN` is set, every endpoint except `/health` needs `Authorization: Bearer <token>`. Errors look like `{ "statusCode": 400, "error": "Bad Request", "message": "...", "issues": [{ "path": "targets.0", "message": "..." }] }`; issues never repeat the values you sent.

| Method and path                                  | Does                                                                 |
| ------------------------------------------------ | -------------------------------------------------------------------- |
| `POST /scans`                                    | Queue a scan. `202` with the scan and a `Location` header.           |
| `GET /scans?status=&limit=`                      | List scans, newest first (`limit` 1 to 200, default 50).             |
| `GET /scans/:id`                                 | Status, progress, timestamps, error, summary when finished.          |
| `DELETE /scans/:id`                              | Cancel a queued or running scan.                                     |
| `GET /scans/:id/results`                         | The canonical JSON report (`ScanResult`). `409` until it succeeded.  |
| `GET /scans/:id/findings?tier=&wcag=`            | Findings only, optionally filtered by tier and success criterion.    |
| `GET /scans/:id/report?format=html\|sarif\|json` | A report file. HTML is served with a strict Content-Security-Policy. |
| `POST /schedules`                                | Create a recurring scan (cron, UTC). `201` with a `Location` header. |
| `GET /schedules`                                 | List schedules, newest first.                                        |
| `GET /schedules/:id`                             | One schedule, with its next run time.                                |
| `PATCH /schedules/:id`                           | Change fields; `null` removes `name`, `config` or `webhookUrl`.      |
| `DELETE /schedules/:id`                          | Delete the schedule and its run history (`204`). Scans stay.         |
| `GET /schedules/:id/runs?limit=`                 | Run history, newest first, each with its diff summary.               |
| `POST /schedules/:id/runs`                       | Run it now, outside the cron schedule. `202`.                        |
| `GET /schedules/:id/latest-diff`                 | The newest run compared with the run before it.                      |
| `POST /runs`                                     | Store a run analytics event sent by the CLI. `201` (`200` if known). |
| `GET /runs/summary`                              | Runs per repo, top 10 recurring rules, findings by tier.             |
| `POST /mcp`                                      | Remote MCP endpoint (Streamable HTTP), when `CLEAR_A11Y_MCP=on`.     |
| `GET /health`                                    | `{ "status": "ok", "version", "queue" }`. No token needed.           |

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

The body is `{ targets: string[], config?: object, label?: string }`. `config` is the same shape as `clear-a11y.config.json` (see the CLI docs) and is validated by core's `ConfigSchema`; unknown keys are refused. The server also refuses settings that would make it touch things beyond the target: `auth.storageState` (a server file), `output.dir`, `crawl.sameOrigin: false`, `ai.baseUrl`, `ai.recordingsDir`, and limits the number of targets, `crawl.maxPages`, `timeoutMs` and viewports. App scans use a different body: see [Native app scans](#native-app-scans).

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

The server can also scan an Android or iOS app through an Appium server on its own machine ([Native apps](../../docs/native.md), ADR 0026). This is **off by default**, because an app scan drives a real emulator, simulator or device. To turn it on:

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

On top of the refusals for every scan request (`auth.storageState`, `output.dir`, `analytics.endpoint`, AI keys and URLs), an app scan request refuses:

| Field                                                                    | Why                                                                        |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `app`, `config.native.app`                                               | They name a build file on the server. Install the app on the device first. |
| `config.native.sourceRoot`                                               | It names a folder on the server.                                           |
| `config.native.appiumUrl`                                                | The Appium server is the operator's choice (`CLEAR_A11Y_APPIUM_URL`).      |
| `config.native.appId`, `config.native.platform`, `config.native.screens` | They go at the top level of the request (`appId`, `platform`, `screens`).  |
| `config.targets`                                                         | App scans have no web targets.                                             |

It also caps `config.native.timeoutMs` at `CLEAR_A11Y_MAX_TIMEOUT_MS` and `config.native.explore.maxScreens` at `CLEAR_A11Y_MAX_PAGES`. With app scans off, an app request gets `403`, and the worker also fails app jobs that were queued before the setting was turned off.

Things to know:

- The worker changes the text size with `adb` (Android) or `xcrun simctl` (iOS simulators), so those tools must be on the `PATH` of the machine that runs the worker, not only Appium's. The Docker image has neither: in a container, either run the worker on the device's host instead, or send `"config": { "native": { "fontScales": [] } }` to skip the larger text check.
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

Opt-in and off by default (ADR 0004). When a team sets `analytics.endpoint` in its Clear A11Y config to this server's `/runs`, `clear-a11y scan` posts one small event after each run. The server stores events in SQLite (`CLEAR_A11Y_ANALYTICS_DB`, default `$DATA_DIR/analytics.db`) and summarizes them. Nothing else ever posts here.

### `POST /runs`

The body is a run event, validated against core's strict `RunEventSchema`. Unknown fields are refused with `400`, so the server never stores more than the counts and ids below. The response is `201 { "runId", "stored": true }` for a new run, or `200 { "runId", "stored": false }` when that `runId` was already stored (for example, a retried send).

```json
{
  "schemaVersion": 1,
  "runId": "57c0c433-896f-4d7e-8fcc-d18af97e0f11",
  "timestamp": "2026-12-05T02:51:06.308Z",
  "tool": { "name": "clear-a11y", "version": "0.1.0" },
  "repo": { "name": "acme/checkout-web", "commit": "7ff46ad8c12201e2777c6aafb7602f9928163b2d" },
  "target": { "type": "url", "pages": 2 },
  "counts": {
    "total": 1,
    "byTier": { "violation": 1, "likely": 0, "needs-review": 0 },
    "bySc": { "1.1.1": 1 }
  },
  "findings": [{ "id": "0fa0aff03cecd7", "ruleId": "static/image-alt", "tier": "violation" }]
}
```

`repo` is optional. `findings` holds at most 1000 entries; when a run has more, `truncated` is `true` and `counts` stay exact.

### `GET /runs/summary`

```sh
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3000/runs/summary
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
  "findingsByTier": { "violation": 6, "likely": 9, "needs-review": 1, "total": 16 }
}
```

- `runsByRepo`: most runs first. Runs that reported no repo name are grouped under `"repo": null`.
- `topRecurringRules`: the 10 rule ids found in the most runs, then by finding count. `repos` counts the distinct repos the rule appeared in.
- `findingsByTier`: sums the exact counts of every run.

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

| Variable                          | Default                   | Meaning                                                                                                                                                |
| --------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `HOST`                            | `127.0.0.1`               | Address to bind. Anything but loopback requires `CLEAR_A11Y_TOKEN`.                                                                                    |
| `PORT`                            | `3000`                    | Port.                                                                                                                                                  |
| `CLEAR_A11Y_TOKEN`                | (none)                    | Bearer token, at least 16 characters. `CLEAR_A11Y_API_TOKEN` is accepted as an alias.                                                                  |
| `DATA_DIR`                        | `./.clear-a11y/server`    | Scan results (`scans/<id>/report.json` plus screenshot crops) and the default SQLite file.                                                             |
| `CLEAR_A11Y_DB`                   | `$DATA_DIR/clear-a11y.db` | SQLite queue file.                                                                                                                                     |
| `CLEAR_A11Y_ANALYTICS_DB`         | `$DATA_DIR/analytics.db`  | SQLite file for run analytics (`POST /runs`).                                                                                                          |
| `REDIS_URL`                       | (none)                    | `redis://` or `rediss://` URL. When set, the queue is BullMQ on Redis instead of SQLite.                                                               |
| `CLEAR_A11Y_WORKERS`              | `1`                       | Scans this process runs at once (0 to 16). `0` = API only; run workers elsewhere (BullMQ).                                                             |
| `ALLOWED_TARGETS`                 | (none)                    | Comma-separated origins scans may target, e.g. `https://example.com,https://*.example.org,http://localhost:8080`.                                      |
| `CLEAR_A11Y_MAX_TARGETS`          | `20`                      | Targets per scan (`targets` plus `config.targets`).                                                                                                    |
| `CLEAR_A11Y_MAX_PAGES`            | `50`                      | Upper bound for `config.crawl.maxPages`.                                                                                                               |
| `CLEAR_A11Y_MAX_TIMEOUT_MS`       | `120000`                  | Upper bound for `config.timeoutMs`.                                                                                                                    |
| `RATE_LIMIT_PER_MINUTE`           | `30`                      | `POST /scans` per client IP per minute; `0` turns it off.                                                                                              |
| `CLEAR_A11Y_MAX_BODY_BYTES`       | `100000`                  | Largest accepted request body.                                                                                                                         |
| `CLEAR_A11Y_AI_KEY_ENVS`          | (none)                    | Environment variable names a request may reference as `ai.apiKeyEnv` (anthropic, openai). Empty = requests can only use `ai.provider: none` or `mock`. |
| `TRUST_PROXY`                     | `false`                   | Set `true` behind a reverse proxy so rate limits see the client IP.                                                                                    |
| `CLEAR_A11Y_SCHEDULER`            | `on`                      | Run due schedules from this process (`on`/`off`). Turn it off on all but one container if they don't share the SQLite file.                            |
| `CLEAR_A11Y_MAX_SCHEDULES`        | `50`                      | Most schedules this server keeps.                                                                                                                      |
| `CLEAR_A11Y_MIN_SCHEDULE_MINUTES` | `15`                      | Shortest allowed gap between two runs of a schedule.                                                                                                   |
| `ALLOWED_WEBHOOKS`                | (none)                    | Comma-separated origins webhooks may call. Without it, any host that resolves only to public addresses.                                                |
| `CLEAR_A11Y_WEBHOOK_SECRET`       | (none)                    | At least 16 characters. Signs webhook bodies (`X-Clear-A11y-Signature`).                                                                               |
| `CLEAR_A11Y_MCP`                  | `off`                     | `on` serves the MCP tools at `/mcp`. Needs `CLEAR_A11Y_TOKEN`, and `ALLOWED_TARGETS` when `HOST` is not loopback.                                      |
| `CLEAR_A11Y_MCP_ALLOWED_ORIGINS`  | (none)                    | Comma-separated browser origins allowed to call `/mcp`. Requests with any other `Origin` header get `403`.                                             |
| `CLEAR_A11Y_MCP_MAX_CONCURRENT`   | `1`                       | Scans and keyboard walks `/mcp` runs at once (1 to 16).                                                                                                |
| `CLEAR_A11Y_ALLOW_APP_SCANS`      | `off`                     | `on` (also `true` or `1`) accepts native app scans (`kind: "app"`). See [Native app scans](#native-app-scans).                                         |
| `CLEAR_A11Y_APPIUM_URL`           | `http://127.0.0.1:4723`   | The Appium server app scans drive (an `http://` or `https://` URL). Requests cannot change it.                                                         |

## Security model

- **Local by default.** The server binds to `127.0.0.1`. Exposing it (`HOST=0.0.0.0`) refuses to start without a token. The token is compared in constant time and never logged or echoed.
- **SSRF guard.** Targets must be `http:` or `https:` URLs without credentials. With `ALLOWED_TARGETS` set, only those origins are accepted (private addresses included, because you listed them). Without it, a target's host must resolve only to public addresses: loopback, private (10/8, 172.16/12, 192.168/16), link-local (including cloud metadata at 169.254.169.254), CGNAT, multicast, IPv6 ULA/link-local and IPv4-mapped forms are refused. The check runs on resolved IPs, at submission and again just before the scan starts. Same-origin crawling only.
- **Egress guard during scans.** The scan browser sends every request through a local proxy that applies the same rules: each redirect hop, image, frame, script, fetch and WebSocket must go to an origin in `ALLOWED_TARGETS` or to a public address, and the connection goes to the address that was checked (no DNS rebinding). A page that ends, after redirects, outside the allowed targets is reported as a page error and not scanned. This covers API scans, scheduled scans and `/mcp` ([ADR 0012](../../docs/adr/0012-browser-egress-guard.md)). Running the container on a network with no route to internal services is still good defence in depth.
- **No secrets in requests.** AI settings may name an environment variable from `CLEAR_A11Y_AI_KEY_ENVS`, never contain a key; `ai.baseUrl` and file paths are refused so a request can't send your keys or files elsewhere.
- **Webhooks.** A webhook is an outbound request the server makes, so it gets the same SSRF guard as targets (with `ALLOWED_WEBHOOKS`), is re-checked right before each call, connects only to the address it checked, and never follows redirects. The URL is stored but never echoed by the API. Bodies carry finding summaries (rule, selector, URL, message), not screenshots.
- **Limits.** Body size, targets, pages, timeout and a per-IP rate limit on scan creation (also applied to creating, changing and manually running schedules). At most `CLEAR_A11Y_MAX_SCHEDULES` schedules, each at most once every `CLEAR_A11Y_MIN_SCHEDULE_MINUTES`. HTTP request timeout is 30 s; scans run in the worker, so `POST /scans` returns at once.
- **Run analytics.** `POST /runs` accepts only the strict run-event schema: counts, a repo name, a commit hash, and finding ids with rule id and tier. There is no field for URLs, selectors, page text or user names. `POST /scans` refuses `analytics.endpoint`, so a request can't make the server post anywhere.
- **Native app scans.** Off unless `CLEAR_A11Y_ALLOW_APP_SCANS` is on, because they drive a device on the server's machine. Requests choose the app id, platform and deep links, never the Appium server, a build file or a source folder.
- **Reports.** HTML reports are self-contained and served with `Content-Security-Policy: default-src 'none'; img-src data:; ...; frame-ancestors 'none'`, plus `X-Content-Type-Options: nosniff`.

- **Remote MCP.** `/mcp` is off by default. When on, it always needs the token, checks the `Origin` header against `CLEAR_A11Y_MCP_ALLOWED_ORIGINS` (DNS rebinding), and offers only tools that take URLs: nothing that reads the server's files or runs code. Off the loopback, `ALLOWED_TARGETS` is mandatory, so a leaked token can only scan the sites you listed.

Not in scope: user accounts, multiple tenants, a web UI. Put a reverse proxy with TLS in front when you expose it.

## Docker

```sh
docker build -f apps/server/Dockerfile -t clear-a11y/server .      # or: pnpm nx run server:docker-build
docker run --rm -p 3000:3000 \
  -e CLEAR_A11Y_TOKEN="$(openssl rand -hex 24)" \
  -e ALLOWED_TARGETS=https://staging.example.com \
  -v clear-a11y-data:/data \
  clear-a11y/server
```

The image is based on `mcr.microsoft.com/playwright:v1.61.1-noble` (the same Playwright version as the workspace, so the browsers match), installs only production dependencies with `pnpm deploy`, runs as the non-root `pwuser`, keeps data in the `/data` volume, and has a `HEALTHCHECK` on `/health`. The image sets `HOST=0.0.0.0`, so `CLEAR_A11Y_TOKEN` is required.

With Redis and more workers:

```sh
docker run -d --name redis redis:7
docker run -d --link redis -e REDIS_URL=redis://redis:6379 -e CLEAR_A11Y_TOKEN=... \
  -e CLEAR_A11Y_WORKERS=2 -v clear-a11y-data:/data -p 3000:3000 clear-a11y/server
```

Every server sharing a Redis queue must share `DATA_DIR` (one volume), because results are files.

More: [docs/self-hosting.md](../../docs/self-hosting.md).

## Develop

```sh
pnpm nx test server               # unit and API tests (fake scan, no browser)
pnpm nx test-integration server   # real scans of local sites through the API, including a schedule end to end
```
