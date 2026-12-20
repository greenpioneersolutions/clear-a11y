---
id: at/status-message-partial
title: Status message read only in part
engine: engine-at
wcag: [4.1.3]
tier: needs-review
---

# Status message read only in part

**Rule:** `at/status-message-partial` · **WCAG:** 4.1.3 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A live region whose message is a sentence, where the page changes only one number or word inside it:

```html
<p aria-live="polite">You have <span id="count">2</span> items in your basket</p>
```

When a script sets `count.textContent = '3'`, a screen reader reads only what changed, because the region isn't atomic: the user hears "3", not "You have 3 items in your basket". The status message is announced, but without the words that say what it is ([Understanding 4.1.3 Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)).

The engine's announcement recorder notes, for each live-region change after a press, a change or typing:

- the text a screen reader would read: the whole region when it is atomic (`aria-atomic="true"` on the region or between it and the change, or `role="status"` and `role="alert"`, which are atomic by default), otherwise only the added or changed text;
- whether that changed text sits inside running text (a word or number with other text right beside it), rather than being a whole entry of its own, such as a new line appended to a chat log.

It reports when the changed piece sits inside a sentence and leaves out at least two words and more than half of the region's words.

## Who it affects

Screen reader users hear a bare number or word ("3", "Saved") with nothing to tell them what it refers to. They have to stop and go looking for the message, if they know there is one.

## Tier

`needs-review`: sometimes the changed piece is enough on its own (a page where the user just pressed "Add one more" next to a count may make "3" clear). A person decides whether it is. The question shows what is spoken and the whole region.

## How to fix

Make the region atomic, so the whole sentence is read each time:

```html
<p aria-live="polite" aria-atomic="true">You have <span id="count">2</span> items in your basket</p>
```

Or use `role="status"`, which is atomic already, or replace the region's whole text instead of one part of it.

## Examples

- Barrier: [`fixtures/site/at/status-message-partial.html`](../../../fixtures/site/at/status-message-partial.html)
- Correct pattern: [`fixtures/site/at/status-message-partial-ok.html`](../../../fixtures/site/at/status-message-partial-ok.html)
