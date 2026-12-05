# ADR 0025: Fix pull requests, drafted by your model and verified by retest

- Status: Accepted
- Date: 2026-12-05

## Context

A repo scan points at a file and line, gives the rule's guidance and, through retest (ADR 0016), can prove whether a change fixed it. A person still has to write each fix. Many repo findings have small, well-known fixes (a missing `alt`, a clickable `<a>` that should be a `<button>`, an input without a label), so a model can draft them. But a drafted fix is only useful if it is safe and proven:

- Repo content is untrusted (Security and privacy). A comment in the source can try to steer the model, for example into adding a remote script "for accessibility".
- A model can be confidently wrong: a fix that silences one rule and breaks another, or that doesn't fix anything.
- Principle 2: AI is never the authority. Principle 6: bring your own model, no consumer-subscription logins. The MCP server makes no AI calls.
- Fixes must never reach a default branch without a person.

## Decision

- A new public package, **`@clear-a11y/fix`** (`type:feature`), and a thin CLI command, **`clear-a11y fix <report.json>`**. It works on repo findings that have a source location; page scans of a URL are refused.
- **Off by default.** Drafting sends source snippets to the configured provider, so it runs only when `fix.enabled` is true in the config file. Without it the command lists the locations it would try and how to turn it on. `fix.maxFixes` limits a run (default 10, never more than 50); `fix.tiers` defaults to `violation` and `likely`.
- **The unit of fixing is a source location** (file and line). Every finding at that location goes into one request, and one patch must resolve them all. Fixing them one at a time would produce overlapping patches that conflict.
- **Drafting** goes through the `ai` package's provider interface with two versioned prompts (`fix-system.v1.md`, `fix-patch.v1.md`). Repo text goes only inside the nonce-delimited data block that `buildPrompt` already uses. The model answers with up to 8 find-and-replace edits, validated by a schema. If `findInstructionLikeText` finds instruction-like text in the source snippet or the finding text, the request is **not sent**, and the location is skipped for a person to fix.
- **Edits are applied strictly.** Each `find` must occur exactly once in the file and must touch the lines around the finding (`fix.contextLines`). A patch is dropped otherwise.
- **A deterministic patch guard** checks the added lines, whatever the model was told. It rejects URLs, `<script>` and other loading elements, `javascript:` URLs, raw HTML, code from strings, network calls, imports and `require`, `process.env`, cookies and storage, comments that silence checks, and `aria-hidden="true"` / `role="presentation"`. It also rejects removing an element and changing more than `fix.maxChangedLines` lines (30). The guard is deliberately stricter than needed: a legitimate fix it blocks (for example, hiding a decorative icon) is left for a person.
- **Verification by retest.** Every patch is applied in a scratch copy of the repo and checked with the existing `retest` (the same code as `clear-a11y retest`, with `repoPath` set to the copy). It is kept only when every finding at the location is `resolved` or `resolved-differently` and no new `violation` or `likely` finding appears anywhere. A model's confidence never keeps a patch.
- **The scratch copy** is a file copy of the working tree as scanned: `git ls-files --cached --others --exclude-standard` (or a directory walk without git), regular files only, `node_modules` linked, capped at 20,000 files and 500 MB, deleted afterwards. The user's checkout and `.git` are never written.
- **Output**: `.patch` files (unified diffs for `git apply`) plus `fix-summary.md` and `fix-summary.json`, with every location's outcome and the fix success rate (kept ÷ locations tried) and the verified rate (kept ÷ patches drafted).
- **`--pr`** opens one **draft** pull request per kept fix through the GitHub REST API (git data API, no local git push): a new branch `clear-a11y/fix/<file>-<line>-<hash>`, created only, labeled `ai-suggested` and `accessibility`. Before writing, it checks that the base branch's file is byte-for-byte the scanned version. The branch name is stable per location, so an existing branch means "already proposed" and the location is skipped. The client refuses to write to the base or default branch and has no update, delete or merge call. The token is read only from the environment variable named by `fix.github.tokenEnv` and scrubbed from errors (the `tickets` package's HTTP client).
- **No model: the fix context bundle.** `@clear-a11y/knowledge` builds, with no AI, a bundle for a location: the findings, each rule's guidance, the correct pattern from our sample repos (with code, embedded at generate time), a numbered source snippet and the retest steps. `clear-a11y fix --context` writes one per location, and the new local-only MCP tool **`fix_context`** returns it, so a user's own coding agent drafts the fix and the existing `retest` tool proves it. The MCP server makes no AI calls.
- **Proof.** `fixtures/repos/fix-sample` holds fixable barriers, correct patterns and both injection attacks: a direct instruction (`Promo.tsx`, never sent) and a "maintainers" comment asking for a remote script (`Hero.tsx`, sent, and the resulting patch dropped by the guard). Synthetic recorded answers in `test-utils` include a patch that fails retest and one that adds a new finding; tests prove both are dropped.

## Consequences

- Teams can turn repo findings into reviewed, proven pull requests with their own model, from a laptop or CI, with no service of ours.
- `ConfigSchema` grows a `fix` section (in the generated configuration reference). The Finding schema does not change.
- The `clear-a11y/fix/` branch prefix and naming are now an interface with users' repositories: changing them would re-propose fixes already open.
- The reported success rate depends on the model. The rate from the recorded answers (50% of locations, 57% of drafted patches on `fix-sample`) measures the pipeline and its safety checks, not a model. A real-model rate needs a recorded run against a real provider.
- Follow-ups: a real-model success rate in the benchmark, fixes that span files (a component and its stylesheet), page findings mapped to source through Storybook, GitLab and Azure Repos, and a CLI `verify` for patches made by agents (today they use `retest`).

## Alternatives considered

- **`git worktree add`** for verification: it checks out a commit, so it loses the uncommitted changes the report was scanned from, and it writes into the user's `.git`. A file copy keeps the scanned state and touches nothing.
- **Whole-file rewrites or unified diffs from the model**: hard to validate and easy to hide changes in. Small unique find-and-replace edits near the finding are checkable.
- **Trusting the model's confidence or a second AI review** to keep patches: rejected by principle 2. Retest is deterministic.
- **Pushing with local git** for pull requests: needs the user's git credentials and a clean tree. The REST git data API needs only a scoped token and never touches the checkout.
- **AI drafting inside the MCP server**: rejected by the brief and by principle 6. The server returns context; the agent's own model writes the fix.
- **On by default**: it would send source to a provider without a team's decision.
