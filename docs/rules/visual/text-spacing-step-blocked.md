---
id: visual/text-spacing-step-blocked
title: Recorded flow step fails only with text spacing applied
engine: runner
wcag: [1.4.12]
tier: likely
---

# Recorded flow step fails only with text spacing applied

**Rule:** `visual/text-spacing-step-blocked` · **WCAG:** 1.4.12 · **Tier:** `likely` · **Engine:** `runner` (a recorded flow replayed with engine-visual's text spacing style sheet, joined by the runner)

## What it catches

A step of a [recorded flow](../../flows.md) that works with the page's own styles but fails when the WCAG text spacing is applied: line height 1.5, letter spacing 0.12em, word spacing 0.16em and 2em after paragraphs. The step's control is still on the page, but the spacing makes it unusable:

- **covered**: another element is drawn over its centre, so a click lands on that element;
- **out-of-view**: it is outside the window, and scrolling the window doesn't bring it into view;
- **hidden**: it is no longer shown;
- **clipped**: it is pushed outside a box that hides its overflow;
- **never-visible**: a `waitFor` step waits for content that is on the page but never shows.

A common cause is a note or label positioned over a panel, with the button placed at a fixed distance below it:

```html
<div class="panel" style="position: relative">
  <p id="permit-note" style="position: absolute; top: 12px; line-height: 1; background: #fff">
    Your permit<br />runs for a year<br />from the day<br />you renew it<br />online
  </p>
  <!-- Placed below the note's five lines at a line height of 1. -->
  <a id="continue" href="review.html" style="display: inline-block; margin-top: 5.75em">Continue</a>
</div>
```

With a line height of 1.5 the note grows by 2.5em and covers the link. A person with a text spacing extension can't press "Continue", so they never reach the next page. [`visual/text-spacing-control-lost`](text-spacing-control-lost.md) finds controls like this on a page that is scanned. This rule finds them on the pages a journey passes through on the way to a scanned step, which nothing else checks.

## Who it affects

People with dyslexia, low vision and some cognitive disabilities read more easily with more space between lines, letters and words. They set it once, in a user style sheet or a browser extension, and it applies to every page of a journey. When one step of a sign-up, a renewal or a checkout stops working with that spacing, they can't finish the task at all, however well the later pages work.

## WCAG and tier

[1.4.12 Text Spacing](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html) asks that no content or functionality is lost when people set these four spacing values. A step that can't be completed is lost functionality.

The tier is `likely`, never `violation`. The check runs a control replay without the spacing and reports only when the control completes the step, which rules out a flow that is out of date. It can't rule out every other cause: a page that is slower on one replay, or a server that answers a second sign-in differently.

## How it's detected

It runs once per flow and viewport, at the flow's last `scan` step that gets replays ([ADR 0035, Amendment 6](../../adr/0035-recorded-flow-format.md)):

1. It replays the flow from its start up to that step in a fresh browser context, with the WCAG spacing added to every page and frame the context loads, before the journey starts. It is the style sheet engine-visual uses for its own text spacing checks. The steps run exactly as on any replay: the same targets, values, waits and timeouts.
2. If every step completes, nothing was lost on the way, and there is no finding.
3. If a step fails, nothing more is pressed or typed on that replay. The check finds the step's target on the page and measures it: whether it is shown, whether its centre is outside a box that hides its overflow, whether the window can be scrolled to it, and which element `elementFromPoint` finds at its centre (as [`visual/text-spacing-control-lost`](text-spacing-control-lost.md) does). Then it closes that replay.
4. One more replay runs without the spacing (the control), up to and including the failed step. Before the step acts, the check reads the element it acts on: its selector, role and name.
5. It reports only when the control completes the step at the same address, and the spacing replay failed it with the target found but not usable. A target that wasn't found (or matched several elements), another origin or address, time running out, or a control that fails too gives no finding: the rule is listed as `incomplete` for the step in `incompletePages`, or `cap` when no replay was left for the control. So does a click the replay's safety check declined (another control inside the target, a shadow tree, a hover change, or a point that isn't on the element the flow's own run clicked). That might be the spacing, or only the check declining to act, so the step counts as not checked and the reason goes in the step's replay failures. Both replays click the same element inside the target that the flow's own run clicked.

Clicks go only to a point the browser's own hit test puts on the target itself, with no `force` and no trial click. A point on the element covering the target is refused. So is a point on another control inside the target, such as a "Delete" icon in a clickable card that the spacing moved under the point. The spacing can make a step fail, but it never makes the step press a different control. The step stops with no finding in that case, because the target isn't covered. Both replays keep every guard of a replay of a flow step: allowed origins, a fresh context closed as soon as the check is done, the request guard once the journey ends, the flow's abort signal and deadline, and the redaction of everything reported.

### Cost and options

It takes one replay, and one more when a step fails, from the `scan` step's limit (`flows.maxReplaysPerScan`) and replay budget. It comes last in replay order, after the engines and the runner's other joined checks, and never gets a replay at the default limit of 3. Each replay repeats the journey and any sign-in, so raise the limit only for a test account. Until it runs, the step lists `text-spacing-journey` in `enginesNotRun` and the rule as `incomplete`, so a diff or a retest doesn't count an earlier finding as fixed.

It runs when engine-visual runs. Turn it off with `"visual": { "textSpacing": false }`, which also turns off engine-visual's own text spacing checks.

It doesn't see steps after a commit-like step (no replays are made past one by default), flows with `"restore": "none"`, or barriers that don't stop the step (text cut off on a step that still works, which the `scan` steps' own checks cover).

## Evidence

`page.url` is the address where the step failed. `page.state` is `<flow id>/<label of the next scan step>>text-spacing#step-<n>`, for example `permit/review>text-spacing#step-6`, so the finding keeps its id while the flow keeps its id, labels and step order. The target is the step's element as the control replay found it.

`evidence.data` has the `flow` id, the `step` number, the `action` (the step in words with its placeholders, for example `click link "Continue"`; literal typed text is shown as `(typed text)`), the `reason` (`covered`, `out-of-view`, `hidden`, `clipped` or `never-visible`) and, for `covered`, `coveredBy`: the selector of the element found at the target's centre. No screenshot is taken, and the browser's own error message is never stored, because it can quote page markup that holds typed values.

## Examples

- Barrier (a Continue link covered by a positioned note on the way to the scan step): [`fixtures/site/flow/permit-details.html`](../../../fixtures/site/flow/permit-details.html), replayed by [`fixtures/flows/permit-renewal.flow.json`](../../../fixtures/flows/permit-renewal.flow.json)
- Correct pattern: [`fixtures/site/flow/permit-details-ok.html`](../../../fixtures/site/flow/permit-details-ok.html), replayed by [`fixtures/flows/permit-renewal-ok.flow.json`](../../../fixtures/flows/permit-renewal-ok.flow.json)

## How to fix

Let the boxes along the journey grow with their text:

- Keep controls in the normal flow instead of placing them at fixed offsets under text that can grow. If something must be positioned, size its offsets in `em` from content that grows with it, or use CSS grid.
- Use `min-height` instead of `height` on boxes that hold controls, and avoid `overflow: hidden` on boxes with a fixed size.
- Don't hide controls with a script that measures the layout once at load.

```html
<div class="panel">
  <p id="permit-note" style="margin: 0 0 4px; line-height: 1">
    Your permit<br />runs for a year<br />from the day<br />you renew it<br />online
  </p>
  <a id="continue" href="review.html">Continue</a>
</div>
```

Then walk the journey again with a text spacing bookmarklet or extension, and check every step still works.

## Related

- [`visual/text-spacing-control-lost`](text-spacing-control-lost.md): the same loss on a page that is scanned.
- [`visual/text-spacing-clipped`](text-spacing-clipped.md): text cut off or overlapping with the spacing.
- [Recorded flows](../../flows.md#text-spacing-along-the-journey): how the journey check runs and what it costs.
