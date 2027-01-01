---
id: at/error-not-announced
title: Form error not announced
engine: engine-at
wcag: [4.1.3]
tier: likely
---

# Form error not announced

**Rule:** `at/error-not-announced` · **WCAG:** 4.1.3 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

Error messages that appear after a failed submit without being announced. With the announcement recorder installed, the engine:

- in the default state, submits each form empty by pressing its submit button (forms whose browser validation blocks the submit are skipped, because browsers announce their own messages; forms the page doesn't handle are stopped before they navigate);
- in a `form-invalid` or `form-empty` state from the state explorer, replays the state (`stateMeta.replay`) with the recorder watching.

It reports when error text appeared outside live regions, nothing was announced, and focus did not move: it stayed on the submit button or the page, rather than going to a field, an error summary or the message. Each error message is its own finding, on the message element (up to 5 per submit), the way [`at/status-message-not-announced`](status-message-not-announced.md) reports each status message: two fields that both say "Required" are two findings. The finding names its message and says how many appeared with it; `evidence.data.text` is its text and `evidence.data.errors` lists them all. Evidence `announcement` holds the recorded queue, or "nothing announced".

When anything at all was announced after the submit, nothing is reported: an error summary in a live region tells the user the form was rejected, and the field errors are details of it.

## Who it affects

Screen reader users press "Create account" and hear nothing. They don't know the form was rejected, or which fields to fix.

## Tier

`likely`: the recording is deterministic, but a page can tell users about errors in ways the recorder can't see (for example, a new page title). See [Understanding 4.1.3 Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) and [technique ARIA19](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA19).

With the opt-in real screen reader (`"at": { "guidepup": true }`: VoiceOver on macOS or NVDA on Windows, see the [engine-at README](../../../packages/engines/at/README.md#real-screen-reader-guidepup-opt-in)), the engine loads the page again, moves the reader's focus to the submit button, presses it and listens. If the reader says nothing of the error, the finding's confidence goes up (`confirmedBy`); if it reads the error after all, that is recorded as `contradictedBy`. Either way, what the reader said is added to the evidence as a line that names the reader. A contradiction turns the finding into a `needs-review` question that quotes the reader, because a person should listen before acting on it; nothing the reader says raises the tier, since a real reader's phrasing varies by version and settings (ADR 0015, Amendment 1, proposed).

## How to fix

After a failed submit, do one of these:

- move focus to an error summary (`tabindex="-1"`) that lists the problems;
- move focus to the first invalid field, with its error linked through `aria-describedby`;
- write a short summary into a `role="alert"` or `role="status"` region that is in the page from load.

```html
<div id="error-summary" role="status"></div>
```

## Examples

- Barrier: [`fixtures/site/at/error-not-announced.html`](../../../fixtures/site/at/error-not-announced.html) and [`fixtures/site/states/form-errors.html`](../../../fixtures/site/states/form-errors.html)
- Barrier, one finding per message (a newsletter form and a details form whose messages appear under their fields): [`fixtures/site/states/error-not-associated.html`](../../../fixtures/site/states/error-not-associated.html) and [`fixtures/site/states/valid-color-only.html`](../../../fixtures/site/states/valid-color-only.html)
- Correct pattern: [`fixtures/site/at/error-not-announced-ok.html`](../../../fixtures/site/at/error-not-announced-ok.html) and [`fixtures/site/states/ok.html`](../../../fixtures/site/states/ok.html)
