# ADR 0010: Scheduled scans on the self-hosted server

- Status: Accepted
- Date: 2026-12-04

## Context

Teams want to know when a shared environment (staging, a preview, production) gets worse, without wiring a CI job for it. The server can already queue scans (`apps/server`, SQLite or BullMQ) and ADR 0006 compares two runs. What was missing: something that starts scans on a schedule, discovers the pages of a site, keeps a history per schedule, and tells someone when a run adds violations.

The server's threat model applies: whoever can reach the API may create schedules, and every outbound request the server makes is a possible SSRF.

## Decision

- **Store.** `schedules` and `schedule_runs` tables in SQLite (migration 2 of the queue database), behind `createScheduleStore` in `@clear-a11y/queue`. Schedules live in SQLite also when the queue is BullMQ: they are small, and the self-hosted server always has a data directory.
- **Cron.** Our own five-field parser (`parseCron`, `nextRun`) with the common macros, evaluated in **UTC** only. Vixie semantics when both day fields are set. A server minimum interval (`CLEAR_A11Y_MIN_SCHEDULE_MINUTES`, default 15) and a cap on schedules (`CLEAR_A11Y_MAX_SCHEDULES`, default 50) keep one client from turning the server into a load generator.
- **Scheduler.** A loop in the server process (`CLEAR_A11Y_SCHEDULER`, on by default) calls `tickSchedules` every 15 seconds. `claimDue` takes every due schedule and moves its next run time forward in one `UPDATE ... RETURNING`, so two schedulers sharing the file never start the same run. Missed run times collapse into one run. A schedule whose previous run is still queued or running is skipped for that slot.
- **Runs are ordinary scans.** Each run is a scan job with the schedule's targets and config, re-checked by the SSRF guard before it starts. When it succeeds, the worker compares it with the schedule's previous successful run (`diffScans`), stores `diff.json` next to `report.json`, and records the summary on the run. `GET /schedules/:id/latest-diff` returns the newest comparison.
- **Discovery.** Two new crawl options in the config: `crawl.sitemap` seeds the crawl from the site's sitemaps (robots.txt `Sitemap:` lines, else `/sitemap.xml`; same-origin only; capped at 10 files and 5,000 URLs) and `crawl.robots` skips discovered pages that robots.txt disallows for the `clear-a11y` agent. Both are **off by default**. The targets you list are always scanned, robots.txt or not. Sitemaps and robots.txt are fetched through the browser, so they pass the same network rules as pages.
- **Webhook.** Optional per schedule. Called only when a run has **new `violation`-tier findings** compared with a previous successful run, so the first run never calls it. The host passes the same SSRF check as targets, with its own allowlist `ALLOWED_WEBHOOKS`; it is checked at save time and right before sending, the socket connects only to the address that was checked, redirects are not followed, and the call times out after 10 seconds without retries. Bodies are signed with HMAC-SHA256 over `<timestamp>.<body>` when `CLEAR_A11Y_WEBHOOK_SECRET` is set.
- **The API never echoes the webhook URL** (chat webhooks carry their secret in the path), only its origin.

## Consequences

- A team can point the server at staging with `"cron": "0 2 * * *"` and a chat webhook, and hear about regressions the next morning, with the full diff one request away.
- The config gains `crawl.sitemap` and `crawl.robots`, available to the CLI too (`clear-a11y.config.json`).
- Webhooks are a second kind of outbound request from the server. `SECURITY.md` and the server README describe it; the same guard and pinning code serve both.
- With several containers that don't share the SQLite file, only one should run the scheduler (`CLEAR_A11Y_SCHEDULER=off` elsewhere).
- Time zones other than UTC, retries for failed webhooks and per-run notification on fixed findings are left for later.

## Alternatives considered

- **BullMQ repeatable jobs.** Works only with Redis; the SQLite setup (the default) would need a different scheduler.
- **A cron library.** Small, well-tested parsers exist, but our needs are narrow (five fields, UTC, next run time) and the parser is about 150 lines with tests; one less runtime dependency for a public package.
- **Robots.txt on by default.** Staging and preview sites commonly disallow every crawler, and the user listed the site explicitly. Opt-in keeps the default "scan what you asked for".
- **Notify on every run, or on any new finding.** Too noisy for a chat channel; `likely` and `needs-review` findings are in the diff for whoever looks.
- **Following webhook redirects.** A redirect would be a way around the SSRF check.
