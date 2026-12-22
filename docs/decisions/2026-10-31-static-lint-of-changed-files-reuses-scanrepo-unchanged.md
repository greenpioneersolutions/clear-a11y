## 2026-10-31: Static lint of changed files reuses scanRepo unchanged

- **Decision:** The action calls `scanRepo` with `repo.include` set to the shallowest folders containing the changed source files, then `limitResultToFiles` keeps findings, pages and parse errors of the changed files (repo-wide notices are kept).
- **Why:** Avoids touching S09/S10 files in `packages/repo` while S10 runs in parallel. Linting a few folders is fast.
- **Alternatives:** A `files` option on `scanRepo`/`lintRepo` that lints exactly the given files (cleaner; suggested as a follow-up once S10 has merged).
