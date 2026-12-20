## 2026-10-31: Playwright pinned to 1.61.x

- **Decision:** `playwright` and `@playwright/test` are pinned to 1.61.1 in the catalog.
- **Why:** 1.61 uses Chromium build 1228, which was already cached locally, so the bootstrap stays offline-safe (browser downloads come from a CDN, not a package registry). CI installs browsers itself, so Renovate can bump the pin later.
- **Alternatives:** 1.64.1 (latest); needs a browser download outside the package registries.
