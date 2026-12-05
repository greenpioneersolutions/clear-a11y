---
id: voice/hidden-from-numbers
title: Clickable element missing from the show-numbers overlay
engine: engine-voice
wcag: [4.1.2]
tier: likely
---

# Clickable element missing from the show-numbers overlay

**Rule:** `voice/hidden-from-numbers` · **WCAG:** 4.1.2 · **Tier:** `likely` · **Engine:** `engine-voice`

## What it catches

An icon-like element with no text that acts like a control (its own click handler, an `onclick`, or a Tab stop plus a pointer cursor) but is not exposed as a control in the accessibility tree: a heart icon in a `<span>`, a gear icon in a `<div>`.

When a voice control user cannot say a control's name, they say "show numbers": Voice Control, Voice Access and Dragon put a number on every control the accessibility tree exposes, and the user says the number. This element gets no number, and with no text there is nothing to say either. What's left is a mouse grid.

The candidates and filters are the same as [`voice/non-actionable-match`](non-actionable-match.md), which reports the elements that do have text.

### Overlap with other rules

The same overlap as `voice/non-actionable-match`: [`at/role-missing`](../at/role-missing.md) is merged into one finding ([ADR 0005](../../adr/0005-overlapping-rules.md)); [`keyboard/click-not-focusable`](../keyboard/click-not-focusable.md) stays separate.

## Who it affects

Voice control users. Screen reader users also miss the control (it has no role and often no name).

## Tier

`likely`: whether a given voice product numbers an element also depends on the browser's accessibility mapping; an element with no interactive role is reliably missed.

## How to fix

Use a native button with an accessible name, ideally with visible text next to the icon:

```html
<!-- before -->
<span class="icon-btn" tabindex="0" data-action="favourite"><svg aria-hidden="true">…</svg></span>
<!-- after -->
<button type="button" class="icon-btn" data-action="favourite">
  <svg aria-hidden="true">…</svg> Save
</button>
```

## Examples

- Barrier: [`fixtures/site/voice/hidden-from-numbers.html`](../../../fixtures/site/voice/hidden-from-numbers.html)
- Correct pattern: [`fixtures/site/voice/hidden-from-numbers-ok.html`](../../../fixtures/site/voice/hidden-from-numbers-ok.html)
