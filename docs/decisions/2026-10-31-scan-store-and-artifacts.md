## 2026-10-31: Scan store and artifacts

- **Decision:** In-memory LRU of recent scans (default 20, `CLEAR_A11Y_MCP_MAX_SCANS`); artifacts and reports on disk under `CLEAR_A11Y_MCP_OUT_DIR` (default `<cwd>/.clear-a11y/mcp/<scanId>/`), each scan writing `report.json`. Eviction forgets the scan in memory but keeps its files. Scan ids are `s-<base36 time>-<6 hex>`. Recent scans are also MCP resources (`clear-a11y://scans/{scanId}`, list-changed notifications after each scan), and `SKILL.md` is the resource `clear-a11y://skill`. One shared headless browser is launched on first use and closed on SIGINT/SIGTERM/stdin close.
- **Why:** Matches the slice; keeps tool calls fast after the first launch; resources let agents that don't load skills still find the workflow.
- **Alternatives:** Persisting the index across restarts (not needed yet; the files are there).
