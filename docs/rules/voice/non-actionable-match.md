---
id: voice/non-actionable-match
title: Spoken label reaches something that cannot be activated
engine: engine-voice
wcag: [4.1.2]
tier: likely
---

# Spoken label reaches something that cannot be activated

**Rule:** `voice/non-actionable-match` · **WCAG:** 4.1.2 · **Tier:** `likely` · **Engine:** `engine-voice`

## What it catches

An element with visible text that acts like a control but is not exposed as one: a `<div class="btn">Subscribe</div>` that reacts to clicks. Voice control software only acts on controls of the accessibility tree, so "click Subscribe" finds nothing to activate, and "show numbers" gives the element no number.

An element counts as acting like a control when it has a click-like listener of its own (`click`, `mousedown`, `pointerdown`...), an `onclick`, or both a Tab stop (`tabindex="0"`) and a pointer cursor. The last case catches handlers attached higher up the page, which is how React and many other frameworks attach them; rules that read only the element's own listeners miss those.

Native and ARIA controls, labels, anything inside a control, wrappers that contain a control, and large overlays (a dialog backdrop that closes on click) are skipped. Elements without text are reported by [`voice/hidden-from-numbers`](hidden-from-numbers.md) instead.

### Overlap with other rules

[`at/role-missing`](../at/role-missing.md) reports the same missing role when the element has a Tab stop and its own click listener. The runner keeps one finding ([ADR 0005](../../adr/0005-overlapping-rules.md)). [`keyboard/click-not-focusable`](../keyboard/click-not-focusable.md) may report the same element for a different barrier (no keyboard access), and both stay.

## Who it affects

Voice control users, who cannot activate the control by name or by number. Screen reader users hear it as plain text and do not know they can activate it.

## Tier

`likely`: a handler on the element is a strong signal; a Tab stop plus a pointer cursor without a handler of its own is slightly weaker (confidence 0.7).

## How to fix

Use a native button:

```html
<!-- before -->
<div class="btn" tabindex="0" data-action="subscribe">Subscribe</div>
<!-- after -->
<button type="button" class="btn" data-action="subscribe">Subscribe</button>
```

If you must keep the element, add `role="button"`, `tabindex="0"` and Enter/Space handlers.

## Examples

- Barrier: [`fixtures/site/voice/non-actionable-match.html`](../../../fixtures/site/voice/non-actionable-match.html)
- Correct pattern: [`fixtures/site/voice/non-actionable-match-ok.html`](../../../fixtures/site/voice/non-actionable-match-ok.html)
