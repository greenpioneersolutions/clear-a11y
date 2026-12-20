## 2026-10-31: Wave 5 overlaps with S10

- **Decision:** Wave 5 (S11 action, S12 queue + server, S13 MCP) starts once S08 is merged, while S10 (repo runtime) is still running.
- **Why:** Wave 5 shells only call the public `scan` / `scanRepo` APIs and don't touch `packages/repo` internals; waiting would idle three slices. Any `scanRepo` option added by S10 is wired into the shells at the wave 5 merge.
- **Alternatives:** Strict wave barrier; slower with no reduction in conflict risk.
