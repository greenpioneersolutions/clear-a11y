## 2026-10-31: Judges run in the default state; error-clarity only in form-invalid states

- **Decision:** Six judges run when `state === 'default'`; `ai/error-clarity` runs only when `stateMeta.kind === 'form-invalid'` (or the state id starts with `form-invalid`).
- **Why:** Running every judge in every state multiplies paid requests for the same elements; the runner's `dropStateDuplicates` would discard most of the results anyway. Error messages only exist in form-invalid states.
