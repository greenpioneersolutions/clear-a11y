---
id: at/status-message-politeness
title: Status message announced with the wrong urgency
engine: engine-at
wcag: [4.1.3]
tier: needs-review
---

# Status message announced with the wrong urgency

**Rule:** `at/status-message-politeness` · **WCAG:** 4.1.3 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A status message that is announced, but with an urgency that may not fit it:

- A routine message (a confirmation, a result count, progress) written into `role="alert"` or `aria-live="assertive"`:

  ```html
  <div role="alert"></div>
  <!-- after "Add to basket": -->
  <div role="alert">Ticket added to your basket</div>
  ```

  An assertive region cuts off whatever the screen reader is reading. [Understanding 4.1.3 Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) uses `role="status"` for messages like this ([ARIA22](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA22)) and keeps `role="alert"` for important, time-sensitive ones ([ARIA19](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA19)).

- A time-sensitive warning written into `role="status"` or `aria-live="polite"`: a time limit running out ("Your place in the queue expires in 1 minute"), a lost connection, or unsaved work about to be lost. A polite region waits until the screen reader has finished, which may be too late.

The engine reads what was announced after each press, typing, change and form submit (the same probes as [`at/status-message-not-announced`](status-message-not-announced.md), including messages that come up to 3 s late), and what the page's own timers announce after load with no action at all (the timer probe of [`at/timed-message-not-announced`](timed-message-not-announced.md): a "4 new results" notice, a session warning). A finding from a timer says so in its message and has `evidence.data.action` `"timer"`. For each live region that was rendered when it changed, it takes the text a screen reader would read and sorts it:

- **urgent** when it speaks of a time limit or loss: "expires", "timed out", "signed out", "connection lost", "you're offline", "unsaved changes", "will be lost";
- **routine** when it confirms or reports ("saved", "added", "copied", "sent", "results", "found", "showing", "sorted", "loading", "characters left") and has no word of failure or negation ("not", "could not", "failed", "error", "invalid", "required");
- **neither** otherwise. Errors fall here on purpose: an error that answers the user's own action ("Could not save", "Email is required") is fine in either kind of region, because nothing else is being read at that moment.

It asks about routine text said assertively and urgent text said politely, once per region.

## Who it affects

Screen reader users. An assertive "Saved" cuts off the sentence they were listening to, and they have to find their place again, many times a session. A polite warning that their time is running out may be spoken only after a long passage has been read, when the time is nearly gone.

## Tier

`needs-review`: politeness isn't spelled out in the success criterion. The message is announced either way, and whether it is urgent depends on the page and the moment. The question shows the message and how it was said, and asks whether it is urgent enough to interrupt (or whether it can wait). It never becomes a `violation`.

## How to fix

Put an empty region of each kind on the page when it loads, and write each message into the one that fits:

```html
<div id="status" role="status"></div>
<div id="alert" role="alert"></div>
<script>
  // Routine: waits for the screen reader to finish.
  document.getElementById('status').textContent = 'Ticket added to your basket';
  // Time-sensitive: spoken right away.
  document.getElementById('alert').textContent = 'Your place in the queue expires in 1 minute';
</script>
```

## Examples

- Barrier: [`fixtures/site/at/status-message-politeness.html`](../../../fixtures/site/at/status-message-politeness.html)
- Correct pattern: [`fixtures/site/at/status-message-politeness-ok.html`](../../../fixtures/site/at/status-message-politeness-ok.html)

- Timer messages: [`fixtures/site/at/timed-message-not-announced.html`](../../../fixtures/site/at/timed-message-not-announced.html) (a routine "4 new results for your saved search" in `role="alert"`, and "Connection lost. Trying to reconnect" in `role="status"`, each written by a timer after load), correct pattern [`fixtures/site/at/timed-message-not-announced-ok.html`](../../../fixtures/site/at/timed-message-not-announced-ok.html)

## Not covered yet

Timers that fire later than `at.timedMessageMs` after load (2 s by default), and messages written into a live region while the page is still loading, before the load event. See [#204](https://github.com/greenpioneersolutions/clear-a11y/issues/204) and [#562](https://github.com/greenpioneersolutions/clear-a11y/issues/562).
