## 2026-10-31: Base path is applied at generation time

- **Decision:** `DOCS_BASE` (from `actions/configure-pages` in the workflow) sets Astro's `base`, and the generator prefixes it to root-relative links in page bodies (`scripts/lib/base-links.ts`).
- **Why:** Astro 7's default Markdown processor (Sätteri) doesn't run rehype plugins without adding `@astrojs/markdown-remark`; doing it in the generator needs no extra dependency and is unit tested. Starlight's own navigation already respects `base`. The dogfood test serves `dist/` under `DOCS_BASE` when it's set, and the link checker verifies every internal link and anchor resolves under the base.
