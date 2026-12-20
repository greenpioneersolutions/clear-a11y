<!-- From slice S15 (docs site) -->

## 2026-10-31: Docs framework is Astro Starlight

- **Decision:** `apps/docs` uses Astro 7.4 with `@astrojs/starlight` 0.42 (both through the pnpm catalog). Telemetry is off (`ASTRO_TELEMETRY_DISABLED=1` on every target and in the workflow).
- **Why:** static HTML with accessible defaults (skip link, landmarks, keyboard-friendly sidebar and search dialog, light/dark themes, reduced JS), Pagefind search indexed locally at build time, system font stack (no remote fonts), no analytics. Astro 7 uses Vite 8 and Zod 4, the versions already in the catalog. It builds 80+ pages in about a second, offline.
- **Alternatives:** Docusaurus (React runtime on every page, default search is Algolia, a hosted service; local search needs third-party plugins); VitePress (Vue runtime, good local search, less documented accessibility track record); Eleventy or a hand-rolled generator (most control, but we'd rebuild navigation, search and theming ourselves).
- **Note:** Astro 7.4 requires Node >= 22.23.4. CI's `node-version: 22` resolves to the latest 22.x, so it is fine; the root `engines` field (>= 22.13) is looser than what the docs site needs.
