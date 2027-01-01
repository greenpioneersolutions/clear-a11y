---
id: at/timed-message-not-announced
title: Status message started by a timer not announced
engine: engine-at
wcag: [4.1.3]
tier: likely
---

# Status message started by a timer not announced

**Rule:** `at/timed-message-not-announced` · **WCAG:** 4.1.3 · **Tier:** `likely` / `needs-review` · **Engine:** `engine-at`

## What it catches

A status message that the page shows on its own, with a timer, when nobody did anything, and that screen readers are never told about:

- an autosave note: "Draft saved at 10:42";
- a session warning: "Your session expires in 2 minutes";
- new items arriving: "3 new results", "2 new messages";
- the connection: "You are offline", "Reconnecting".

```html
<p id="draft-note"></p>
<script>
  // Every 30 s the draft is saved and the note updated, but the note is not a live region.
  setTimeout(() => {
    document.getElementById('draft-note').textContent = 'Draft saved at 10:42';
  }, 30_000);
</script>
```

[Understanding 4.1.3 Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) covers messages about results, progress, waiting states and errors, whatever starts them. [`at/status-message-not-announced`](status-message-not-announced.md) checks messages that follow a press, typing or a change. This rule checks the ones no action starts.

## How it's measured

The engine loads the page once more, in the default state, and does nothing. A small script installed before the page's own scripts (`installTimedMessageWatcher` in `src/lib/timed-messages.ts`) wraps `setTimeout` and `setInterval`, so it knows when the callback of one of the page's timers runs: a timeout of 100 ms or more, any interval of 100 ms or more, and any timer started inside one of those. From the load event until `at.timedMessageMs` later (2 s by default), it takes the changes each such callback made to the page, right after the callback returns, plus the changes made by the microtasks that follow it (where Preact, Vue and React render the state a timer set). So a change is credited to a timer only when the timer's own code made it. The page's first render, network responses and framework scheduling (0 ms timeouts) are not timers.

The probe waits only while one of the page's timers is due to fire inside that window. A page with no timer due costs one extra load and no wait.

For every element a timer changed, the engine notes its text, when it changed (ms after load), which timer changed it, and how many times. A change counts when the element is visible with text afterwards and its text changed, it was added, or it was hidden at load and the timer showed it. Changes inside live regions (`aria-live`, `role="status|alert|log"`, `<output>`) are what a screen reader hears, with the region's politeness.

A change is reported when all of these hold:

- it is outside any live region, not in a dialog, menu or tooltip, has no links or controls, and is not in a carousel, slideshow or ticker, a progress bar or a loading indicator ("Loading…", "Saving…");
- it is not structure: not a section, article, list or table, and it contains no heading, list, table, form or more than one paragraph. A story or an app part that renders on a timer after load (Storybook's preview does) is content, not a message;
- it is short (up to 150 characters and 20 words) and reads like a status message: it names a status (saved, synced, updated, expires, signed out, offline, reconnecting, new results, new messages, uploaded, complete, failed, error) or has a number. A number alone is enough only for an update: new text in an element that was already on the page, or one that was hidden and is shown. An element the timer added itself may be a first render, so it must name a status, as a toast "Draft saved" does;
- nothing a screen reader heard from a timer says it. The match is the same one [`at/status-message-not-announced`](status-message-not-announced.md) uses: at least half the words of one text (leaving out words like "the" and "your") are in the other, so the same words in a visually hidden `role="status"` region count as announced. A live region that was hidden (`display: none`) when it changed says nothing.

Something that keeps updating, like a clock, a countdown or a ticking count, is content that changes, not a status message. A change counts as continuous when a `setInterval` of 5 s or less made it, when a timer that starts itself again made it, or when the same text changed more than once in the window. Continuous changes are reported only when they name a status, as in a session countdown ("Your session expires in 1:59"): the warning has to be heard, even if each second doesn't. The message then says it keeps updating.

At most three messages are reported per page, one per text. The finding points at the message and quotes it; `evidence.data` has the text, the last text seen, `reason` (`nothing-announced`, `other-announced` or `hidden-region`), `shownAtMs` (after the load event), `timerDelayMs`, `interval` and `changes`.

What the same timers announce is checked for urgency too, by [`at/status-message-politeness`](status-message-politeness.md): a routine update in `role="alert"`, or a time warning in a polite region, is a question.

## Who it affects

Screen reader users. They are never told their work was saved, so they save again or worry it was lost. They miss new results or messages that everyone else sees arrive. Worst, they miss the warning that their session is about to end, and lose what they typed.

## Tier

Whether text a timer shows is a status message is a judgment, so this rule never reports a `violation`:

- `likely` when the text names a status ("Draft saved", "Your session expires in 2 minutes", "3 new results");
- `needs-review` when only a number suggests one ("Price now £240"). The question quotes the text and asks whether screen reader users need to hear it.

## How to fix

Put an empty live region on the page when it loads, and have the timer write the message into it. Use `role="status"` for routine messages and `role="alert"` for warnings the user must hear right away:

```html
<p id="draft-status" role="status"></p>
<div id="session-alert" role="alert"></div>
<script>
  setTimeout(() => {
    document.getElementById('draft-status').textContent = 'Draft saved at 10:42';
  }, 30_000);
  setTimeout(() => {
    document.getElementById('session-alert').textContent = 'Your session expires in 2 minutes';
  }, 13 * 60_000);
</script>
```

If the visible message must stay where it is, write the same words into a visually hidden `role="status"` region as well. For a countdown, announce the warning once, not every second.

## Examples

- Barrier: [`fixtures/site/at/timed-message-not-announced.html`](../../../fixtures/site/at/timed-message-not-announced.html): an autosave note in a plain paragraph and a session warning revealed in a plain `div` (this rule), plus a routine "4 new results" in `role="alert"` and "Connection lost" in `role="status"` ([`at/status-message-politeness`](status-message-politeness.md)).
- Correct pattern: [`fixtures/site/at/timed-message-not-announced-ok.html`](../../../fixtures/site/at/timed-message-not-announced-ok.html): the autosave note in `role="status"`, the session warning in `role="alert"`, a visible count with the same words in a visually hidden status region, and a tip of the day a timer swaps in, which is content, not a status message.

## Not covered yet

- Timers that fire later than `at.timedMessageMs` after load (a session warning after 13 minutes). Raise the setting to wait longer on pages you know have one; the probe waits only while a timer is due.
- Messages a timer shows after awaiting something (a `fetch` in a polling timer, then the count written when the response arrives): the response is a network event, not the timer's own code.
- Messages pushed over a WebSocket or server-sent events, with no timer.
- A continuous ticker a person would call a status message without a status word.

See [#562](https://github.com/greenpioneersolutions/clear-a11y/issues/562) and [#204](https://github.com/greenpioneersolutions/clear-a11y/issues/204).

## WCAG

- [4.1.3 Status Messages (Level AA)](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)
- Techniques: [ARIA22 (role=status)](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA22), [ARIA19 (role=alert)](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA19); failure [F103](https://www.w3.org/WAI/WCAG22/Techniques/failures/F103)
