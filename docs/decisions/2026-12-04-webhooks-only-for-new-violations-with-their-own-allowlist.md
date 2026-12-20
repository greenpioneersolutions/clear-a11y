## 2026-12-04: Webhooks only for new violations, with their own allowlist (ADR 0010)

- **Decision:** A schedule's webhook is called only when a run has new `violation`-tier findings compared with a previous successful run (never on the first run). Its host passes the scan SSRF guard with `ALLOWED_WEBHOOKS` in place of `ALLOWED_TARGETS`, checked at save and before each call; the socket is pinned to the checked address; redirects are not followed; no retries. Optional HMAC-SHA256 signature (`CLEAR_A11Y_WEBHOOK_SECRET`). The API shows only the webhook's origin, never the URL.
- **Why:** A chat channel that fires on every run gets muted; `violation` is the tier allowed to fail CI. Outbound requests are the main SSRF surface; chat webhook URLs carry secrets.
- **Alternatives:** Reusing `ALLOWED_TARGETS` (mixes two different trust lists); notifying on any new finding (noisy); retries with backoff (later, if asked for).
