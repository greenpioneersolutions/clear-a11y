## 2026-10-31: In-house PNG decoder

- **Decision:** `packages/engines/keyboard/src/lib/png.ts` decodes Chromium screenshots (8-bit gray/RGB/RGBA, filters 0-4, no interlace) with `node:zlib`. No image dependency was added.
- **Why:** Keeps the lockfile and catalog untouched while four slices run in parallel.
- **Alternatives:** `pngjs` from the catalog; reasonable later, especially if S04 needs the same thing (see requested changes).
