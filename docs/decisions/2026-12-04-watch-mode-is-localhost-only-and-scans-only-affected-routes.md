## 2026-12-04: Watch mode is localhost-only and scans only affected routes (ADR 0007)

- **Decision:** `clear-a11y watch` (orchestrated by `watchRepo` in `@clear-a11y/runner`) watches the detected source folders with recursive `fs.watch`, debounces changes (300 ms), maps them to routes with the existing `targetsForChanges` (route map, Next.js, fallback `/`) and re-scans only those routes on a loopback dev server, with one browser kept open and screenshots off. Non-loopback URLs are refused. Every known route is scanned once at start as the baseline.
- **Why:** Seconds per save keeps people in the loop; reusing the Action's route map and change mapping means one behaviour to learn. Localhost-only keeps a developer tool from becoming a scanner of other people's hosts.
- **Alternatives:** An in-page overlay (Storybook and TanStack already cover axe in the page); re-scanning everything (too slow); watching the whole repo (walks `node_modules` on Linux); chokidar (not needed on Node 22+).
