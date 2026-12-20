## 2026-12-04: MCP tools move to `@clear-a11y/mcp-tools` (ADR 0011)

- **Decision:** The MCP tools, schemas, store, context and `SKILL.md` live in `packages/mcp-tools` (`type:feature`, `scope:mcp`, `publish:public`). `apps/mcp` keeps `main.ts` (stdio), re-exports the package, and copies `SKILL.md` in at build (`mcp:copy-skill`, gitignored) so `@clear-a11y/mcp/SKILL.md` still resolves.
- **Why:** The server's `/mcp` must reuse the tools without duplication, and an app may not import another app. Keeping `SKILL.md` next to the tools it describes gives both servers one copy.
- **Alternatives:** Server importing `apps/mcp` (breaks module boundaries); a second copy of the tools (drift); moving only `SKILL.md`'s consumers (pnpm doesn't hoist transitive packages, so `cp node_modules/@clear-a11y/mcp/SKILL.md` would break).
