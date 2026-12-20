<!-- From wave 7b (release readiness) -->

## 2026-10-31: The CLI is published as unscoped `clear-a11y`

- **Decision:** `apps/cli/package.json` is renamed from `@clear-a11y/clear-a11y` to `clear-a11y`; the Nx project name stays `cli`, the bin stays `clear-a11y`. No other project depended on the old name, so only the manifest changed (the lockfile keys importers by path).
- **Why:** ADR 0001, AGENTS.md, the READMEs and the docs already promise `npm install -g clear-a11y` / `npx clear-a11y`. The `@clear-a11y/*` scope stays for libraries and the MCP server.
- **Alternatives:** Keep `@clear-a11y/clear-a11y` and change the docs (`npx @clear-a11y/clear-a11y` is long and stutters); publish both (two packages to keep in sync).
