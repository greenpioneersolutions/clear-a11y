## 2026-10-31: Repo benchmark expected files live next to each sample repo

- **Decision:** Ground truth is `fixtures/repos/<name>/expected.json` (`repo`, `title`, `correctFiles`, `issues[{ id, file, line, rule, wcag, layer, description }]`), validated by `RepoExpectedSchema` in `packages/runner/src/benchmark/repo.ts`. A finding matches when the file is equal, the line is within ±2 and an SC overlaps. `bench:run` prints a separate "Repo layer" table in `latest.md` and adds a `repo` key to `latest.json`; the site numbers are computed exactly as before.
- **Why:** Coordinator brief. Keeping repo truth out of `fixtures/expected/` means the site loader (which expects `ExpectedPageSchema`) is untouched and core's `ExpectedIssueSchema` needs no `source` field yet.
- **Alternatives:** `fixtures/expected/repos/<name>.json` with an optional `source` on core's `ExpectedIssue` (slice text); needs a core change (see below).
