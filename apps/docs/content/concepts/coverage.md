---
title: How coverage is measured
description: The benchmark behind Clear A11Y's numbers - method, matching rule, precision and recall, today's results and their limits.
---

Clear A11Y's goal is to find **80% or more of what a human accessibility audit finds**. A goal like that is only worth something if it is measured, the method is public and anyone can reproduce it. This page explains the method and shows the latest results, generated from `bench-results/latest.json` every time this site is built.

## Read this first: what the numbers mean today

There are two benchmarks, and they are never mixed:

- **Seeded fixtures that we wrote ourselves**: small pages, each with known barriers, built alongside the engines that detect them. They prove that each check works and keep it from regressing. A high recall here shows the engines catch the barriers we designed.
- **An external baseline**: test pages written by others (the GDS accessibility tool audit, the W3C Before and After Demonstration and the W3C ACT Rules test cases), scored against each source's own published issue list. This is the more honest number, and it is lower. See [External baseline and gap report](/concepts/benchmark-external/) for what it misses.

Neither is a measurement against real human audits of real sites, and neither means Clear A11Y finds that share of the barriers on your site. To measure that for your own site, [score Clear A11Y against your own audit](/guides/audit-import/).

## The method

1. **Fixtures.** `fixtures/site/` holds small web pages. A barrier page contains one or more seeded barriers, such as a focus order that jumps backward or an error message that isn't announced. A correct-pattern page shows the accessible way to build the same thing and must produce **no findings at all**.
2. **Expected findings.** For every page, `fixtures/expected/` lists what a human auditor would log: the WCAG success criterion, the element (CSS selector, with accepted alternatives), the engine layer we expect to catch it, and a description.
3. **Scan.** The benchmark scans every page with every deterministic engine, the same way `clear-a11y scan` does. AI judges are off (the provider is `none`), so the numbers need no API key and are reproducible offline.
4. **Match.** A finding matches an expected issue when it is on the same page, shares a WCAG success criterion and its selector matches one of the accepted selectors.
5. **Score.**
   - **Recall** = matched expected issues ÷ expected issues, counting findings of **any tier**. It is reported overall, by WCAG success criterion and by engine layer, so we know which layer earned what.
   - **Recall by success criterion** counts an issue that lists several criteria under each of them, and as matched under a criterion only when a matching finding cites that criterion. A tooltip that fails both 2.1.1 and 1.4.13, found by a 1.4.13 finding, counts as found for 1.4.13 and missed for 2.1.1. Overall recall and recall by layer count each issue once, so the criterion rows can add up to more than the total.
   - **Precision of `violation`** = `violation` findings that match an expected issue ÷ all `violation` findings. Only `violation`s can fail CI, so they must be right: precision must stay at or above **0.95**.
   - **Noise** = findings of any tier on correct-pattern pages. It should be zero; every item erodes trust.
6. **Reported, not gated.** These numbers are published with every run but no threshold fails CI on them yet:
   - **Precision of `likely` and `needs-review`** = findings of that tier that match an expected issue ÷ all findings of that tier, counted the same way as `violation` precision, overall and by success criterion. It is a lower bound: a finding that matches no expected issue may still be a real barrier that the page's expected list doesn't name yet.
   - **Review questions per page** = `needs-review` findings per scanned page, the mean and the most on one page. Each one is a yes/no question a person has to answer, so fewer is better as long as recall holds.
   - **Recall by kind** splits a success criterion's recall by the kind of barrier its expected issues are tagged with: for 4.1.3 Status Messages, the action that shows the message (a button press, a form submit, typing, changing a select or checkbox, loading, a timer); for 1.3.5 Identify Input Purpose, what is wrong with the `autocomplete` token (missing, turned off, the wrong purpose, contradicting tokens, invalid); for 4.1.2 Name, Role, Value, which part a screen reader gets wrong (the name, the role, a state such as expanded or checked, or a value such as a slider's position). It shows which kinds we find and which we miss.
   - **4.1.2 by kind, against axe-core** takes every issue that lists 4.1.2, including those that list it after another criterion, and shows for each of name, role, state and value how many Clear A11Y found and how many the axe-core rules found in the same run. It shows where checking more than axe-core does pays off: states and values, and controls with no role.
   - **1.3.2 by technique** splits 1.3.2 Meaningful Sequence by the failure or technique in the W3C Understanding document each issue is about: F1 (content moved with CSS), F32, F33 and F34 (spaces used to lay out text), F49 (layout tables), and H34 and H56 (mixed-direction text), with the same two columns.
   - **Target-size disagreements** is a separate list, not a score: the targets where axe-core's `target-size` rule and Clear A11Y's own target-size check disagree, written next to the results for a person to judge.
   - **Objective and subjective rules** splits the W3C ACT external results into rules a tool can decide and rules whose outcome needs human judgment (descriptive text, decorative images, media alternatives), with recall and precision for each.
   - **Instance recall** counts only expected issues that name the failing element, so a page with five low-contrast paragraphs counts five times. **Recall by issue type** counts each page and success criterion once, found when any of its issues was found. Comparing the two shows whether recall hides missed instances.

The repo layer (source scanning) is scored separately on sample repositories in `fixtures/repos/`, matched by file and line instead of selector.

## Reproduce it

```sh
pnpm install
pnpm exec playwright install chromium
pnpm nx run bench:run
```

The results are written to `bench-results/latest.json` and `latest.md`. A run takes a few minutes and needs no network access. To score your own pages, use `clear-a11y bench --site <dir> --expected <dir>` (see the [CLI reference](/reference/cli/#clear-a11y-bench)).

## Latest results (seeded fixtures)

{{benchmark}}

## External baseline

Pages we did not write, scored the same way with three differences: the expected findings come from each source's own list; issues match on page and success criterion (`*` selector), because the sources hold one barrier per page or report per criterion; and findings on criteria a source did not evaluate are counted as "outside the source's scope", not as false positives. Reproduce it with `pnpm nx run bench:run -- --suite=external`. The method is [ADR 0024](/architecture/adr/0024-external-benchmark/).

{{external-benchmark}}

## What's next

- **Real audits.** Score against sanitized findings of real human audits. Teams can already do this privately with [`clear-a11y bench import-audit`](/guides/audit-import/); a published, shareable audit set is the next step.
- **Close the external gaps.** Each miss in the [gap report](/concepts/benchmark-external/) becomes a seeded fixture first, so the fix is proven on our pages and then re-measured on theirs.
- **Wider WCAG coverage.** Add fixtures across all WCAG 2.2 A and AA success criteria, including the ones no rule checks yet.
- **AI judges.** Measure the judges with real models (they need an API key or a local model, so they are not part of the offline benchmark). `bench:run -- --ai=mock` runs the AI layer offline with the mock provider and synthetic recorded answers: it checks candidate selection, mapping and prompt-injection hardening, not model quality, and its report says so.

If Clear A11Y misses a barrier on your site, or reports one that isn't there, please [open an issue with a minimal HTML reproduction](/contributing/#reporting-false-positives-and-missed-issues). It becomes a fixture, so the fix is measured and can't quietly regress.
