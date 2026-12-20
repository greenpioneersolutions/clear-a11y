---
id: at/message-disappears-too-quickly
title: Message disappears too quickly
engine: engine-at
wcag: [2.2.1]
tier: likely
---

# Message disappears too quickly

**Rule:** `at/message-disappears-too-quickly` · **WCAG:** 2.2.1 · **Tier:** `likely` / `needs-review` · **Engine:** `engine-at`

## What it catches

A message that appears after the user does something, then disappears on its own before there is time to read it. Typical examples: a hint or time-limit notice shown while a field has focus that hides itself after half a second, or a "Copied" or "Saved" toast that is gone after a second. The page sets a time limit on reading the message, and gives no way to turn it off or extend it.

## Who it affects

People who read slowly, including many people with dyslexia, cognitive disabilities or low literacy. People who use screen magnification, who first have to notice something changed and then move the magnifier to it. People with motor disabilities who can't look away from what they're doing quickly. A message that's in a live region is still spoken to screen reader users, but everyone who reads the screen misses it.

## How it's measured

The probe runs in the default state, after engine-at's other probes, on a fresh load of the page. The listener spy (installed before the page's own scripts) shows which controls have handlers:

1. **Pick the controls.** Up to `at.transientMessages` (default 6) fields that have a `focus` or `focusin` handler, on the field, an ancestor or the document. Then up to as many plain buttons that have a click handler. Skipped: disclosure and popup buttons (`aria-expanded`, `aria-controls`, `aria-haspopup`), submit buttons, controls inside dialogs, menus and other composite widgets, and buttons named like they delete, buy, send or sign out.
2. **Act and watch.** For each control, a watcher notes what is visible with text, then the probe focuses the field or presses the button. A `MutationObserver` on children, text, `class`, `style`, `hidden`, `aria-hidden` and `open` notices text that becomes visible. Only text that appears while the page settles after the action (`at.maxSettleMs`, 1.5 s at most) counts. Pop-ups and rotators that appear later on their own timers aren't credited to the action. The same observer and a 50 ms poll notice when that text is hidden, removed or emptied again. A message whose element is swapped for a new one in the same place (a framework re-render) isn't counted as gone. Neither is a message that goes while other text in the same section, card, form or dialog changes: the action moved the view on (to the next question, step or item), so the user removed it, not a timer. When something appeared, the page is reloaded before the next control.
3. **Wait only while something could take it away.** The watcher tracks timers (`setTimeout` and `setInterval` of 100 ms or more) started after the action until they fire or are cleared, and reads running CSS animations and transitions from `document.getAnimations()`. While none is left, nothing can hide the message on its own, so the probe moves on as soon as the DOM is quiet (`at.settleMs`). While one is, it waits until every new message is gone or has stayed for its reading time.
4. **Compare with the reading time.** A message that was on screen for less than its reading time is reported.

### Reading time

Reading time = **2 seconds to notice the message, plus 0.5 seconds per word** (120 words a minute), capped at 10 seconds.

- A typical adult reads about 240 words a minute silently. People who read slowly or use magnification often read at half that speed or less, so the rule uses 120 words a minute.
- The 2 seconds cover noticing that something appeared and moving the eyes or the magnifier to it.
- Examples: "Saved" needs 2.5 s, "Booking code copied to your clipboard" needs 5 s, and a 16-word message needs 10 s.
- Longer messages aren't watched past 10 seconds, so the probe stays fast. A message that stays 10 seconds isn't reported, even if it's long.

This is a floor, not a pass mark. [SC 2.2.1](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html) applies to any time limit the content sets, so a toast that hides itself after 8 seconds can still fail. The rule reports only the clear cases, where the message can't be read even once.

| Situation                                                                  | Tier           |
| -------------------------------------------------------------------------- | -------------- |
| Message gone before its reading time                                       | `likely`       |
| Message gone before its reading time, but it holds a link, button or field | `needs-review` |
| Message stays its reading time or longer, or until the user acts           | no finding     |
| Loading text ("Loading…", "Adding to basket…", `aria-busy`, a spinner)     | no finding     |
| Dialogs, menus, listboxes and tooltips (see `visual/hover-content-*`)      | no finding     |
| Carousels and tickers (see `visual/motion-without-pause`)                  | no finding     |
| The same text is still visible elsewhere on the page afterwards            | no finding     |
| Text around it in the same section or card changed as it went (next view)  | no finding     |

A message that holds a control is `needs-review` because it may stop its timer while it has focus or the pointer is over it, and the probe doesn't test that. A plain-text message is `likely`, not `violation`: the probe doesn't test whether it pauses on hover either. When a container appeared together with the message (an empty status region that got the toast), the finding points at the container. When the message element was removed and nothing around it appeared with it, the finding points at the control that showed it.

The probe has its own time budget, `at.transientBudgetMs` (default 8 seconds), and a watch never runs past it. When the budget runs out with controls left or cuts a watch short, the page view is reported as cut short for this rule only ([ADR 0026](../../adr/0026-run-analytics-v2.md)).

Not covered: messages shown on page load or by a timer with no user action, messages after a form submits (the page may navigate), messages replaced by other text instead of removed, and elements past the first 4,000 on a page that were already there (they are assumed to have been shown).

## How to fix

Don't hide messages on a timer. Keep a hint or notice on the page while it's relevant, next to the field it belongs to:

```html
<p id="hold-notice" class="notice">This booking is held for 15 minutes.</p>
<label for="ref">Visit reference</label>
<input id="ref" aria-describedby="hold-notice" />
```

For confirmations, keep the message until the user dismisses it or moves on. Put it in a status region so screen readers announce it too:

```html
<div role="status" id="toast-area"></div>
<script>
  function showToast(text) {
    const toast = document.createElement('p');
    toast.textContent = text + ' ';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Dismiss';
    close.addEventListener('click', () => toast.remove());
    toast.append(close);
    document.getElementById('toast-area').replaceChildren(toast);
  }
</script>
```

If a toast must hide itself, give it at least 20 seconds, pause the timer while it has focus or the pointer is over it, and let users turn auto-hiding off.

## WCAG

[SC 2.2.1 Timing Adjustable](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html) (A): for each time limit set by the content, users can turn it off, adjust it or extend it, unless it's real-time, essential or longer than 20 hours. A message that disappears on a timer is such a time limit: it limits how long the user has to read it. The Understanding document defines a time limit as "any process that happens without user initiation after a set time or on a periodic basis", so a message that goes because the user moved on (pressing "Next" or answering a question replaces the view) is not one. Related: [SC 2.2.3 No Timing](https://www.w3.org/WAI/WCAG22/Understanding/no-timing.html) (AAA) and [SC 4.1.3 Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html), which covers whether the message is announced (see [`at/status-message-not-announced`](status-message-not-announced.md)).

## Examples

- Barrier: [`fixtures/site/at/message-disappears-too-quickly.html`](../../../fixtures/site/at/message-disappears-too-quickly.html) (a notice shown on focus for 0.6 s, and a toast removed after 0.8 s)
- Correct pattern: [`fixtures/site/at/message-disappears-too-quickly-ok.html`](../../../fixtures/site/at/message-disappears-too-quickly-ok.html) (a notice that stays, a toast with a Dismiss button, "Loading…" replaced by a result, "Draft saved" shown for 4 s, and a saved answer that goes when the next question replaces the card)
