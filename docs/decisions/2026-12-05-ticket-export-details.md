## 2026-12-05: Ticket export details

- **Decision:** ADR number 0022. 0020 (AI recommendations) and 0021 (Playwright fixture) are on `main`.
- **Decision:** The `tickets` config lives in `ConfigSchema` in core (like `ai` and `analytics`), with a description on every field, so the generated configuration reference covers it without a fallback table.
- **Decision:** A dry run without credentials still prints the plan and says existing tickets were not checked; with credentials it only reads. `--create` without credentials is an error.
- **Decision:** Closed tickets are never reopened or filed again. A person closed them; Clear A11Y says "reopen it by hand if the barrier is back".
- **Decision:** At most 50 new tickets per run by default (`tickets.maxTickets`, `--max`), so a wrong tier filter can't flood a tracker. Not asked for explicitly; a small guard that a first run needs.
- **Decision:** GitHub's REST API has no issue attachment upload, so GitHub bodies name the screenshot in the report folder; Jira and Azure DevOps get the file. Screenshot paths from the report are treated as untrusted (relative, inside the report folder after symlinks, image type, 5 MB).
- **Decision:** Tickets never contain this machine's folders: report paths are made relative to the working folder (or reduced to the file name), and repo commands use `.` with `--repo .` for retest.
- **Decision:** GitHub silently drops labels when the token can't triage the repository. Since the `clear-a11y` label is how issues are found again, `issues` warns on each issue created without it.
- **Why:** Safe first runs, exact deduplication and no local paths or credentials in shared trackers.
