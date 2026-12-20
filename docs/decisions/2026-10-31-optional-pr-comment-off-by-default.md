## 2026-10-31: Optional PR comment, off by default

- **Decision:** `comment: true` plus `github-token` creates or updates one bot comment identified by a hidden marker, using `fetch` against `GITHUB_API_URL`. Failures (for example the read-only token of fork PRs) are warnings. Tests inject a fake `fetch`.
- **Why:** The task allows it behind a token; it is the only network call the action can make and it stays opt-in.
- **Alternatives:** `@actions/github` (Octokit; larger bundle for two requests).
