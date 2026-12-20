## 2026-10-31: Wave 7 split into parallel tracks

- **Decision:** Wave 7 runs 7a (engine hardening: owns core/browser/engines) and 7b (release readiness: owns package metadata, workflows, root config) in parallel worktrees; fixture expansion (7c) runs after 7a merges; README, hygiene and the final summary are done by the coordinator last.
- **Why:** The tracks touch disjoint files; the "serial" intent (no parallel core changes) is kept because only 7a changes core/browser.
