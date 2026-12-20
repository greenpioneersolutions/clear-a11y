## 2026-10-31: Keep `fixtures/repos` out of Nx with per-plugin `exclude`, not `.nxignore`

- **Decision:** Every inference plugin in `nx.json` gets `"exclude": ["fixtures/repos/**"]`; `.prettierignore` ignores `fixtures/repos` (root ESLint already did). `nx show projects` does not list the sample repos.
- **Why:** The sample repos contain `package.json`, `tsconfig.json` and `eslint.config.js`, which the `@nx/js/typescript` and `@nx/eslint` plugins would otherwise turn into projects. `.nxignore` would also drop the files from Nx's file map, so the `test-integration` target's `{workspaceRoot}/fixtures/**/*` input would stop seeing fixture changes and serve stale cache hits. Prettier must not reformat the samples because expected findings are pinned to line numbers.
- **Alternatives:** `.nxignore` (slice text): breaks cache correctness as explained.
