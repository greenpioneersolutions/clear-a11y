## 2026-10-31: Wave 4 ordering: S10 starts after S09 merges

- **Decision:** S08 (personas) and S09 (repo static layer) run in parallel; S10 (repo runtime layer) starts once S09 is merged, overlapping with S08 if it is still running.
- **Why:** S09 creates `packages/repo` and S10 extends it; running both in parallel would create the same project twice and conflict on every file.
- **Alternatives:** A separate `repo-runtime` package; rejected because AGENTS.md lists one `repo` package for static lint, Storybook scanning, app boot and source mapping.
