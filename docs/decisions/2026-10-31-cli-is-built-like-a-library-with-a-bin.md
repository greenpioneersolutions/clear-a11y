## 2026-10-31: CLI is built like a library with a bin

- **Decision:** `apps/cli` (package `clear-a11y`, project `cli`, `type:app`) was generated with `@nx/js:library` (tsc) and exposes `bin`.
- **Why:** It is published to npm and should depend on our packages rather than bundle them; `@nx/node:application` bundles for deployment.
- **Alternatives:** `@nx/node:application` with esbuild.
