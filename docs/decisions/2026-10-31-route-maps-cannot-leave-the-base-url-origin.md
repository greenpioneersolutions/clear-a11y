## 2026-10-31: Route maps cannot leave the base URL origin

- **Decision:** Routes and default targets must be paths starting with `/`; they are resolved against `base-url` (keeping its path prefix) and anything resolving to another origin is rejected.
- **Why:** The route map lives in the repo and a pull request can edit it. AGENTS.md: never crawl sites without the user's explicit target list.
- **Alternatives:** Allow absolute URLs (would let a PR point the runner at arbitrary hosts).
