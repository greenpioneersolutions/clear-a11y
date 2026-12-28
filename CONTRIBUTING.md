# Contributing to Clear A11Y

Thanks for helping. You don't need to be an accessibility expert to contribute: the generators, fixtures and benchmark are designed so that every change is checked by measurement, not by trust. This guide covers setup, how the repo is organized, how a change gets merged, and how to add rules and fixtures.

By taking part you agree to follow our [Code of Conduct](CODE_OF_CONDUCT.md). AI coding agents should also read [AGENTS.md](AGENTS.md), which is the full technical contract.

## Setup

You need:

- **Node.js 22 (22.23.4 or newer), 24 or 26**, an LTS release. `.nvmrc` names the version CI uses (`nvm use`). Astro (docs site), Vitest and `node:sqlite` set this floor.
- **pnpm 9**, through Corepack, which ships with Node: `corepack enable`. The exact version is pinned in the `packageManager` field of `package.json`.
- **Chromium for Playwright**, used by integration tests and the benchmark.

```sh
git clone https://github.com/<you>/clear-a11y.git
cd clear-a11y
corepack enable
pnpm install
pnpm exec playwright install chromium
pnpm nx run-many -t lint typecheck test build
```

No accounts, secrets or Nx Cloud are needed. After `pnpm install` and the Playwright download, everything builds, tests and benchmarks offline.

The report app's fragment-focus tests also run in Firefox and WebKit when they are installed (`pnpm exec playwright install firefox webkit`); without them those tests skip. CI installs both.

### Everyday commands

```sh
pnpm nx affected -t lint typecheck test build  # check only what your change touches
pnpm nx run-many -t test-integration           # browser tests against fixtures/
pnpm nx run fixtures:serve                     # browse the seeded-barrier site on http://127.0.0.1:4173/
pnpm nx run bench:run                          # precision/recall report in bench-results/
pnpm nx graph                                  # see how projects depend on each other
pnpm nx sync                                   # update TypeScript project references
pnpm format                                    # format with Prettier
```

## A short tour of the repo

Clear A11Y is an [Nx](https://nx.dev) monorepo using pnpm workspaces and TypeScript project references.

- **`apps/`** holds thin shells: the CLI, MCP server, GitHub Action, server, desktop app, Chrome extension and docs site. An app parses input, calls `runner` and `reporter`, and renders output. **Detection logic never goes in `apps/`.**
- **`packages/`** holds all real logic: `core` (the Finding schema, WCAG map and config), `browser` (Playwright sessions), `engines/*` (static, keyboard, states, visual, at, widgets, voice, pdf, native), `ai`, `crawler`, `runner` (which wires everything together), `reporter`, and more.
- **`fixtures/`** holds seeded-barrier web pages, fixture PDFs, a native fixture app with recordings, and the findings a human auditor would expect on each one. See [fixtures/README.md](fixtures/README.md).
- **`tools/`** holds the benchmark harness (`bench`) and our Nx generators (`workspace-plugin`).
- **`docs/`** holds the roadmap, architecture decision records ([docs/adr](docs/adr/README.md)), smaller decisions ([docs/decisions](docs/DECISIONS.md), one file each) and proposals ([docs/rfcs](docs/rfcs/README.md)).

Every project has `type:*`, `scope:*` and `publish:*` tags. ESLint enforces which project types may depend on which (for example, engines may depend on `core` and `browser` but **never on another engine**; `runner` coordinates engines). If `lint` reports a module-boundary violation, move the code to the right package rather than loosening the rule. The full table is in [ADR 0001](docs/adr/0001-architecture.md).

## How a change gets merged

1. **Start with an issue.** Open one, or comment on an existing one to say you're picking it up. For a **new rule or engine**, agree on the approach on the issue before writing code (use the "Rule proposal" form). **Large new capabilities** start as an RFC in [docs/rfcs](docs/rfcs/README.md).
2. **Fork and branch.** Work on a branch in your fork.
3. **Use the generators** for new engines, rules and fixtures (see below), so tags, boundaries, tests and doc stubs are right from the start.
4. **Open a pull request** and fill in the template checklist: tests, fixtures, benchmark delta, docs. Give it a Conventional Commits title (see [Pull request titles](#pull-request-titles-and-squash-merges)), and follow [Avoiding merge conflicts](#avoiding-merge-conflicts).
5. **CI must be green**, including the benchmark when engines, rules or fixtures change. When a change can move the external benchmark (engines, `runner`, `browser`, `core` or `fixtures/external`), start the external workflow on your branch (`gh workflow run bench-external.yml --ref <branch> -f ref=<branch>`): its job summary compares the branch with main's latest results, so a reviewer can see matched issues lost and new false positives or noise before merging ([Comparing a branch with main](docs/benchmark-external.md#comparing-a-branch-with-main)).
6. **Review.** One maintainer approval merges a change. Two approvals are needed for changes to the Finding schema, AI provider policy, or anything security-sensitive. Pull requests are squash-merged.

### Sign your commits (DCO)

We use the [Developer Certificate of Origin](https://developercertificate.org/) (DCO) instead of a Contributor License Agreement. There is **no CLA**.

The DCO is a short statement that you wrote the change, or otherwise have the right to submit it under the project's open-source license. You agree to it by adding a `Signed-off-by` line to each commit, which Git does for you:

```sh
git commit -s -m "feat(engine-keyboard): detect backward focus jumps"
```

This adds `Signed-off-by: Your Name <you@example.com>` using your Git name and email. If you forget, fix the last commit with `git commit --amend -s`, or a whole branch with `git rebase --signoff main`.

### Commit messages

We use [Conventional Commits](https://www.conventionalcommits.org/). They drive version numbers and the changelog.

```
<type>(<scope>): <summary>

feat(engine-keyboard): detect focus traps in modal dialogs
fix(core): keep finding ids stable when the selector has whitespace
docs(contributing): explain DCO sign-off
```

- **type**: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`, `style`, `revert`.
- **scope**: the project name without the `@clear-a11y/` prefix, for example `core`, `engine-keyboard`, `runner`, `cli`, `bench`, `fixtures`, `workspace-plugin`. Use `repo` for root files. A change to several projects can list them separated by commas (`fix(engine-at,engine-voice): ...`).
- Add `!` after the type or scope (`feat(core)!: ...`) for a breaking change, and explain it in the body.

### Pull request titles and squash merges

Pull requests are **squash-merged**: the whole branch becomes one commit on `main`, and the pull request title becomes that commit's message. `nx release` builds `CHANGELOG.md` and the next version number from those messages, so **the PR title is your changelog line**. Write it in the same Conventional Commits form as above, for example `feat(engine-keyboard): detect focus traps in modal dialogs`.

The `PR title` check (`.github/workflows/pr-title.yml`) fails when the title doesn't match `<type>(<scope>)!: <summary>` (scope and `!` optional) with one of the types above. Edit the title and the check runs again. Commits inside the branch should still follow the format and be signed off, but only the title reaches the changelog.

### Avoiding merge conflicts

Many pull requests are open at once, so a few files are shared by design and others are kept out of pull requests entirely. Follow these rules and most pull requests merge without conflicts:

- **Never edit `CHANGELOG.md`.** `nx release` writes it at release time from the squash-merged titles.
- **Don't commit benchmark output in a feature PR.** That means `bench-results/` and the `<!-- BENCH:START -->` ... `<!-- BENCH:END -->` block in `README.md`. Paste the before and after numbers into the PR description instead; CI runs the benchmark on every PR and uploads `bench-results/` as an artifact. A dedicated refresh PR (`chore(bench): refresh benchmark results`) updates the committed results from CI's uploaded `bench-results` artifact for a `main` commit, then rewrites the README block from them with `pnpm nx run docs:readme-bench`. Never type numbers into that block: the docs site reads the same files, so the two can't disagree. CI fails when the block doesn't match `bench-results/` (`node apps/docs/scripts/readme-bench.ts --check`).
- **Record a decision as a new file**, `docs/decisions/YYYY-MM-DD-<slug>.md` (format in [docs/DECISIONS.md](docs/DECISIONS.md)). Never append to a shared log, and don't add it to an index: there is none to edit.
- **ADR numbers:** take the next free number in `docs/adr/`. If another PR merges first with the same number, the PR that merges later renumbers its ADR (file name, title, the row in `docs/adr/README.md`, its entry in `apps/docs/scripts/lib/routes.ts` and any links to it). When several ADRs are planned together, reserve their numbers in the plan or on the issue first.
- **Shared lists** (the ADR index table, `IMPORTED_DOCS` in `apps/docs/scripts/lib/routes.ts`, rule registries, `pnpm-workspace.yaml`): add your entry; when resolving a conflict, keep both sides' entries.
- **Generated files are regenerated, not hand-merged.** If a conflict is in `pnpm-lock.yaml`, TypeScript project references (`tsconfig.json` `references`), generated docs or other generated output, take either side and rerun the tool that writes it: `pnpm install` for the lockfile, `pnpm nx sync` for project references, `pnpm format` afterwards, and the relevant generator (for example `pnpm nx run knowledge:generate` or `pnpm nx run docs:build`) for generated pages.

## Adding a rule

A rule is one specific check inside an engine, such as `keyboard/focus-order-backward`. Agree on the rule on its issue first, then scaffold it:

```sh
pnpm nx g @clear-a11y/workspace-plugin:rule --engine=<engine> --name=<rule> --wcag=<sc>
# example
pnpm nx g @clear-a11y/workspace-plugin:rule --engine=keyboard --name=focus-order-backward --wcag=2.4.3
```

Add `--tier=needs-review` when the WCAG interpretation is ambiguous. The generator creates:

- `packages/engines/<engine>/src/rules/<rule>.ts`: the rule's metadata (id, WCAG criteria, tier, description, fix) and a **pure check function** stub (`detect<Rule>`), registered in the engine's `src/rules/index.ts`.
- `packages/engines/<engine>/src/rules/<rule>.test.ts`: a unit test for the pure check.
- `fixtures/site/<engine>/<rule>.html`: a page with the seeded barrier.
- `fixtures/site/<engine>/<rule>-ok.html`: a correct-pattern page that must produce no findings.
- `fixtures/expected/<engine>/<rule>.json` and `<rule>-ok.json`: what a human auditor would log on each page.
- `docs/rules/<engine>/<rule>.md`: the rule's documentation page stub.

Then:

1. **Write the fixtures.** Make the barrier page show the problem plainly, and the `-ok` page show the correct pattern. Fill in the expected entries (selector, WCAG criteria, layer, description).
2. **Write the failing unit test**, then implement the pure check. Keep analysis in small pure functions (for example `isBackwardJump(prev, next)`) that run without a browser. Browser I/O lives in the engine, separate from the decision.
3. **Write an integration test** (`test/**/*.integration.test.ts`) that runs the engine against both fixture pages: one finding on the barrier page, none on the `-ok` page.
4. **Fill in the rule doc page**: what it catches, WCAG criterion, tier, who is affected, how to fix it, and examples.
5. **Run the benchmark** (`pnpm nx run bench:run`) and paste the before and after precision and recall into your PR. Don't commit `bench-results/` or the README benchmark block; a separate refresh PR does that (see [Avoiding merge conflicts](#avoiding-merge-conflicts)). The PDF layer needs veraPDF and Java 11+; without them it is recorded as not measured (CI measures it in benchmark shard 1, which installs both). The native layer runs from committed recordings and needs no device.

If a check can't be made deterministic, say so on the issue and propose it for the AI layer instead of shipping a flaky heuristic. When in doubt, use `needs-review` rather than `violation`.

## Writing a page for an axe-core rule

The static layer runs axe-core rules. They have no code of ours to change, but they can have a page of ours: `docs/rules/static/<axe-id>.md`, for example [`docs/rules/static/color-contrast.md`](docs/rules/static/color-contrast.md). The ranking in [`docs/rules/static/index.md`](docs/rules/static/index.md#which-axe-rules-fire-most) says which rules need one first. Comment on the batch issue to say which rule you're taking.

**Our own words only.** Don't copy text from Deque University, the axe-core repository or the W3C, not even a sentence. Read them to understand the rule, then explain it yourself and link to them under "Further reading". Reviewers check this.

1. **Look up the rule's facts.** The file name is the axe rule id, and it must be a rule the static layer runs. `axeRuleCatalog()` in `packages/engines/static/src/lib/catalog.ts` lists them, with each rule's WCAG criteria (from its tags) and its Deque University link. To print one:

   ```sh
   pnpm nx run @clear-a11y/engine-static:build
   (cd packages/knowledge && node -e "import('@clear-a11y/engine-static').then(m => console.log(m.axeRuleCatalog().find(r => r.id === 'image-alt')))")
   ```

2. **Write the correct-pattern fixture** with the fixture generator. It must produce no findings:

   ```sh
   pnpm nx g @clear-a11y/workspace-plugin:fixture static/<axe-id>-ok --correctPattern --title="Correct pattern: <short description>"
   ```

   Put the page's "Correct pattern" code in it, unchanged. The knowledge build checks that every code block under "Correct pattern" appears in the fixture (runs of whitespace and line breaks don't matter), so the fixture proves the example. Prettier reformats code blocks in Markdown, so run `pnpm format` on the page before you copy its code into the fixture. If `fixtures/site/` has no barrier page for the rule yet, add one too: `pnpm nx g @clear-a11y/workspace-plugin:fixture static/<page> --layer=static --ruleId=static/<axe-id> --wcag=<sc> --description="<what an auditor would log>"`.

3. **Write the page** in this format. Every section is required:

   ````md
   ---
   axe: image-alt
   title: Image without a text alternative
   wcag: [1.1.1]
   ---

   # Image without a text alternative

   **Rule:** `static/image-alt` · **WCAG:** 1.1.1 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `image-alt`)

   ## What it catches

   What the rule finds, in plain words, with the common real-world causes. Say what axe can't decide (those findings are `needs-review`) and which Clear A11Y rule covers the rest, if one does.

   ## Who it affects

   Who can't use the page, and how.

   ## How to fix

   The fix in plain HTML, with a short before and after. Add React and Vue variants only where they differ (for example JSX attribute names, or a component library prop); otherwise say so in one line.

   ## Correct pattern

   ```html
   <!-- The code the correct-pattern fixture contains. -->
   ```

   ## Retest

   The `clear-a11y scan <url> --engines static` and `clear-a11y retest <report.json>` commands, and what counts as fixed.

   ## Examples

   - Barrier: [`fixtures/site/static/<page>.html`](../../../fixtures/site/static/<page>.html)
   - Correct pattern: [`fixtures/site/static/<axe-id>-ok.html`](../../../fixtures/site/static/<axe-id>-ok.html)

   ## Further reading

   - [axe-core rule `image-alt` on Deque University](<helpUrl from axeRuleCatalog()>)
   - [Understanding SC 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) (W3C)
   ````

   - `axe` is the axe rule id and must match the file name. `wcag` is the rule's criteria from `axeRuleCatalog()`. There is no `tier`: every axe rule is `violation` when axe is certain and `needs-review` when it reports the element as incomplete.
   - Write for a web developer who is new to accessibility. Keep it short, and link out for depth.

4. **Check it.** `pnpm nx run knowledge:generate` checks the format, the rule id, the fixture code, and that `wcag` and the Deque University link match `axeRuleCatalog()`, and `pnpm nx run docs:build` builds the page into the rules reference. Both fail with a message naming the page when they don't match, which is also what happens after an axe-core upgrade that changes or removes the rule: update the page (or delete it) as the message says. Run the benchmark (`pnpm nx run bench:run`) to show the new correct-pattern page adds no findings. Then add the rule to the "Pages so far" list in `docs/rules/static/index.md`.

## Adding a fixture

Fixtures are how we measure. To add a page without a new rule (for example, to reproduce a missed issue):

```sh
pnpm nx g @clear-a11y/workspace-plugin:fixture <area>/<page>
# example
pnpm nx g @clear-a11y/workspace-plugin:fixture keyboard/skip-link-missing --wcag=2.4.1 --layer=keyboard
```

This creates `fixtures/site/<area>/<page>.html` and `fixtures/expected/<area>/<page>.json`. Use `--correctPattern` for a page that must produce zero findings. Keep fixtures minimal, and sanitize anything derived from a real audit (no real names, brands, URLs or screenshots). `pnpm nx test fixtures` validates every expected file.

## Reporting false positives and missed issues

These reports are among the most valuable contributions. Use the issue forms:

- **False positive**: Clear A11Y reported something that isn't a barrier.
- **Missed issue**: a human found a barrier that Clear A11Y didn't.

Both forms ask for a **minimal HTML reproduction**: the smallest page that shows the problem. That snippet becomes a fixture in `fixtures/site/`, so the fix is measured and the problem can't quietly come back.

### From a missed issue to a fixture

If you found the barrier during guided review (`clear-a11y review`) and logged it with **New issue**, Clear A11Y drafts the fixture for you:

```sh
clear-a11y review .clear-a11y/review/<session id> --export-missed missed-drafts
```

For each issue you logged, `missed-drafts/` gets a fixture page (`fixtures/site/wcag/<sc>-missed-<id>.html`), its expected-findings entry (`fixtures/expected/wcag/<sc>-missed-<id>.json`), and a filled-in missed-issue report (`issues/<sc>-missed-<id>.md`). Nothing is filed or sent. The page holds only the element and its nearest meaningful ancestor, with computed styles inlined; text becomes placeholder words, and URLs, scripts, classes, data attributes and ids are removed or renamed. See [docs/review.md](docs/review.md#export-missed-issues-as-fixture-drafts) for the full list.

Then:

1. **Check every file** before it leaves your machine. Sanitizing is automatic, but only you can tell whether something private is left (a distinctive layout, a name in your own note). Never add real-site screenshots, credentials or auth state.
2. **Make the draft show the barrier.** Open the page. If the barrier is about wording (a vague link, a wrong label), write text that shows it; if it needs a hover or focus style or a script, add the smallest one. The draft's notes in `README.md` say what applies.
3. **Fill in the expected entry.** Set `layer` to the engine layer that should catch it, rename the page to say what the barrier is, and update `page` and `id` to match.
4. **Add it to the repo** under `fixtures/`, with a correct-pattern page if the area needs one. Run `pnpm nx test fixtures` and `pnpm nx run bench:run`: the new page shows up as a miss until a rule catches it.
5. **Or file it first**: `gh issue create --label false-negative --label needs-repro --title "missed: <criterion>" --body-file missed-drafts/issues/<page>.md`, and attach the fixture in a later PR.

## Before you open a PR

Run these locally. CI runs the same checks.

```sh
pnpm nx affected -t lint typecheck test build
pnpm nx sync:check
pnpm format:check
pnpm nx run bench:run   # when engines, rules or fixtures changed
```

And check that:

- [ ] New detection has a barrier fixture, a correct-pattern fixture and expected entries.
- [ ] The benchmark delta is in the PR description, and `bench-results/`, the README benchmark block and `CHANGELOG.md` are unchanged.
- [ ] The PR title is a Conventional Commit; it becomes the changelog line.
- [ ] Any new decision is a new file in `docs/decisions/`.
- [ ] Docs are updated in the same change: the rule page, the README, the CLI reference, and an ADR if you made an architecture decision.
- [ ] AI findings are never `violation` on their own.

## Documentation

User documentation is the docs site in `apps/docs` (Astro Starlight, deployed to GitHub Pages). Preview it with `pnpm nx run docs:dev`.

- **Hand-written site pages** (home, getting started, CLI guide, concepts, contributor guides) are in `apps/docs/content/`.
- **Guides that live next to their code** (the user guides in `docs/`, some app READMEs, `packages/mcp-tools/SKILL.md`, this file and most ADRs; the full list is `IMPORTED_DOCS` in `apps/docs/scripts/lib/routes.ts`) are imported into the site on every build. Edit them where they are; relative links between them become links between pages.
- **Reference pages are generated**: the rules reference from the rule metadata in the code plus `docs/rules/<engine>/<rule>.md`, the CLI reference from the CLI's own definition, the configuration reference from the config schemas, and the benchmark tables from `bench-results/`. The build fails when a rule has no doc page, a doc page has no rule, a page's tier or WCAG criteria differ from the code, or a relative link is broken.

See [apps/docs/README.md](apps/docs/README.md) for details.

## Practice what we test

Everything we ship with a user interface (the HTML report, the docs site, the desktop app) must pass Clear A11Y itself with zero `violation` findings. If you change one of them, open it, use it with a keyboard, and scan it with Clear A11Y before asking for review.

The one exception is the website's marketing pages (the home page, Why it matters now, How it works, Vision, What we believe and Scan this page). They carry a few real, common accessibility problems on purpose, as a live demo, with a disclosure at the top of each page. They are not allowed "some" findings: CI requires their findings to match a committed expected-findings list exactly, so an accidental problem still fails, and so does a planted one we stop finding. Every other page, including all the docs, keeps the full standard. See [ADR 0033](docs/adr/0033-website-demo-target.md).
