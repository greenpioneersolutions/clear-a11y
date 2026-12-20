## 2026-10-31: engine-widgets runs only in the default state

- **Decision:** `runsInState` is true only for state `default` (or `stateMeta.kind === 'default'`). Every widget script starts from a reload of `ctx.url`, replaying `stateMeta` if present.
- **Why:** The scripts start from a fresh load, so they give the same answer in every state. Running them per state would duplicate findings under different ids.
- **Alternatives:** Run in every state, which duplicates findings. Or drive only widgets that first appear in a state, which needs default-state detection results passed between runs.
