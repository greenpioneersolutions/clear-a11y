## 2026-10-31: Electron smoke test skipped (offline policy)

- **Decision:** The Electron smoke test and packaging are configured but skipped here: the Electron binary comes from GitHub releases, which the bootstrap's network policy forbids. `pnpm nx run desktop:fetch-electron` fetches it (users, CI).
- **Why:** AGENTS.md / run mode: network only to package registries.
