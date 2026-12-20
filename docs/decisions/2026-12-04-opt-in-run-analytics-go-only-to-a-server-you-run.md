<!-- Run analytics (ADR 0004) -->

## 2026-12-04: Opt-in run analytics go only to a server you run

- **Decision:** `clear-a11y scan` sends one summary event per run to `analytics.endpoint`, which is empty and off by default. `DO_NOT_TRACK=1` turns it off too. The event holds run id, timestamp, tool version, repo name and commit, target type, page count, counts by tier and SC, and `{ id, ruleId, tier }` per finding. It holds no page text, DOM, selectors, screenshots, URLs or user names. `apps/server` receives events at `POST /runs` and summarizes them at `GET /runs/summary`, storing them in SQLite at `<DATA_DIR>/analytics.db`. See [ADR 0004](../adr/0004-run-analytics.md).
- **Why:** Accessibility teams need proof that developers scanned before handoff, and a view of which rules recur, without a SaaS and without phoning home.
- **Details:**
  - The schema (`RunEventSchema`) is in core and is strict, so the server can't be made to store extra fields.
  - The builder and sender are in runner.
  - The repo name comes from `analytics.repo` or the last two path segments of the git `origin` remote; host, user and credentials are dropped.
  - Git runs with `core.fsmonitor=false` and only when an endpoint is configured.
  - The send has a 3 s timeout, refuses redirects, and on failure writes one stderr line without changing the exit code.
  - The token comes from the variable named in `analytics.tokenEnv`, never from the config file.
  - Events list at most 1000 findings (about 90 KB, under the server's default 100 KB body limit). Counts stay exact and `truncated: true` is set when findings are dropped.
  - `POST /scans` refuses `analytics.endpoint`.
- **Alternatives:**
  - A vendor endpoint or opt-out default: rejected, because it breaks the no-SaaS and nothing-leaves-by-default principles.
  - Sending `report.json`: rejected, because it contains page content.
  - Hashed repo names: rejected, because they make the summary unreadable and the organization owns both ends.
