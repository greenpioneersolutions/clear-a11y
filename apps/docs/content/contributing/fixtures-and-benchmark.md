---
title: Fixtures and benchmark
description: How fixture pages, expected findings and the benchmark work, and how to add a fixture.
---

Fixtures are how Clear A11Y is measured. Every detection change adds fixtures and runs the benchmark, and no detection change merges without a benchmark result. The method and the latest numbers are on [How coverage is measured](/concepts/coverage/).

## Layout

```text
fixtures/
  site/<area>/<page>.html        A page with seeded barriers, or a correct pattern (ok.html, *-ok.html)
  expected/<area>/<page>.json    What a human auditor would log for that page
  repos/<name>/                  Sample source repos for repo scanning, with expected.json
  site/pdf/, expected-pdf/       Fixture PDFs (built by scripts/build-pdfs.mjs) and their expected findings
  expected-flash/                The opt-in flash check's pages (visual.flash), scored in their own section
  native/app/                    An Expo app with seeded barrier screens and correct-pattern screens
  native/recorded/               Committed Android and iOS screen captures, so the native layer runs with no device
  expected-native/               Expected findings for each native screen
  external/                      Outside test material for the external suite (see below)
  personas.json                  Persona tasks run on site/persona/*
```

Browse the site locally with `pnpm nx run fixtures:serve` (it serves `http://127.0.0.1:4173/`).

## Expected findings

```json
{
  "page": "keyboard/focus-order-backward.html",
  "title": "Shipping form: focus order jumps backward",
  "correctPattern": false,
  "issues": [
    {
      "id": "keyboard/focus-order-backward#1",
      "wcag": ["2.4.3"],
      "selector": "#last-name | #country",
      "layer": "keyboard",
      "description": "Tab goes First name, Country, then back up to Last name."
    }
  ]
}
```

- `wcag`: every success criterion the issue fails. A finding that cites any of them can match. In recall by criterion the issue counts under each one, and as matched under a criterion only when a matching finding cites it, so list only criteria the barrier really fails.
- `selector`: alternatives are separated by `|`. A finding matches when its selector equals or contains one of them, or the reverse.
- `layer`: the engine layer expected to catch it: `static`, `keyboard`, `states`, `visual`, `at`, `widgets`, `voice`, `ai`, `persona` or `repo`.
- `kind` (optional): what kind of barrier it is within its first criterion, for "Recall by kind" in the report. A 4.1.3, 1.3.5 or 4.1.2 issue must have one: for 4.1.3 the action that shows the message (`press`, `submit`, `input`, `change`, `load` or `timer`), for 1.3.5 what is wrong with the token (`missing`, `off`, `wrong`, `conflicting` or `invalid`), for 4.1.2 which part screen readers get wrong (`name`, `role`, `state` or `value`; a value is `aria-valuenow` or `aria-valuetext`, and a widget part pointing at the wrong role, such as `aria-controls` on a plain `div`, is `role`). The list is `RECALL_KINDS` in `packages/core/src/expected.ts`.
- `techniques` (optional, 1.3.2 issues only): the failures or techniques of Understanding 1.3.2 the issue is about (`F1`, `F32`, `F33`, `F34`, `F49`, `H34` or `H56`), for "1.3.2 by technique" in the report. Most entries don't need it: the report reads a code the description names, such as "(F49)", or the rule's technique. Add it when neither says.
- Correct-pattern pages have `"correctPattern": true` and no issues. Any finding on them counts as noise.

## Add a fixture

To reproduce a missed issue or a false positive without writing a new rule:

```sh
pnpm nx g @clear-a11y/workspace-plugin:fixture <area>/<page> --wcag=<sc> --layer=<layer>
pnpm nx g @clear-a11y/workspace-plugin:fixture keyboard/skip-link-missing --wcag=2.4.1 --layer=keyboard
pnpm nx g @clear-a11y/workspace-plugin:fixture at/popover-menu-ok --correctPattern
```

Keep fixtures minimal. Anything derived from a real audit must be sanitized: no real names, brands, URLs or screenshots. `pnpm nx test fixtures` validates every expected file.

If you logged the barrier in guided review, `clear-a11y review <session> --export-missed <dir>` writes a sanitized fixture draft, its expected entry and a missed-issue report for each issue you logged. Check them, set the `layer`, and add them here. See [Guided review](/guides/review/#export-missed-issues-as-fixture-drafts).

## Run the benchmark

```sh
pnpm nx run bench:run
```

It scans every fixture page with every deterministic engine (AI off) and writes `bench-results/latest.json` and `latest.md`: recall overall, by success criterion and by layer, precision of `violation`, which layer found what, missed issues and noise on correct-pattern pages. It also reports, without gating, precision of `likely` and `needs-review` (overall and by success criterion), review questions per page, instance recall, recall by issue type and recall by kind (4.1.3 by trigger, 1.3.5 by token problem, 4.1.2 by name, role, state and value), 4.1.2 by kind and 1.3.2 by technique for Clear A11Y and the axe-core rules side by side, and it writes `bench-results/target-size-disagreements.{json,md}`: the targets where axe-core's `target-size` and `visual/target-size` disagree, for a person to judge. See [How coverage is measured](/concepts/coverage/). It takes a few minutes and needs no network.

The report also has a "Gaps (ADR 0026)" section. It counts the page views where an engine reported it did not finish (a count cap, a time budget, a failed read) and how many of them would make a run `partial`, so you can see how often that happens. It is counting only: recall and precision are not affected.

Three more layers are scored separately in the same report:

- **PDF** needs veraPDF and Java 11 or later. Without them the section says "Not measured on this machine"; don't commit that section, because CI measures it: benchmark shard 1 installs veraPDF, so the merged results include the PDF layer.
- **Native** scores the committed recordings in `fixtures/native/recorded/`, so it needs no device. Run it alone with `pnpm nx run bench:run -- --filter=native`. Native rules are written by hand; the rule generator only makes web rules.
- **Flash** scans the pages in `fixtures/expected-flash/` with the opt-in flash check on (`visual.flash`, SC 2.3.1) and only engine-visual, because the site scan has no per-page config. Its barrier page is left out of the site numbers (`NOT_SCORED` in `fixtures/src/fixtures.test.ts`). Run it alone with `pnpm nx run bench:run -- --filter=flash`. The barrier page flashes when opened: see the warning in `fixtures/README.md`.

The rules a pull request must keep:

- Precision of `violation` at or above **0.95**.
- Zero findings, of any tier, on correct-pattern pages you touch.
- Paste the before and after numbers into the pull request.

When an engine finds a real issue on a barrier page that isn't listed yet, add it to the page's expected file (only if a human auditor would log it) instead of suppressing the finding.

## The external suite

Seeded fixtures prove a check works; they can't show how Clear A11Y does on barriers we didn't design. `fixtures/external/` holds test pages written by others (the GDS accessibility tool audit, the W3C Before and After Demonstration and the W3C ACT Rules test cases), each with its license file and a `SOURCE.md`. Their expected findings are built from each source's own published list by `node fixtures/scripts/external-expected.mjs`, never from Clear A11Y output.

```sh
pnpm nx run bench:run -- --suite=external                    # -> bench-results/external/latest.md
pnpm nx run bench:run -- --suite=external --sources=act-rules
```

Two rules: don't edit vendored pages, and don't tune an engine to them. When the external run shows a miss you want to fix, write a seeded fixture for the barrier, fix the engine against that, then re-run both suites. The results and the gap report are on [External baseline and gap report](/concepts/benchmark-external/); the method is [ADR 0024](/architecture/adr/0024-external-benchmark/).

To score Clear A11Y against your own team's audit instead, see [Score against your own audit](/guides/audit-import/).
