# @clear-a11y/fix

Draft fixes for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y) repo findings with your own AI model, and keep only the ones a retest proves. Each drafted patch is applied to a scratch copy of the repo, checked by a patch guard and retested. It is kept only when every finding at that source location is resolved and no new finding appears. Kept fixes are written as `.patch` files, or opened as draft pull requests labeled `ai-suggested`. It never pushes to the default branch and never merges.

Most people use it through the CLI: `clear-a11y fix <report.json>` (off until `fix.enabled` is set in the config). See the [fix pull requests guide](https://greenpioneersolutions.github.io/clear-a11y/guides/fixes/).

## Install

```sh
npm install @clear-a11y/fix
```

## Example

```ts
import { readFile } from 'node:fs/promises';
import { parseScanResult } from '@clear-a11y/reporter';
import { fixSummaryText, runFix } from '@clear-a11y/fix';

const report = parseScanResult(await readFile('.clear-a11y/report.json', 'utf-8'));
const run = await runFix({
  report,
  reportPath: '.clear-a11y/report.json',
  config: { fix: { enabled: true }, ai: { provider: 'anthropic' } }, // key from ANTHROPIC_API_KEY
  outDir: '.clear-a11y/fixes',
});
console.log(fixSummaryText(run)); // kept, dropped and skipped, with the fix success rate
```

- `selectTargets` picks source locations (file and line) with findings of the chosen tiers, at most `fix.maxFixes` (10) per run. One patch fixes all findings at a location.
- `runFix` drafts with `draftFix` from `@clear-a11y/ai` (versioned prompts; repo content only inside a delimited data block; nothing is sent when the source reads like instructions to an AI), applies the edits with `applyEdits`, runs `checkPatch` (no URLs, scripts, imports, raw HTML, network calls, silenced checks or hidden semantics) and verifies with `verifyPatch` (a retest in a scratch worktree).
- `writeContextBundles` writes one Markdown fix context bundle per location for a coding agent, with no AI. It is the same bundle as the MCP tool `fix_context`.
- `GitHubPullRequests` opens draft pull requests on new `clear-a11y/fix/…` branches through the GitHub REST API. The token is read only from the environment variable named by `fix.github.tokenEnv`.

Apache-2.0.
