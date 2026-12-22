## 2026-10-31: Changed files come from local git, not the GitHub API

- **Decision:** `changedFilesFromGit` (`packages/repo/src/changes/git.ts`) runs `git diff --name-only -z --diff-filter=d base...head` with the SHAs from the event payload (`pull_request.base/head.sha`; `push` uses `before..after`; `merge_group` uses base/head). Refs are validated so they can't be read as git options. Missing history produces an error that mentions `fetch-depth: 0` and shallow clones. Unsupported events (or `base-sha`/`head-sha` not set for them) fall back to scanning everything configured, with a summary note and a warning.
- **Why:** Works offline, needs no token, and is identical in tests (temp git repos) and CI. Three-dot diff matches the pull request's "Files changed" view. Deleted files have nothing left to scan.
- **Alternatives:** `GET /repos/{owner}/{repo}/pulls/{n}/files` (needs a token and network, paginates at 3000 files, untestable offline).
