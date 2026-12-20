## 2026-10-31: A small PNG decoder instead of a dependency

- **Decision:** `src/lib/png.ts` decodes the 8-bit RGB/RGBA non-interlaced PNGs Chromium produces, using `node:zlib`. Unit tested with all five filter types.
- **Why:** Avoids adding `pngjs` to the catalog (and a merge conflict with other parallel slices). Screenshots are always this format.
- **Alternatives:** `pngjs`; decoding in the page via canvas (sends large buffers through CDP, and canvas color management varies).
