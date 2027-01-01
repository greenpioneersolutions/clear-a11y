---
id: at/toggle-state-missing
title: Toggle button without pressed state
engine: engine-at
wcag: [4.1.2]
tier: likely
---

# Toggle button without pressed state

**Rule:** `at/toggle-state-missing` · **WCAG:** 4.1.2 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A plain button that works as an on/off toggle but tells assistive technology nothing about it: a "Favourite" heart that fills in, a "Bold" button that stays highlighted. The engine's button probe reads the button before and after each of two presses. It reports the button when:

- its own look changes on the first press and changes back on the second;
- its name and visible text stay the same;
- it has no `aria-pressed`, `aria-expanded`, `aria-checked`, `aria-selected` or `aria-current`, before or after;
- nothing on the page was shown or hidden (that is [`at/expanded-state-missing`](expanded-state-missing.md)), and the page as a whole wasn't restyled (a dark-mode switch changes every colour on the page, the button's included).

Hover and focus styles never count: the pointer is moved away and focus is taken off the button before each read.

## Who it affects

Screen reader users hear "Favourite, button" whether the recipe is saved or not. Pressing it gives no feedback, so they can't tell whether they saved it, or they press it again and undo it.

## Tier

`likely`: the toggle is observed, but a look that flips back and forth is a strong sign of a state, not proof of one. Answer the finding "not a barrier" if the change is decoration only. [WCAG 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) requires states the user can set to be programmatically determinable.

With the opt-in real screen reader (`"at": { "guidepup": true }`: VoiceOver on macOS or NVDA on Windows, see the [engine-at README](../../../packages/engines/at/README.md#real-screen-reader-guidepup-opt-in)), the engine loads the page again, moves the reader's focus to the button, presses it and listens. If the reader never says "toggle button" or "pressed", the finding's confidence goes up (`confirmedBy`); if it does, that is recorded as `contradictedBy`. Either way, what the reader said is added to the evidence as a line that names the reader. A contradiction turns the finding into a `needs-review` question that quotes the reader, because a person should listen before acting on it; nothing the reader says raises the tier, since a real reader's phrasing varies by version and settings (ADR 0015, Amendment 1, proposed).

## How to fix

Make it a toggle button: keep the name, add `aria-pressed`, and style the button from it.

```html
<button type="button" class="fav" aria-pressed="false">Favourite</button>
<style>
  .fav[aria-pressed='true'] svg {
    fill: #b3261e;
  }
</style>
<script>
  fav.addEventListener('click', () => {
    fav.setAttribute(
      'aria-pressed',
      fav.getAttribute('aria-pressed') === 'true' ? 'false' : 'true',
    );
  });
</script>
```

Or change the words instead: "Add to favourites" becomes "Remove from favourites" (visible text and accessible name together), with no `aria-pressed`. Don't do both. See the APG [button pattern](https://www.w3.org/WAI/ARIA/apg/patterns/button/).

## Examples

- Barrier: [`fixtures/site/at/toggle-state-missing.html`](../../../fixtures/site/at/toggle-state-missing.html) (a heart that fills in, no `aria-pressed`)
- Correct pattern: [`fixtures/site/at/toggle-state-missing-ok.html`](../../../fixtures/site/at/toggle-state-missing-ok.html) (the same button with `aria-pressed`)
