## 2026-10-31: Toolchain versions

- **Decision:** Node 26 (local), pnpm 9.15.4, Nx 24.0.x, Vitest, Playwright 1.64.x, TypeScript (latest stable at bootstrap).
- **Why:** Latest stable at bootstrap time; Playwright browsers for this version were already cached locally, so the run stays offline-safe after install.
- **Alternatives:** Pinning to an older Nx major; rejected because AGENTS.md asks for Nx's current recommended setup.
