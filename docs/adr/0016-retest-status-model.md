# ADR 0016: Retest against a previous report

- Status: Accepted
- Date: 2026-12-04

## Context

Auditors spend a lot of time on retests. An audit logs "this `div` acts like a button but is not keyboard accessible; make it a `<button>`", and weeks later someone checks every item again by hand. Clear A11Y already gives every finding a stable id (a hash of rule, selector, URL, state and viewport), but the id alone can't tell whether something was fixed:

- An element can change its selector when it is fixed (`div#save` becomes `button.save`), so the old id disappears even though the issue is only half fixed.
- A rule can stop firing without the fix being right. `keyboard/click-not-focusable` goes quiet as soon as the element has `tabindex="0"`, even if Enter and Space still do nothing.
- A fix can trade one issue for another on the same element (focusable, but no role).
- Some findings can't be re-checked: the page is down, the state can't be reopened, the engine or AI judge did not run, or a tester logged the issue by hand.

Constraints: no database and no required service (AGENTS.md principle 5), no AI needed (principle 1), the Finding schema is a public API, and engines never import each other (ADR 0001).

## Decision

### The previous report is the input

`clear-a11y retest <report.json>` (and `scan --previous <report.json>`, and the MCP `retest` tool) reads a previous canonical report and, optionally, a guided-review export whose `manual` findings are retested too. Nothing is stored between runs. The new report is a normal `ScanResult` with one optional block added:

```ts
interface ScanResult {
  // ...unchanged fields
  retest?: {
    previous: {
      file: string; // file name only, never an absolute path
      startedAt: string;
      finishedAt?: string;
      tool: { name: string; version: string };
      findings: number;
      review?: string; // file name of the review export
      manualFindings?: number;
    };
    counts: Record<RetestStatus, number>;
    items: RetestItem[]; // one per previous finding
    newFindingIds: string[]; // findings in this report that were not in the previous one
  };
}

interface RetestItem {
  previous: Finding; // copied unchanged, so the report stands on its own
  status: RetestStatus;
  locatedBy: 'selector' | 'source' | 'role-name' | 'text' | 'none';
  currentSelector?: string;
  currentFindingIds: string[]; // the same issue (still-open) or the different one (changed)
  checks: FixCheck[]; // { id, label, passed: true | false | null, detail? }
  note: string;
  question?: string; // element-removed and not-verifiable
  manual?: boolean;
}
```

Because each report records the one it was compared against, a chain of retests is traceable without a database. The `Finding` schema does not change.

### Six statuses

| Status                 | Meaning                                                                                                                                                        | Counts as fixed |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `resolved`             | The rule no longer fires and the checks for the recommended fix pass.                                                                                          | yes             |
| `resolved-differently` | The issue is gone, but not the way the report recommended (the note says what differs).                                                                        | yes             |
| `still-open`           | The same rule fires on the element again, or the fix checks show the problem is still there.                                                                   | no              |
| `changed`              | The rule no longer fires, but a different rule now fires on that element.                                                                                      | no              |
| `element-removed`      | The element can't be found. A yes/no question asks whether that was intended.                                                                                  | needs a person  |
| `not-verifiable`       | Page, viewport or state unreachable, the engine did not run, a fix check could not decide, or a manual finding with no automated rule. Asks a yes/no question. | needs a person  |

The decision is a pure function in `@clear-a11y/core` (`decideRetestStatus`), with this precedence: anything that can't be re-checked is `not-verifiable` (never "fixed by default"); the same rule firing again is always `still-open`; an element that can't be found is `element-removed`; a new rule on the element is `changed`; then the fix checks decide between `still-open`, `not-verifiable`, `resolved-differently` and `resolved`. An engine that ran but failed on the finding's page view, or ran out of its time budget there (`incompletePages`, ADR 0026), counts as not run for that finding, so the finding is `not-verifiable` and the note says the engine failed or did not finish on that page (#54). The same holds when a count or read cap left items of the finding's rule unchecked there (`cap`) or the engine had another gap there (`incomplete`): the note says the engine "stopped at its cap on this page in this retest, so this finding may not have been checked" or "did not finish on this page" (wording updated in #81). Whether an error or entry covers the finding is decided by core's `stopCoversFinding` (ADR 0026, #64): the same page view (an engine-states entry on `default` covers every state of it), the same engine or opt-in family (an `ai-judges` error covers an `ai-alt-text` finding), and the same rule id when the entry has one.

### Finding the element again

The runner (`@clear-a11y/runner`, `retest()`) re-opens exactly the previous page views and states. Relocation runs as a read-only engine inside the scan, so it sees every state the scan opens, and tries in order:

1. the old selector, trusted only when it is an `#id` or the element still carries the old accessible name (positional paths can point at a different element after an edit);
2. the source file and line, through the source-location attributes repo scans already read;
3. role plus accessible name;
4. the accessible name or text, innermost unique match.

Repo reports are re-linted: source findings match by rule and file, one to one, nearest line first, within 20 lines (code added above a finding moves it). Runtime pages of a repo scan (Storybook stories, the dev server) are closed after the scan, so their elements are matched only through the new findings.

### Fix checks

A `FixVerifier` per rule proves the recommended fix once the rule is quiet. The first one is `keyboard/click-not-focusable`: the element must be reachable with Tab, expose a control role, and activate with Enter and Space (Space is not expected of links), observed as a click event, a DOM change, a navigation or a dialog. A native control is the recommended fix (`resolved`); a working `tabindex` + `role` + key handlers is `resolved-differently`; a check that fails is `still-open`; if neither clicking nor the keys has any visible effect, the check is undecided and the item is `not-verifiable`. Rules without a verifier are `resolved` when they no longer fire, and the note says that no extra checks exist.

### Report formats

JSON carries the `retest` block. HTML gets a "Since your last report" section at the top (counts with check marks, every previous finding with what happened, links to the current findings, and the new findings). Text and the Markdown job summary get the same counts. SARIF results get `baselineState` (`new`, `unchanged`, `updated` for a relocated still-open issue) and the run gets the retest summary in `properties.retest`.

## Consequences

- Retests need no AI, no service and no database, and work in CI from the last report artifact.
- `ScanResult` gains an optional field. Older readers ignore it; reports without it are unchanged. This is a report format change and is called out in the changelog.
- AI and persona findings are `not-verifiable` unless a provider (or the persona tasks) is configured for the retest, because the engine that found them did not run.
- Each verifier is more code to maintain. New verifiers are added per rule as the recommended fixes are made checkable; until then a rule's retest is "no longer fires".
- The verifier's activation check (Enter and Space on a `role="button"`) is a detection a keyboard rule could also run on every page. Promoting it is a follow-up.
- A run-diff by finding id (new, fixed, recurring) is being built separately (ADR 0006, not yet merged). It answers "what changed between two scans"; retest answers "was each recommended fix made". When it lands, `newFindingIds` should come from it.

## Alternatives considered

- **Diff by finding id only.** Cheap, but a relocated element looks fixed, a half fix looks fixed, and a moved repo finding looks new. Rejected as the status model, kept as the fallback for elements that can't be looked up.
- **A database of findings over time.** Gives history, but needs storage and a service for every user. Rejected: the report is already the record, and chaining reports gives history.
- **Store the recommended fix as structured data on each Finding.** Would let verifiers read "what was recommended" from the report. Rejected for now: it changes the public Finding schema, and the rule id already determines the recommended fix.
- **Default unreachable items to resolved.** Rejected: an item that was not re-checked is never reported as fixed.
