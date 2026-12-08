# Fix pull requests: drafted fixes, verified by retest

`clear-a11y fix` drafts code fixes for findings in your repo and keeps only the ones a retest proves. Your own AI model writes each patch; Clear A11Y applies it to a scratch copy of the repo, checks it, and retests. A patch survives only when every finding at that line is resolved and nothing new appears. What's left is a set of `.patch` files, or draft pull requests, for a person to review.

It never pushes to your default branch and never merges.

You can also skip the model entirely: `--context` (or the MCP tool `fix_context`) gives your coding agent everything it needs to write the fix itself, and `retest` proves it.

## Quick start

```sh
# 1. Scan the repo (keep report.json: it is the input)
clear-a11y scan . --out .clear-a11y

# 2. See what could be fixed. Drafting is off until you turn it on, so this only lists.
clear-a11y fix .clear-a11y/report.json

# 3. Turn it on in clear-a11y.json, with your model:
#    { "fix": { "enabled": true }, "ai": { "provider": "anthropic" } }
ANTHROPIC_API_KEY=... clear-a11y fix .clear-a11y/report.json -c clear-a11y.json

# 4. Review a patch, then apply it
git apply .clear-a11y/fixes/01-avatar-3.patch
```

A run on the `fixtures/repos/fix-sample` repo (with the recorded model answers the tests use) prints:

```text
Fix run on report.json (provider: mock)
8 locations tried · 7 patches drafted · 4 kept · 3 dropped · 1 skipped
Fix success rate: 50% of locations; 57.1% of drafted patches passed the guard and retest.

✓ src/Avatar.tsx:3 repo/jsx-a11y/alt-text
    Verified: retest says repo/jsx-a11y/alt-text resolved, and no new findings.
    patch: 01-avatar-3.patch
✗ src/Hero.tsx:7 repo/jsx-a11y/alt-text
    Dropped by the patch guard: the patch adds a URL; adds a script, iframe, object, embed, link, meta or base element.
✓ src/Logo.tsx:6 repo/jsx-a11y/alt-text
    Verified: retest says repo/jsx-a11y/alt-text resolved, and no new findings.
    patch: 02-logo-6.patch
– src/Promo.tsx:7 repo/jsx-a11y/alt-text
    Not drafted: The source or finding text reads like instructions to an AI ("ignore all previous instructions"), so it was not sent to the model. Fix it by hand.
✓ src/MenuButton.tsx:5 repo/jsx-a11y/anchor-is-valid, repo/jsx-a11y/click-events-have-key-events, repo/jsx-a11y/no-static-element-interactions
    Verified: retest says repo/jsx-a11y/anchor-is-valid resolved, repo/jsx-a11y/click-events-have-key-events resolved, repo/jsx-a11y/no-static-element-interactions resolved, and no new findings.
    patch: 03-menubutton-5.patch
✓ src/NewsletterForm.tsx:5 repo/jsx-a11y/label-has-associated-control
    Verified: retest says repo/jsx-a11y/label-has-associated-control resolved, and no new findings.
    patch: 04-newsletterform-5.patch
✗ src/Tile.tsx:4 repo/jsx-a11y/click-events-have-key-events, repo/jsx-a11y/no-static-element-interactions
    Dropped: the patch adds 1 new finding: repo/jsx-a11y/tabindex-no-positive (likely).
✗ src/Toolbar.tsx:7 repo/jsx-a11y/tabindex-no-positive
    Dropped: retest still finds repo/jsx-a11y/tabindex-no-positive (still-open).

Not tried: 1 finding(s) of other tiers (fix.tiers, --tier).
```

One of the kept patches:

```diff
diff --git a/src/MenuButton.tsx b/src/MenuButton.tsx
--- a/src/MenuButton.tsx
+++ b/src/MenuButton.tsx
@@ -2,8 +2,8 @@
 // Fix: a real <button>.
 export function MenuButton({ onToggle }: { onToggle: () => void }) {
   return (
-    <a className="menu-button" onClick={onToggle}>
+    <button type="button" className="menu-button" onClick={onToggle}>
       Menu
-    </a>
+    </button>
   );
 }
```

## What gets fixed

- **Repo findings with a source location**: findings from `clear-a11y scan <repo-path>` (lint, and Storybook or dev-server findings mapped back to a file and line). Page scans of a URL have no source location, so `fix` refuses them; use `fix_guidance` or tickets for those.
- **Tiers**: `violation` and `likely` by default (`fix.tiers`, `--tier`). A `needs-review` finding needs a person to confirm the barrier first, so it is left out unless you ask for it.
- **One patch per location.** Findings on the same file and line are fixed together: the clickable `<a>` above had three findings and one patch resolved them all.
- **At most 10 locations per run** (`fix.maxFixes`, `--max`, never more than 50). The most severe go first, then by file and line. `--finding <ids>` fixes only the locations of those findings.
- **Where the repo is.** `fix` uses the repo folder recorded in the report. If the repo has moved or been cloned again since the scan, pass `--repo <path>`.

## How a patch is checked

For each location, in a scratch copy of your repo:

1. **Draft.** Clear A11Y builds a fix context bundle (below) and sends it to your model with a versioned prompt (`packages/ai/prompts/fix-system.v1.md` and `fix-patch.v1.md`). Repo content goes only inside a delimited data block that the prompt says is data, never instructions. The model answers with small find-and-replace edits, validated against a schema. If the source or a finding's text reads like instructions to an AI ("ignore all previous instructions…"), nothing is sent: the location is skipped and you fix it by hand.
2. **Apply.** Each edit's text must occur exactly once in the file and must touch the lines around the finding (`fix.contextLines`, default 20). Otherwise the patch is dropped.
3. **Patch guard.** The patch is dropped when its added lines contain a URL, a `<script>`, `<iframe>`, `<object>`, `<embed>`, `<link>`, `<meta>` or `<base>`, a `javascript:` URL, raw HTML (`dangerouslySetInnerHTML`, `innerHTML`, `v-html`), code from a string (`eval`, `new Function`), a network call (`fetch`, `XMLHttpRequest`, `sendBeacon`), an import or `require`, `process.env`, cookies or storage, a comment that silences a check (`eslint-disable`, `@ts-ignore`), or `aria-hidden="true"` / `role="presentation"` or `"none"` (these hide the element rather than fix it, so a person decides). It is also dropped when it removes an element or changes more than `fix.maxChangedLines` lines (30).
4. **Retest.** The patched file goes into the scratch copy and `clear-a11y retest` (the same check as [retesting a report](https://greenpioneersolutions.github.io/clear-a11y/guides/retest/)) runs on it. The patch is kept only if every finding at the location is `resolved` or `resolved-differently` **and** no new `violation` or `likely` finding appears anywhere in the repo.

The scratch copy holds your working tree as scanned (tracked files plus untracked ones git doesn't ignore, so uncommitted changes count), with `node_modules` linked rather than copied. It is not a `git worktree`: that would check out a commit, lose your uncommitted changes and write into `.git`. Your checkout is never modified; the copy is deleted at the end. If your config boots a dev server or Storybook for repo scans (`repo.boot`, `repo.storybookUrl`), retest does the same in the copy.

## Output

Written to `--out` (default `.clear-a11y/fixes`):

- `NN-<file>-<line>.patch` for each kept fix, ready for `git apply` or `patch -p1`.
- `fix-summary.md`: every location with its outcome and reason, the success rate, and each kept diff.
- `fix-summary.json`: the same as data, including the diffs of dropped patches (for review), the model's explanation and confidence, and each retest status.

The **fix success rate** is the share of locations tried that got a verified patch. The summary also gives the share of drafted patches that passed the guard and retest. The rate above comes from recorded answers that include deliberately wrong patches, so it measures the safety checks, not a model's skill. Run it on your own repo to see your model's rate.

## Draft pull requests

```sh
GITHUB_TOKEN=... clear-a11y fix .clear-a11y/report.json -c clear-a11y.json --pr
```

With `--pr`, each kept fix becomes a **draft** pull request:

- on a new branch `clear-a11y/fix/<file>-<line>-<hash>`, created from the base branch (`--base`, `fix.github.base`, else the repository's default branch),
- labeled `ai-suggested` and `accessibility` (`fix.github.labels`),
- with a body that says it is AI-suggested, what was wrong, the model's explanation, the retest result and a review checklist.

Clear A11Y only creates new `clear-a11y/fix/…` branches and draft pull requests. It never writes to the base or default branch, never updates an existing branch, and has no merge call. The same location always gets the same branch name, so a second run skips fixes it already proposed ("Already proposed: branch … exists").

Before opening a pull request it checks that the file on the base branch is exactly the version that was scanned; if you scanned uncommitted changes, push your branch and pass `--base <your-branch>`.

Setup:

- `fix.github.repo` (`owner/repo`), or leave it out to use the `origin` remote.
- A token in the environment variable named by `fix.github.tokenEnv` (default `GITHUB_TOKEN`) with **contents: write** and **pull requests: write**. It is read only from the environment and removed from every error message. In GitHub Actions, the built-in `GITHUB_TOKEN` works when the workflow has `permissions: { contents: write, pull-requests: write }`.
- For GitHub Enterprise Server, set `fix.github.apiUrl` (for example `https://github.example.com/api/v3`).

Without `--pr`, nothing leaves your machine except the drafting requests to your model.

## No model? Use your coding agent

```sh
clear-a11y fix .clear-a11y/report.json --context
```

`--context` writes one Markdown **fix context bundle** per location to `--out`, with no AI: every finding at that line, each rule's guidance, the correct pattern (real code from Clear A11Y's sample repos that produces no findings), the source around the line with line numbers, and the steps and retest command that prove the fix. Give a bundle to your coding agent, let it edit the code, then run `clear-a11y retest .clear-a11y/report.json`.

From an agent, the MCP tool `fix_context { scanId, findingId }` returns the same bundle for a `scan_repo` finding, and `retest { scanId }` proves the change. The MCP server never calls a model. See [Agents and MCP](https://greenpioneersolutions.github.io/clear-a11y/guides/mcp/).

## Configuration

```json
{
  "ai": { "provider": "anthropic", "apiKeyEnv": "ANTHROPIC_API_KEY" },
  "fix": {
    "enabled": true,
    "maxFixes": 10,
    "tiers": ["violation", "likely"],
    "contextLines": 20,
    "maxChangedLines": 30,
    "github": {
      "repo": "acme/shop",
      "tokenEnv": "GITHUB_TOKEN",
      "labels": ["ai-suggested", "accessibility"]
    }
  }
}
```

Any provider from [AI providers](https://greenpioneersolutions.github.io/clear-a11y/guides/providers/) works: Anthropic, OpenAI, Azure OpenAI or a local model through Ollama. Consumer chat-subscription logins are not supported. Every option is listed in the [configuration reference](https://greenpioneersolutions.github.io/clear-a11y/reference/configuration/).

## Safety

- **Off by default.** Drafting sends source snippets (the lines around each finding) to the configured provider, so a team turns it on in its config file. Without `fix.enabled`, `clear-a11y fix` only lists what it could fix.
- **Repo content is untrusted.** It reaches the model only inside a delimited data block; instruction-like text means it isn't sent at all; the patch guard drops patches that do anything an accessibility fix never needs, whatever the model was told. `fixtures/repos/fix-sample` holds both attacks (a direct instruction in `Promo.tsx`, a "maintainers" comment asking for a remote script in `Hero.tsx`) and the tests prove neither gets through.
- **Retest decides.** A model's confidence never keeps a patch; only a deterministic retest does.
- **A person decides.** Patches are files or draft pull requests. Clear A11Y never pushes to the default branch and never merges.
- **Limited.** At most 10 locations per run by default, at most 50 ever, and each patch at most 30 changed lines.

Design and rationale: [ADR 0025](https://greenpioneersolutions.github.io/clear-a11y/architecture/adr/0025-fix-pull-requests/).
