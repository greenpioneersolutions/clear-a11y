## 2026-10-31: The action scans stories through the runner's Storybook layer

- **Decision:** `apps/action` scans matched stories with `scanRepo` from `@clear-a11y/runner` (`repo.storybookStatic` = the input made repo-relative, `repo.storyFilter` = the matched story ids in changed-only mode, `repo.maxStories` = what is left of `max-pages` after pages, `storybookUrl` cleared, `boot: false`), in the same call as the lint of changed folders. `limitResultToFiles` (repo) gained `{ keepUrl }` so the scanned story pages survive the changed-files filter. A `storybook-static` outside `repo-path` scans no stories and says so.
- **Why:** Story findings now get source locations and reach code scanning annotations, the gap noted in S11. Pages still go through `scan()`.
- **Alternatives:** Keeping plain-page story scans and mapping afterwards (duplicates the runtime layer's mapping); two repo scans (lint and stories separately; the static layer can't be switched off in the runner's `scanRepo`).
