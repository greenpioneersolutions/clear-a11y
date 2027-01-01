# Non-text contrast suite (WCAG 1.4.11)

A benchmark for one success criterion, [1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) (EN 301 549 clause 9.1.4.11; Section 508 is based on WCAG 2.0, which doesn't include 1.4.11). It runs Clear A11Y, axe-core and IBM Equal Access on the same pages and scores each of them on the same expected issues, so anyone can rerun the comparison offline. It is lead 2 of [#194](https://github.com/greenpioneersolutions/clear-a11y/issues/194).

Why a suite of our own: the three outside sources we score (W3C ACT Rules, the GDS audit pages and the W3C Before and After Demonstration, see [benchmark-external.md](benchmark-external.md)) have no 1.4.11 test case, and there is no ACT rule for 1.4.11, so there is no public bar to measure against. The pages are written by us, so the numbers show how each tool does on these patterns, not how it does on sites in general.

## What it scores

The suite is `fixtures/suites/non-text-contrast.json`. It lists 29 fixture pages, each with a pattern group:

| Group     | What it covers                                                                                                                                                                              | Barrier pages | Correct-pattern pages |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | --------------------- |
| `control` | Boundaries of text fields (plain, in a dialog, focused, box-shadow rings, in a shadow root), custom checkboxes, radios, switches and sliders, and symbols that are a control's only content | 10            | 12                    |
| `state`   | A checked state shown only by a faint colour change                                                                                                                                         | 1             | 1                     |
| `focus`   | Focus indicators drawn by the author                                                                                                                                                        | 2             | 1                     |
| `graphic` | Graphics needed to understand the content: a status icon, chart bars and a padlock icon                                                                                                     | 1             | 1                     |

The correct-pattern pages include the exception for controls the author didn't style (`visual/non-text-contrast-default-ok.html`: a browser-default field on a gray band) and a borderless field with a filled background under its label.

**Expected results.** They are the pages' own entries in `fixtures/expected/`, the same ones the seeded benchmark uses, narrowed to 1.4.11: each page keeps only its 1.4.11 issues, and each issue cites only 1.4.11. So the suite and the seeded benchmark never disagree about a page, and a change to a page's expected entry changes both. The fixtures test (`fixtures/src/suites.test.ts`) checks that every listed page exists, has an expected entry, and, if it is a barrier page, has a 1.4.11 issue, and that every group has a barrier page and a correct-pattern page.

**Matching.** A finding counts only when it cites 1.4.11. It matches an expected issue by selector, exactly as in the seeded benchmark (see `fixtures/README.md`). A 1.4.11 finding that matches nothing counts against that tool's precision; on a correct-pattern page it is also noise. Findings on other criteria are left out, so axe-core's `color-contrast` findings (1.4.3) on the symbol page count neither way.

**Metrics, for each tool:** recall (matched / expected issues), `violation` precision, `likely` and `needs-review` precision (reporting only, lower bounds), correct-pattern pages with findings, recall by pattern group, and which issues each tool found, with the rules that found them.

**Seeded pages not in the suite yet.** When a seeded page has a 1.4.11 expected issue but the suite doesn't list it, the run says so on the console and in the report, without scoring it. Add the page to the suite file with its group.

Not covered yet: a selected tab shown only by a faint underline is one of #194's patterns, but it has no fixture page yet.

## The tools

| Tool             | How it runs                                                                                                                                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Clear A11Y       | Every default engine, with page states and no AI, as in the seeded benchmark.                                                                                                                                                                                                                          |
| axe-core         | The axe-core layer alone: engine-static, the same `--engines=static` run as the axe-only baseline, in the default page state. engine-static adds a few checks of our own, none of which cite 1.4.11. axe-core has no 1.4.11 rule.                                                                      |
| IBM Equal Access | The `accessibility-checker-engine` package (Apache-2.0) with IBM's default `IBM_Accessibility` policy, in the default page state. The adapter adds the package's `ace.js` to each page, runs IBM's checker on the document and maps each result that isn't a pass to a finding. **Opt-in**, see below. |

The IBM adapter's mapping:

- **Criteria** come from IBM's own mapping: the policy's checkpoints that list the rule. In `accessibility-checker-engine` 4.0.36 the 1.4.11 checkpoint lists one rule, `style_highcontrast_visible` (support for Windows high contrast mode).
- **Tiers:** a failed `VIOLATION` rule is a `violation`, a failed `RECOMMENDATION` rule is `likely`, and what IBM asks a person to check (`POTENTIAL` and `MANUAL`) is `needs-review`. Passes and `INFORMATION` results are left out.
- **Selectors:** IBM reports an XPath. The adapter finds the element and gives it a CSS selector the way Clear A11Y does (`#id` when the id is unique, otherwise a short path), so the same matching applies. When the element can't be found, the XPath is kept.

**Why IBM is opt-in.** The IBM engine is not a dependency of the repo. Adding it would add about 25 MB to every contributor's install for one benchmark row, and CI would have to download it, while every benchmark is meant to run offline after `pnpm install` (see [the decision](decisions/2027-01-01-non-text-contrast-suite.md)). Without the engine, the IBM row is recorded as skipped with the reason, and the other rows still run. With it, the engine runs entirely in the page: `ace.js` makes no network requests, and the fixture server refuses every other host.

## Run it

```sh
pnpm install && pnpm exec playwright install chromium
pnpm nx run bench:run -- --suite=non-text-contrast                          # Clear A11Y and axe-core; IBM skipped
pnpm nx run bench:run -- --suite=non-text-contrast --tools=clear-a11y       # one tool
pnpm nx run bench:run -- --suite=non-text-contrast --filter=keyboard/       # only the suite's pages under keyboard/
```

To add the IBM Equal Access row, get the engine without committing it, then point the run at it:

```sh
# Either install it into the workspace for this checkout (don't commit package.json or the lockfile):
pnpm add -w -D accessibility-checker-engine
pnpm nx run bench:run -- --suite=non-text-contrast

# Or unpack it anywhere and pass its ace.js:
npm pack accessibility-checker-engine --pack-destination /tmp/ibm && tar -xzf /tmp/ibm/accessibility-checker-engine-*.tgz -C /tmp/ibm
pnpm nx run bench:run -- --suite=non-text-contrast --ibm-engine=/tmp/ibm/package/ace.js
```

Results are written to `bench-results/non-text-contrast/latest.{json,md}` (and `<label>.{json,md}` with `--label=<name>`). `latest.json` has the suite's page and issue counts, and for each tool how it ran, whether it was skipped and why, its full benchmark result scored on 1.4.11 (`byGroup` holds the pattern groups), and the page views where its engine failed. `latest.md` has the tables: results by tool, recall by pattern, results by issue, and the 1.4.11 findings that matched nothing.

## In CI

The `Benchmark suite (non-text contrast)` job in `.github/workflows/ci.yml` runs the suite on every pull request and push to `main`, with no network beyond installing dependencies and Chromium. It adds `latest.md` to the job summary and uploads `bench-results/non-text-contrast/` as the `bench-results-non-text-contrast` artifact. The IBM row is skipped there. As with the other benchmarks, feature PRs don't commit `bench-results/`: a benchmark refresh PR copies `latest.*` from the artifact. To publish the IBM row, a maintainer runs the suite with the engine as above and commits the result in that refresh PR, naming the engine version (it is in the "How each tool ran" list).
