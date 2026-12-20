## 2026-10-31: Slice file format

- **Decision:** AGENTS.md mentions a slice format but does not define one. Slices use: Goal, Projects (name, path, tags), Depends on, Scope, Out of scope, Files, Tests, Fixtures + expected findings, Docs, Acceptance criteria, Notes for a subagent.
- **Why:** Each slice must work as a standalone prompt for a subagent.
- **Alternatives:** Free-form slice notes; rejected because they don't make acceptance testable.
