# Self-hosting Clear A11Y

Clear A11Y runs entirely on your own machines. There are three ways to run scans, from simplest to most shared:

1. **CLI** (`clear-a11y scan <url>`): one scan, results in a folder. No server.
2. **API server on one machine** (`apps/server`, SQLite queue): submit scans over HTTP, poll, fetch reports. No Redis, no database server.
3. **API server for a team** (a Docker or Podman container, optionally Redis): several workers, one shared queue.

Nothing here needs a SaaS account, Nx Cloud, or an AI key. AI providers are opt-in and bring-your-own (see [providers.md](providers.md)).

## 1. One machine, no extra services

```sh
pnpm install
pnpm nx run server:serve
```

The server listens on `http://127.0.0.1:3000`, keeps its queue in `./.clear-a11y/server/clear-a11y.db` (SQLite, through Node's built-in `node:sqlite`; Node 22.13 or newer) and writes each scan's results to `./.clear-a11y/server/scans/<id>/`. Jobs survive a restart: a scan that was running when the process stopped is picked up again (up to 3 attempts).

```sh
curl -s -X POST http://127.0.0.1:3000/scans -H 'Content-Type: application/json' \
  -d '{"targets":["https://example.com/"]}'
curl -s http://127.0.0.1:3000/scans/<id>
curl -s -o report.html "http://127.0.0.1:3000/scans/<id>/report?format=html"
```

Because it only listens on loopback, no token is needed. Scanning a site on your own machine (for example `http://localhost:8080`) is refused by the SSRF guard unless you allow it: `ALLOWED_TARGETS=http://localhost:8080`.

## 2. A container for a team

The server image works with Docker and with Podman. Build it from the repository root:

```sh
docker build -f apps/server/Dockerfile -t clear-a11y/server .
# or
podman build --format docker --ignorefile apps/server/Dockerfile.dockerignore -f apps/server/Dockerfile -t clear-a11y/server .
```

Podman needs `--format docker` to keep the image's health check. Then run it (for Podman, replace `docker` with `podman`):

```sh
docker run -d --name clear-a11y -p 3000:3000 \
  -e CLEAR_A11Y_TOKEN="$(openssl rand -hex 24)" \
  -e ALLOWED_TARGETS=https://staging.example.com,https://*.preview.example.com \
  -v clear-a11y-data:/data \
  clear-a11y/server
```

- The image is the Playwright image matching the workspace's Playwright version, so browsers are already inside; it runs as a non-root user and has a health check on `/health`.
- In the container the server binds `0.0.0.0`, so a token is required. Clients send `Authorization: Bearer <token>`.
- Put a reverse proxy with TLS in front of it and set `TRUST_PROXY=true` so the rate limit sees real client IPs.
- Set `ALLOWED_TARGETS` to the origins your team scans. Without it, any public address is allowed and private addresses are refused.
- Health checks, Redis on a shared network, and every place Docker and Podman differ are in [Running in a container](containers.md).

## 3. More workers with Redis

Set `REDIS_URL` and the queue becomes BullMQ on Redis. Run as many server containers as you like; each runs `CLEAR_A11Y_WORKERS` scans at once (default 1; each scan uses its own headless browser, so budget about 1 CPU and 1 GB of memory per worker). Containers with `CLEAR_A11Y_WORKERS=0` only serve the API.

All containers must mount the same `DATA_DIR` volume: results and screenshots are files, and any container may be asked for any scan's report.

```yaml
# compose.yaml (sketch): docker compose up -d, or podman compose up -d
services:
  redis:
    image: docker.io/library/redis:7
  api:
    image: clear-a11y/server
    environment:
      REDIS_URL: redis://redis:6379
      CLEAR_A11Y_TOKEN: ${CLEAR_A11Y_TOKEN}
      CLEAR_A11Y_WORKERS: '0'
      ALLOWED_TARGETS: https://staging.example.com
    volumes: [data:/data]
    ports: ['3000:3000']
  worker:
    image: clear-a11y/server
    deploy: { replicas: 2 }
    environment:
      REDIS_URL: redis://redis:6379
      CLEAR_A11Y_TOKEN: ${CLEAR_A11Y_TOKEN}
      CLEAR_A11Y_WORKERS: '2'
      ALLOWED_TARGETS: https://staging.example.com
    volumes: [data:/data]
volumes:
  data: {}
```

## Scheduled scans

The server can scan a site on a schedule and tell you when it gets worse. Create a schedule with `POST /schedules`:

```sh
curl -s -X POST http://127.0.0.1:3000/schedules -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
        "name": "staging nightly",
        "targets": ["https://staging.example.com/"],
        "cron": "0 2 * * *",
        "config": { "crawl": { "enabled": true, "sitemap": true, "robots": true, "maxPages": 50 } },
        "webhookUrl": "https://hooks.example.com/a11y"
      }'
```

- **When.** `cron` is five fields or a macro like `@daily`, in **UTC**. The server refuses schedules that run more often than every 15 minutes (`CLEAR_A11Y_MIN_SCHEDULE_MINUTES`) and keeps at most 50 (`CLEAR_A11Y_MAX_SCHEDULES`). `POST /schedules/:id/runs` runs one now.
- **What.** The targets, plus with `crawl.enabled` the pages linked from them. `crawl.sitemap` also starts from the site's sitemap, and `crawl.robots` skips pages robots.txt disallows for the `clear-a11y` agent. Both are off by default. `crawl.include`, `crawl.exclude` and `crawl.maxPages` limit what is found.
- **History.** Every run is a normal scan. `GET /schedules/:id/runs` lists them with new, fixed and recurring counts compared with the previous successful run; `GET /schedules/:id/latest-diff` returns the full comparison.
- **Webhook.** When a run finds new violations, the server POSTs a short summary to `webhookUrl`, signed with `CLEAR_A11Y_WEBHOOK_SECRET` when set. Webhook hosts pass the same SSRF guard as targets; to call one on a private network (a chat bridge inside your network, for example) list its origin in `ALLOWED_WEBHOOKS`.
- **Several containers.** Schedules are kept in the SQLite file (`CLEAR_A11Y_DB`), also with Redis. Run the scheduler in one container (`CLEAR_A11Y_SCHEDULER=off` on the others), or put the SQLite file on the shared volume.

The request and response formats, the webhook body and how to check its signature are in the [server README](../apps/server/README.md#scheduled-scans).

## Run analytics

Your accessibility team can use this server to see that developers ran Clear A11Y before handing work over, which problems recur, and which findings get fixed. Analytics are **off by default**, and events only ever go to a server you run. What each source sends, when a finding counts as fixed, and the page hash trade-off are explained in [ENTERPRISE.md](../ENTERPRISE.md#analytics-proving-scans-ran-before-handoff). The design is in [ADR 0004](adr/0004-run-analytics.md) and [ADR 0026](adr/0026-run-analytics-v2.md).

1. **Run the server** as in sections 1 to 3 above. It always serves the `/runs` endpoints below behind the same bearer token. Events are stored in `$DATA_DIR/analytics.db` (SQLite), or in the file named by `CLEAR_A11Y_ANALYTICS_DB`.
2. **Point the clients at it** in your shared config:

   ```json
   {
     "analytics": {
       "endpoint": "https://a11y.internal.example.com/runs",
       "tokenEnv": "CLEAR_A11Y_ANALYTICS_TOKEN"
     }
   }
   ```

   Set `CLEAR_A11Y_ANALYTICS_TOKEN` to the server's `CLEAR_A11Y_TOKEN` on developer machines and in CI. The CLI (`scan`, `retest`, `watch`, `fix`) and the GitHub Action read this config; the Playwright reporter takes the same settings as its `analytics` option, and the desktop app has them in **Settings → Run analytics**. Each run posts one event (a GitHub Action run that scanned both pages and repo sources posts one for each) with counts by tier and SC and each finding's id, rule id and tier. It never sends page text, DOM, selectors, screenshots, URLs or user names. A failed send prints one line and never fails the run. `DO_NOT_TRACK=1` turns sending off.

3. **Scheduled scans on this server are recorded too.** After each successful scheduled run, the server stores an event in its own database, under the repo name `schedules/<schedule id>`, with source `schedule`. Nothing goes over the network for this, and no client config is needed.

4. **Build the dashboard** with `clear-a11y analytics --server https://a11y.internal.example.com`. It writes `analytics.html` and `analytics.json` to `.clear-a11y/analytics`. See the [CLI guide](../apps/docs/content/guides/cli.md#analytics-dashboard).

### Endpoints

Request and response examples are in the [server README](../apps/server/README.md#run-analytics).

| Method and path       | Does                                                                                                                                                                                                                                                  |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /runs`          | Stores one event. Version 1 events from older clients are still accepted.                                                                                                                                                                             |
| `GET /runs/summary`   | Runs per repo and per source, the 10 rules found in the most runs, findings by tier, and summed retest, review and fix outcomes. Filters: `repo`, `since`, `until`, `source`.                                                                         |
| `GET /runs/lifecycle` | Open findings by tier, findings new, fixed and reopened in the window, the median time to fix (overall and by tier), and a weekly trend. Filters: `repo`, `since`, `until`. `findings=open`, `fixed` or `all` also lists the findings (at most 5000). |
| `GET /runs/export`    | `kind=runs` (one row per run, filtered like the summary) or `kind=findings` (each finding's history, filtered like the lifecycle), as `format=json` (default) or `csv`.                                                                               |
| `DELETE /runs/:runId` | Deletes one run and its findings. `404` if there is no such run.                                                                                                                                                                                      |
| `DELETE /runs`        | Deletes runs by `repo`, `before` or both (at least one is required). Returns `{ "deleted": <count> }`.                                                                                                                                                |

```sh
curl -s -H "Authorization: Bearer $CLEAR_A11Y_TOKEN" \
  "https://a11y.internal.example.com/runs/summary?repo=acme/checkout-web&source=action&since=2026-11-01"
curl -s -H "Authorization: Bearer $CLEAR_A11Y_TOKEN" -o findings.csv \
  "https://a11y.internal.example.com/runs/export?kind=findings&format=csv"
```

Dates:

- `since`, `until` and `before` take a date (`2026-11-01`) or an ISO date-time. A date alone means the start of that day (UTC) for `since` and `before`, and the end of that day for `until`.
- In a query string, write the `+` of a time zone offset as `%2B` (`2026-11-01T09:00:00%2B02:00`). A bare `+` reads as a space and the request is refused. `clear-a11y analytics` encodes it for you.
- `source` does not apply to `/runs/lifecycle` or to `kind=findings` exports: a finding's history is worked out across every source. It is worked out per repo and target type, so `kind=findings` rows have a `target` column (`url` or `repo`).

The export is not capped; its size is bounded by your retention setting. In CSV, a cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'`, so spreadsheets don't run it as a formula.

### Retention and deletion

Runs are kept forever unless you set `CLEAR_A11Y_ANALYTICS_RETENTION_DAYS`. With a value above 0, the server deletes runs older than that many days when it starts and then every 24 hours. Age is measured from the time in the event (when the scan finished), not when the server received it, so if you load older runs into the server, those already past the limit are deleted at the next start-up or daily check.

Finding histories are worked out from the stored runs whenever you ask for them, so deleting a run also removes it from every finding's history. Keep runs for longer than the period you report on.

### Upgrading

- **Upgrade the server before the clients.** Current clients send version 2 events, which older servers refuse. Servers from before `coverage.unchecked` ([ADR 0026](adr/0026-run-analytics-v2.md), Amendment 2) also refuse the events that carry it (runs where a rule had too little text to judge a page). The first start of a newer server adds an `unchecked` column to the analytics database; runs stored before it keep working.
- **The database migrates itself.** The first start of a new server adds the new columns to an existing `analytics.db` and rewrites stored timestamps to UTC. Back up `analytics.db` before you upgrade. Runs stored before the upgrade count as `partial` CLI runs, so they never mark a finding fixed on their own.
- **Body size.** Clients keep each event under 95 000 bytes, below the default `CLEAR_A11Y_MAX_BODY_BYTES` of 100 000. If you lower that limit, large events are refused.

Things to plan for:

- **One token.** The server has a single token. Anyone who can post runs can also submit scans, read reports, and read, export or delete analytics. To give developers a token that only feeds analytics, run a separate instance just for analytics, with its own token and `CLEAR_A11Y_WORKERS=0` so it never runs scans. Scheduled scans are then recorded on the instance that runs them, not on the analytics instance.
- **Several API containers.** Each container writes its own `analytics.db` unless the containers share `DATA_DIR`. SQLite on a network file system isn't recommended, so point `analytics.endpoint` at a single instance.
- **Backups.** The data is one SQLite file (tables `runs` and `run_findings`); back it up and query it as your policy requires.

## Remote MCP for your team's agents

Turn on `CLEAR_A11Y_MCP=on` and the server also serves Clear A11Y's MCP tools at `/mcp`. Agents connect over HTTPS with the team token and scan the sites in `ALLOWED_TARGETS` from the server's browser; nothing to install on laptops.

```sh
docker run --rm -p 3000:3000 \
  -e CLEAR_A11Y_TOKEN="$(openssl rand -hex 24)" \
  -e ALLOWED_TARGETS=https://staging.example.com \
  -e CLEAR_A11Y_MCP=on \
  -v clear-a11y-data:/data \
  clear-a11y/server

claude mcp add --transport http clear-a11y-team https://a11y.example.com/mcp \
  --header "Authorization: Bearer <token>"
```

- Off the loopback the server refuses to start with `/mcp` on unless `ALLOWED_TARGETS` is set, so the token can only ever scan your sites.
- Remote agents get `scan_url`, `keyboard_walk`, `get_findings` and `get_report`, never repo scans or server paths. See the [MCP guide](mcp.md#remote-a-shared-server) for what differs from the local server.
- Scans run in the API process. Budget a browser's worth of CPU and memory per `CLEAR_A11Y_MCP_MAX_CONCURRENT` (default 1).

## Atlas: every scan in one place

The server keeps every scan it runs in Atlas ([RFC 0003](rfcs/0003-atlas.md)), at `$DATA_DIR/atlas.db`: each page's history, which findings are open, fixed or not re-checked, a site map and search, under `/atlas`. On the first start it adds the newest 1,000 scans already in `DATA_DIR`. Scheduled scans can mark findings fixed; scans started with `POST /scans` open and reopen findings but never mark one fixed. Routes and details: [server README](../apps/server/README.md#atlas).

To share Atlas read-only with your team before sign-in exists, set `ATLAS_OPEN_READ=true`. The Atlas read routes then answer without the token; Atlas changes and every other route (scans, schedules, runs, `/mcp`) still need it. Reads without the token are limited to `ATLAS_OPEN_READ_PER_MINUTE` per client IP (default 120); requests with the token are never limited.

> **Privacy:** with `ATLAS_OPEN_READ` on, anyone who can reach the server can read every uploaded URL, selector and screenshot. Turn it on only where everyone who can reach the server may see all of that.

## Native app scans

The server can also scan Android and iOS apps (`POST /scans` with `kind: "app"`), driving an emulator, simulator or device through an Appium server. It is off by default. Turn it on with `CLEAR_A11Y_ALLOW_APP_SCANS=on` on a machine that has Appium 3, the device and its tools (`adb` for Android, Xcode's `xcrun simctl` for iOS simulators), and set `CLEAR_A11Y_APPIUM_URL` if Appium is not at `http://127.0.0.1:4723`. Requests cannot choose another Appium server, a build file or a source folder. The container image has no Appium, `adb` or Xcode, so app scans fit a worker on the device's host better than a container. The request body, the refused fields and the limits are in the [server README](../apps/server/README.md#native-app-scans); how app scans work is in [Native apps](native.md).

## Settings and API

The full list of environment variables, endpoints with curl examples, and the security model are in the [server README](../apps/server/README.md). The queue itself (memory, SQLite, BullMQ) is documented in [`@clear-a11y/queue`](../packages/queue/README.md); the desktop app reuses its SQLite queue.

## Security checklist

- Keep the default loopback binding unless other machines need the API; when they do, set a long random `CLEAR_A11Y_TOKEN`.
- Set `ALLOWED_TARGETS`. The SSRF guard refuses private and metadata addresses for targets, and the browser's egress guard applies the same rules to every request during a scan, including redirects and sub-resources. For untrusted users, also run the container on a network without access to internal services (defence in depth).
- Leave `CLEAR_A11Y_ALLOW_APP_SCANS` off unless your team scans apps through this server: anyone with the token can then drive the device it is connected to.
- Leave `CLEAR_A11Y_MCP` off unless your team's agents need it. When it's on, put TLS in front (the token travels in a header) and don't list origins in `CLEAR_A11Y_MCP_ALLOWED_ORIGINS` unless a web app must call it.
- If you use schedule webhooks, set `CLEAR_A11Y_WEBHOOK_SECRET` and check the signature on the receiving side; list internal webhook hosts in `ALLOWED_WEBHOOKS` instead of widening `ALLOWED_TARGETS`.
- Don't pass AI keys in requests (the server refuses them). To let requests use an AI provider, export the key in the server's environment and list the variable name in `CLEAR_A11Y_AI_KEY_ENVS`.
- Leave `ATLAS_OPEN_READ` off unless everyone who can reach the server may read every scanned URL, selector, finding and screenshot.
- Back up the `DATA_DIR` volume if you keep reports; delete `scans/<id>` folders you no longer need. Atlas (`atlas.db`) holds the same page content as the reports.
- Run analytics (`analytics.db`) hold repo names, commits and finding ids, but no page content. Apply the same access rules to them as to reports.
