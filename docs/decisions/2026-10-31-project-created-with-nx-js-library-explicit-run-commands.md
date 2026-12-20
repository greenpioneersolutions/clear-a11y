<!-- From slice S14 (desktop) -->

## 2026-10-31: Project created with @nx/js:library; explicit run-commands targets

- **Decision:** `apps/desktop` (package `@clear-a11y/desktop`, project `desktop`, tags `type:app scope:desktop publish:private`) was generated with `@nx/js:library` (vitest, eslint), then its `tsconfig.lib.json` was replaced by `tsconfig.app.json` (main, preload, shared), `tsconfig.renderer.json` (Preact UI, DOM lib) and `tsconfig.spec.json`, so the `@nx/js/typescript` plugin infers `typecheck` but not a `tsc` build. Explicit `nx:run-commands` targets: `build-main` (esbuild), `build-renderer` (Vite), `build` (noop depending on both), `start`, `package`, `fetch-electron`; `test-integration` depends on `build`.
- **Why:** Nx has no official Electron plugin. The app needs three bundles (ESM main, CommonJS sandboxed preload, browser renderer), which is custom work AGENTS.md allows as explicit targets.
- **Alternatives:** Community `nx-electron` (unofficial, lags Nx majors); Electron Forge (its own build pipeline and plugins duplicate Vite/esbuild).
