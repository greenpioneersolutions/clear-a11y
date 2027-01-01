---
id: at/toggle-state-not-updated
title: Toggle state not updated
engine: engine-at
wcag: [4.1.2]
tier: violation
---

# Toggle state not updated

**Rule:** `at/toggle-state-not-updated` · **WCAG:** 4.1.2 · **Tier:** `violation` · **Engine:** `engine-at`

## What it catches

A toggle that changes how it looks when you press it, while the state it tells assistive technology stays the same:

- a toggle button (`aria-pressed`) that looks pressed, but `aria-pressed` stays `"false"`;
- a custom checkbox (`role="checkbox"`) that shows a tick, but `aria-checked` stays `"false"`, or a partly checked one that stays `"mixed"`;
- a switch (`role="switch"`) that slides on, but `aria-checked` stays `"false"`.

The engine presses each control twice. Before the first press and after each press it reads the control's look (its colours, borders, icons, the position of its parts and its `::before`/`::after` content) and its state attribute. The pointer is moved away and focus is taken off the control first, so hover and focus styles never count. When the look changes on both presses but the attribute keeps its value after one of them, the state is out of date.

Toggle buttons are pressed by the button probe (up to `at.probeButtons` per page). Custom checkboxes and switches are pressed by their own probe, up to 8 per page, unless `at.probeButtons` is `0`. Controls inside menus, listboxes, grids, trees, tab lists, radio groups and dialogs are left to their own widget contracts.

Not reported:

- a control with no visible change, or a change that doesn't come back on the second press (a one-off effect);
- a control that was still animating when it was read;
- a control whose name changes with its look ("Mute" / "Unmute"): the name says the state ([`at/name-not-updated`](name-not-updated.md) checks names);
- a checkbox or switch with no `aria-checked` at all: axe-core's [`aria-required-attr`](../static/aria-required-attr.md) already reports it.

## Who it affects

Screen reader users hear "Email me about new orders, switch, off" after they turned it on, so they don't know what they set, or they press it again and turn it off. Voice control users who say "click" and listen for the result get the same wrong answer.

## Tier

`violation`: the press is observed, not guessed. The control looked different after each press, and the state it reports did not change. [WCAG 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) requires that states the user can set are programmatically set, and that changes to them are available to assistive technology.

With the opt-in real screen reader (`"at": { "guidepup": true }`: VoiceOver on macOS or NVDA on Windows, see the [engine-at README](../../../packages/engines/at/README.md#real-screen-reader-guidepup-opt-in)), the engine loads the page again, moves the reader's focus to the control, presses it as often as the check did and listens. If the reader says the old state, or no new one, the finding's confidence goes up (`confirmedBy`); if it says the state the control now shows ("pressed", "checked", "on"), that is recorded as `contradictedBy`. Either way, what the reader said is added to the evidence as a line that names the reader. The tier never changes: a real reader's phrasing varies by version and settings, so it adds evidence, not a verdict.

## How to fix

Change the state attribute in the same handler that changes the look, and style the control from the attribute, so the two can't disagree:

```html
<span id="orders-label">Email me about new orders</span>
<div
  role="switch"
  aria-checked="false"
  aria-labelledby="orders-label"
  tabindex="0"
  class="switch"
></div>

<style>
  .switch[aria-checked='true'] {
    background: #1a5fb4;
  }
</style>
<script>
  sw.addEventListener('click', () => {
    sw.setAttribute('aria-checked', sw.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
  });
</script>
```

For a toggle button, flip `aria-pressed` the same way. A partly checked checkbox goes from `"mixed"` to `"true"` or `"false"`. A native `<input type="checkbox">` (add `role="switch"` for a switch) keeps its checked state for you. See the APG [checkbox](https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/), [switch](https://www.w3.org/WAI/ARIA/apg/patterns/switch/) and [button](https://www.w3.org/WAI/ARIA/apg/patterns/button/) patterns.

## Examples

- Barrier: [`fixtures/site/at/toggle-state-not-updated.html`](../../../fixtures/site/at/toggle-state-not-updated.html) (a switch, a mixed checkbox and a toggle button that change only a class)
- Correct pattern: [`fixtures/site/at/toggle-state-not-updated-ok.html`](../../../fixtures/site/at/toggle-state-not-updated-ok.html) (the same controls, styled from their state attributes)
