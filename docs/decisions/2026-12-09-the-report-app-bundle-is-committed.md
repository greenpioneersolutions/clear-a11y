## 2026-12-09: The report app bundle is committed

- **Decision:** The HTML report's app (`packages/ui/src/report-app/`) is bundled with esbuild into `packages/ui/src/report-app.generated.ts` (`REPORT_APP_JS`), and that file is committed. `pnpm nx run ui:bundle-report-app` regenerates it. A unit test fails when it differs from a fresh build, contains `<script`, `</script` or `<!--`, holds non-ASCII characters, or passes 60 kB.
- **Why:** The reporter imports `@clear-a11y/ui` through the `@clear-a11y/source` condition in tests and dev, and through `dist` when published. A committed string works in both, with no build step at import time. The reporter stays a pure function of `report.json`.
- **Alternatives:** Bundling in `ui:build` only. Rejected: source-condition imports would miss the bundle, and `nx affected` couldn't see the app change. Reading the bundle from disk at runtime: rejected, because it adds file I/O and path lookups to a pure function.
