# Retest: check every fix against the last report

An audit report lists issues and how to fix them. Weeks later someone has to check every item again. `clear-a11y retest` does that check for you: it reads the previous report, re-opens the same pages, finds each element again and confirms whether it was fixed the way the report said. There is no database. The previous report is the input, and the new report says what was handled.

Retest needs no AI provider.

## Quick start

```sh
# 1. The first scan (keep report.json: it is the input for the retest)
clear-a11y scan https://staging.example.com/checkout --out audit-1

# 2. Fix the issues, then retest
clear-a11y retest audit-1/report.json --out audit-2 --format json,html
```

`audit-2/report.html` starts with a **Since your last report** section:

```text
SINCE YOUR LAST REPORT
  3 of 7 previous findings are fixed. Compared with report.json (scanned 2026-12-05T03:00:25.268Z by Clear A11Y 0.1.0).
  ✓ Resolved: 2
  ✓ Resolved differently: 1
  ✗ Still open: 2
  △ Changed: 1
  ? Element removed: 1
  ? Not verifiable: 0
  ✓ Resolved             static/label  #email
      static/label no longer fires. This rule has no extra fix checks.
  ✓ Resolved             keyboard/click-not-focusable  #save
      keyboard/click-not-focusable no longer fires and every fix check passed.
  ✓ Resolved differently keyboard/click-not-focusable  #wishlist
      Works with the keyboard, but through tabindex, role="button" and key handlers instead of a native control. A native <button> gets focus, the role and Enter/Space for free.
  ✗ Still open           keyboard/click-not-focusable  #notify
      keyboard/click-not-focusable no longer fires, but the fix checks show the problem is still there: enter activates it; space activates it; uses a native control (the recommended fix) failed.
  ✗ Still open           keyboard/click-not-focusable  #print
      keyboard/click-not-focusable still fires on this element.
  △ Changed              keyboard/click-not-focusable  #share
      keyboard/click-not-focusable no longer fires, but the element now has a different issue: at/role-missing.
  ? Element removed      keyboard/click-not-focusable  #promo
      The element could not be found by its selector, source location, role and name, or text.
      Question: The element is gone. Was it removed (or replaced) on purpose? (#promo on http://127.0.0.1:47614/wishlist.html)
  New since your last report: 1
```

This is the real output for the fixture pages [`fixtures/site/retest/before.html`](../fixtures/site/retest/before.html) and [`after.html`](../fixtures/site/retest/after.html).

## The statuses

| Status                   | What it means                                                                                                                                                             | Fixed?       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| ✓ `resolved`             | The rule no longer fires and the checks for the recommended fix pass.                                                                                                     | Yes          |
| ✓ `resolved-differently` | The issue is gone, but not the way the report recommended. The note says what differs.                                                                                    | Yes          |
| ✗ `still-open`           | The same issue is still there: the rule fires again, or the fix checks show it.                                                                                           | No           |
| △ `changed`              | The original issue is gone, but a different issue now exists on that element.                                                                                             | No           |
| ? `element-removed`      | The element can't be found. Answer the question: was it removed on purpose?                                                                                               | Ask a person |
| ? `not-verifiable`       | It could not be re-checked: the page or state did not open, the engine did not run, a fix check could not decide, or it is a manual finding. Answer the question by hand. | Ask a person |

A finding that was not re-checked is never reported as fixed.

## How it works

For each finding in the previous report, retest:

1. **Re-opens the same page, state and viewport.** Only the pages and viewports of the previous report are scanned. Crawling is off.
2. **Finds the element again.** It tries the old selector first, then the source file and line (repo findings, or [source attributes](repo-scanning.md) in the page), then role plus accessible name, then the element's text. The report records which one matched (`locatedBy`).
3. **Re-runs the rule**, plus the checks that prove the recommended fix. For a clickable `div` (`keyboard/click-not-focusable`) the fix checks are:
   - reachable with the Tab key,
   - exposes a control role, such as `button`,
   - Enter activates it,
   - Space activates it (not expected of links),
   - uses a native control (the recommended fix).

   A native `<button>` that passes is `resolved`. A `span` with `tabindex`, `role="button"` and working key handlers is `resolved-differently`. An element with `tabindex` and a role but no key handler is `still-open`, even though the rule itself is quiet. Rules without fix checks are `resolved` when they no longer fire.

4. **Assigns a status** and lists the findings in the new report that were not in the previous one.

   In a repo retest, a repo finding that the new scan folded into a runtime finding (a change of context that both the repo rule and the running app found, see [Changes of context: the handler line](repo-scanning.md#changes-of-context-the-handler-line)) is `still-open`, with the runtime finding as its current finding. That runtime finding is not counted as new. This also holds when the previous report was made without the runtime layer.

The new report records which report it was compared against (file name, scan date and tool version), so each retest can point at the one before it.

## Manual findings from a guided review

Pass a guided-review export with `--review` to retest the issues a tester logged by hand:

```sh
clear-a11y retest audit-1/report.json --review audit-1/review-session.json --out audit-2
```

A manual finding that names an automated rule (for example `keyboard/click-not-focusable`) is re-checked like any other finding. Any other manual finding becomes `not-verifiable` with the question "Is this fixed: ...?", so the tester answers it in the next review.

## Repo reports

A report from `clear-a11y scan ./my-app` is retested by linting the repo again. Source findings match by rule and file, nearest line first, so code added above a finding doesn't break the match. Pass `--repo <path>` when the repo has moved. Runtime findings (Storybook stories) are matched through the new findings on the same story.

## App reports

A report from a native app scan (`app://` pages) is retested by scanning the app again through Appium. Rebuild and reinstall the app first. A report doesn't record the deep links that opened its screens, so give them again:

```sh
clear-a11y scan app://com.example.shop --screen myapp://cart --screen myapp://settings --previous reports/report.json --out reports-2
```

`clear-a11y retest <report.json>` works too when your config file has the `native` section (its `screens`). The app id and platform default to the ones in the report. In the MCP server, `retest` on a `scan_app` scanId scans the same app and screens again.

Findings are matched by screen, state, snapshot (default, larger text, landscape) and element selector (`id=...` when the element has a developer id). The device may differ between the two scans; the platform may not. A finding is never called fixed when what found it was not checked again. It is `not-verifiable`, with the reason, when:

- its screen wasn't scanned again, or failed;
- the earlier scan ran on the other platform;
- its text size or orientation wasn't captured (`native.fontScales`, `native.orientation`);
- it needs the keyboard walk (`native.keyboard`) or Xcode's audit (`native.audit`) and they didn't run;
- it was on a screen reached by exploring, and that screen wasn't reached again.

An element that is no longer on the screen is `element-removed`. App retests run no extra fix checks: those are web-only, so `resolved` means the rule no longer fires on the element.

## Review the retest without answering twice

A retest report can be reviewed like any report: `clear-a11y review audit-2/report.json`. The `needs-review` questions you already answered in an earlier review of the same pages, about findings whose evidence has not changed, are filled in from that review and not asked again; questions whose evidence changed are asked again with your earlier verdict shown. A finding retest marks `resolved` or `resolved-differently` is not in the new report, so it drops out, and a carried verdict never changes a retest status. See [Answered before](review.md#answered-before-verdicts-carried-from-an-earlier-review).

## Scan and compare in one step

`scan --previous` scans the targets you give (with your config's viewports and crawling) and compares them with a previous report:

```sh
clear-a11y scan https://staging.example.com/checkout --previous audit-1/report.json --out audit-2
```

Findings on pages this scan did not cover are `not-verifiable`.

## In CI

Keep the last report as a build artifact and retest against it:

```sh
clear-a11y retest previous/report.json --out .clear-a11y --format json,sarif,html
```

- `--fail-on` works as in `scan`: it looks at the findings of the new report.
- SARIF results carry `baselineState` (`new`, `unchanged` or `updated`), which code scanning uses to show what is new.
- The Markdown job summary shows the retest counts and what still needs work.
- With [run analytics](self-hosting.md#run-analytics) configured, a retest sends one event, like a scan, with source `retest`. It also carries the status counts and the ids of the earlier findings it proved fixed (`resolved` or `resolved-differently`), so the server counts those findings as fixed even though a retest only re-checks part of the site.

## From a coding agent

The MCP server has a `retest` tool. After fixing code, the agent calls `retest { scanId }` with the scan it started from and gets a status per finding. Only `resolved` and `resolved-differently` count as fixed. See [Coding agents (MCP)](mcp.md).

## Limits

- AI and persona findings are `not-verifiable` unless the same provider or persona tasks are configured for the retest.
- A non-default state (an open menu or dialog) can only be re-checked if the state explorer opens it again.
- Fix checks exist for `keyboard/click-not-focusable` today. Other rules are checked by "the rule no longer fires".

The design is recorded in [ADR 0016](adr/0016-retest-status-model.md).
