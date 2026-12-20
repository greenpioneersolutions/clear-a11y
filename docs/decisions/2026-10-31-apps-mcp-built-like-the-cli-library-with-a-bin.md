## 2026-10-31: apps/mcp built like the CLI (library with a bin)

- **Decision:** Generated with `@nx/js:library` (tsc, vitest, eslint) at `apps/mcp`, package `@clear-a11y/mcp`, project `mcp`, tags `type:app scope:mcp publish:public`, `bin: clear-a11y-mcp -> dist/main.js`. `SKILL.md` and `README.md` ship in the package (`files`) and `SKILL.md` is in the `exports` map.
- **Why:** Same reasoning as the CLI: it is published to npm and should depend on our packages rather than bundle them. Runtime deps are public only (core, browser, runner, repo, reporter); `test-utils` is a devDependency used by the integration test.
- **Alternatives:** `@nx/node:application` (bundles; wrong for an npm package).
