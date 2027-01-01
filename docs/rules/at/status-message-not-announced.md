---
id: at/status-message-not-announced
title: Status message not announced
engine: engine-at
wcag: [4.1.3]
tier: likely
---

# Status message not announced

**Rule:** `at/status-message-not-announced` · **WCAG:** 4.1.3 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A short message that appears after pressing a button, typing into a search or counted field, or changing a select or checkbox ("Added to cart", "12 results", "Sorted by price", "You have 180 characters left") without being announced. The engine reloads the page with an announcement recorder installed before the page's own scripts (`page.addInitScript`). The recorder is a `MutationObserver` that knows which elements are live regions (`aria-live`, `role="status|alert|log"`, `<output>`). The engine then presses each plain button, and (in a second probe) types `abc` into search and filter fields, fields with a `maxlength` and number fields, chooses another option in selects, and ticks checkboxes and radios. It never presses a button, or changes a field, whose name says it may delete, remove, pay, buy, order, send, submit or log out and the like (`isSafeToProbe`). After each action it compares:

- what became visible: new text, or an element that was hidden and is now shown;
- what came and went before the probe ended (a toast removed after a second), seen by the same watcher that finds [messages that disappear too quickly](message-disappears-too-quickly.md);
- what a screen reader would have been told: changes inside live regions that already existed;
- where focus went.

Candidates are short, human-readable text (up to 200 characters with at least one letter or digit, no links or controls, not in a dialog or menu) that newly appeared and doesn't have focus. After typing or a change, only text that reads like a status message counts: it has a number, or a word such as "results", "found", "sorted" or "updated". Content revealed by a disclosure (`aria-expanded`, `aria-controls`, or a second press that hides it again) is not a status message. That holds after a change too: content a checkbox, radio button or select reveals inside the element it names with `aria-controls` (a size chart with numbers in it) is a section the user opened, and everything a field with `aria-expanded` shows is left alone. Text that changes inside that element (a result count rewritten in a results list the field controls) and messages shown anywhere else are still checked.

Nor is the control's own description. A hint that shows while its button has focus, and that the button points to with `aria-describedby` (or carries as `aria-description`), is read by a screen reader together with the button, so it counts as announced. The recorder notes the description of the control acted on, and of the element focused afterwards when that is another one, using only the text the `aria-describedby` element held before the action: a character count written into a described element while the user types is not read again, so it is still checked. A message of one or two words must be the whole description. Being a description doesn't make the action's other messages count as announced.

Each candidate is then matched with what a screen reader heard. It counts as announced when at least half its words (leaving out words like "the" and "your") are in an announcement, or the other way round, so a reworded announcement ("Blue shirt added to your basket" for "Added to basket") is fine. What was heard leaves out live regions that were hidden (`display: none`, `visibility: hidden`, `hidden`, `aria-hidden="true"`) when they changed, and takes only the changed part of a region that isn't atomic. The finding's `evidence.data.reason` says why it was reported:

- `nothing-announced`: nothing at all was heard.
- `other-announced`: something was heard, but it doesn't say this message ("Basket updated" for "Saved to your favourites list"). A bare count or single word is left alone in this case, since it may be a detail of what was said, and once any message from the action was announced, the others are taken as details too. The same goes when what was heard speaks about the control itself: "Removed report.html" after pressing "Remove report.html", or "Saved: Skipped. Next question." after pressing "Skip" (at least half the words of the control's name, compared without endings such as "-ed" and "-s"). That is the action's own feedback, often from a visually hidden status region, and a count in a heading or the next question that appears with it is a detail of it.
- `hidden-region`: the message went into a live region that was hidden, so it was never spoken.

Messages can come late. After the DOM settles (250 ms of quiet, 1.5 s at most), the probe keeps listening for up to 3 s (`at.lateMessageMs`, 6 s per page at most: `at.lateBudgetMs`) while a timer the action started is due to fire, so a debounced search count or a toast shown after a slow save is caught. The finding says when the message appeared, and for a message that went away, when it went (`evidence.data.shownAtMs`, `hiddenAtMs`).

"Newly appeared" means the text on screen is different from before the press. Frameworks such as Preact and React rewrite text nodes on every render, often with the same value (`0` becomes `0`, an empty message stays empty). The recorder compares each changed element's text (or, for an element created during the press, its nearest existing ancestor's text) with what it showed before, and ignores the change when nothing visible changed.

## Who it affects

Screen reader users press "Add to cart" and hear nothing. They press it again, or leave thinking it failed. They type into a search box and don't learn that nothing matched, or fill in a text box without knowing they have run out of room.

## Tier

`likely`: the observation is deterministic, but whether a given piece of text is a status message in the sense of [Understanding 4.1.3 Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) needs a little judgment (some new text is just content).

With the opt-in real screen reader (`"at": { "guidepup": true }`: VoiceOver on macOS or NVDA on Windows, see the [engine-at README](../../../packages/engines/at/README.md#real-screen-reader-guidepup-opt-in)), the engine loads the page again, moves the reader's focus to the button that showed the message, presses it and listens. If the reader says nothing of the message, the finding's confidence goes up (`confirmedBy`); if it reads the message after all, that is recorded as `contradictedBy`. Either way, what the reader said is added to the evidence as a line that names the reader. A contradiction turns the finding into a `needs-review` question that quotes the reader, because a person should listen before acting on it; nothing the reader says raises the tier, since a real reader's phrasing varies by version and settings (ADR 0015, Amendment 1).

## How to fix

Render an empty live region with the page and write messages into it:

```html
<div id="cart-status" role="status"></div>
<script>
  addToCart.addEventListener('click', () => {
    document.getElementById('cart-status').textContent = 'Added to cart. 1 item in your cart.';
  });
</script>
```

Use `role="alert"` only for urgent, time-sensitive messages.

## Examples

- Barrier: [`fixtures/site/at/status-message-not-announced.html`](../../../fixtures/site/at/status-message-not-announced.html) (revealed with `hidden`) and [`fixtures/site/at/status-message.html`](../../../fixtures/site/at/status-message.html) (text written into a plain `div`)
- Correct pattern: [`fixtures/site/at/status-message-not-announced-ok.html`](../../../fixtures/site/at/status-message-not-announced-ok.html) and [`fixtures/site/at/ok.html`](../../../fixtures/site/at/ok.html)
- Correct pattern (re-render churn, nothing new on screen): [`fixtures/site/at/status-rerender-ok.html`](../../../fixtures/site/at/status-rerender-ok.html)
- Typing and changes (search count, sort order, filter count, characters left): [`fixtures/site/at/status-message-triggers.html`](../../../fixtures/site/at/status-message-triggers.html), correct pattern [`fixtures/site/at/status-message-triggers-ok.html`](../../../fixtures/site/at/status-message-triggers-ok.html)
- Late and vanishing messages (a save confirmed after 2 s, a toast removed after 1.2 s, "Loading…" then "3 more walks loaded"): [`fixtures/site/at/status-message-late.html`](../../../fixtures/site/at/status-message-late.html), correct pattern [`fixtures/site/at/status-message-late-ok.html`](../../../fixtures/site/at/status-message-late-ok.html)
- One page per technique in Understanding 4.1.3: an error not in `role="alert"` (ARIA19), entries added to a block that isn't `role="log"` (ARIA23), and a count in an `aria-live="off"` region (F103): [`fixtures/site/at/status-message-techniques.html`](../../../fixtures/site/at/status-message-techniques.html), correct pattern [`fixtures/site/at/status-message-techniques-ok.html`](../../../fixtures/site/at/status-message-techniques-ok.html)
- Correct pattern (a checkbox, radio buttons and a select that reveal content with numbers in the element they name with `aria-controls`): [`fixtures/site/at/status-message-disclosure-ok.html`](../../../fixtures/site/at/status-message-disclosure-ok.html)
- Correct pattern (help text that is the focused button's own description, through `aria-describedby` and `aria-description`): [`fixtures/site/at/status-message-described-ok.html`](../../../fixtures/site/at/status-message-described-ok.html)
- An unrelated announcement and a hidden status region: [`fixtures/site/at/status-message-unmatched.html`](../../../fixtures/site/at/status-message-unmatched.html), correct pattern (a reworded, visually hidden announcement, and an announcement about the button pressed with a tally that changes next to it) [`fixtures/site/at/status-message-unmatched-ok.html`](../../../fixtures/site/at/status-message-unmatched-ok.html)

## In your own Playwright tests

The probes never sign in, submit real forms or check out. Your tests do: wrap an action in [`a11y.status()`](../../playwright.md#status-messages-after-an-action) from `@clear-a11y/playwright` and the same recorder and the same matching run around it, on the test's own page, so a "Message sent" or "Order placed" confirmation the probes can't reach is checked too. Findings carry the same rule id and tier.

## Not covered yet

Successful submits the scan itself would have to make ("Message sent": the probes never trigger them on purpose; a Playwright test can, see above), and real screen reader confirmation of messages shown by typing or a change (only messages a button press shows are pressed again). Messages that no action starts (an autosave note, a session warning a timer shows) are [`at/timed-message-not-announced`](timed-message-not-announced.md). Whether a message that was announced has the right urgency is a separate question: [`at/status-message-politeness`](status-message-politeness.md). See [#204](https://github.com/greenpioneersolutions/clear-a11y/issues/204).
