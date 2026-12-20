## 2026-10-31: Renovate for dependency updates

- **Decision:** Use Renovate (`.github/renovate.json`) for dependency updates: `config:recommended`, weekly schedule, `dependencies` label, grouped PRs for Nx, Playwright (npm packages and the Docker image) and Vitest.
- **Why:** Renovate understands pnpm catalogs in `pnpm-workspace.yaml`, so it updates the single version policy in one place. It can also group packages that must move together, like all `@nx/*` packages, or the Playwright npm version and the server's Playwright Docker image tag.
- **Alternatives:** Dependabot; rejected because it doesn't update pnpm `catalog:` entries reliably and offers weaker grouping across ecosystems (npm and Docker).
