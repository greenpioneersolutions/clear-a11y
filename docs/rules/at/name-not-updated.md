---
id: at/name-not-updated
title: Name not updated when the label changes
engine: engine-at
wcag: [4.1.2]
tier: likely
---

# Name not updated when the label changes

**Rule:** `at/name-not-updated` · **WCAG:** 4.1.2 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A button whose label changes when you press it while its accessible name stays the same. W3C calls this failure [F20](https://www.w3.org/WAI/WCAG22/Techniques/failures/F20): "not updating text alternatives when changes to non-text content occur". Two forms are reported:

- **Text:** the visible text goes from "Show" to "Hide", but `aria-label="Show password"` stays. The name matched the old label and doesn't match the new one.
- **Icon:** an icon-only button swaps its play icon for a pause icon, but `aria-label="Play episode"` stays.

The button probe reads each button's visible text, its icons (images, SVG shapes, icon-font glyphs, CSS icons) and its name from the browser's accessibility tree, before and after each of two presses. Custom checkboxes and switches are read the same way by their own probe. A finding needs all of this:

- the first press changes the text or icon and the second press changes it back (a toggle, not a one-off "Copied!" message);
- the name is the same before and after;
- no state attribute (`aria-pressed`, `aria-expanded`, `aria-checked`, ...) changed, because a changing state already tells people what happened. A menu button that swaps its "bars" icon for a cross while `aria-expanded` flips is fine.

A name that never matched its visible text is a label-in-name problem (2.5.3), not this one: see [`at/label-in-name`](label-in-name.md).

## Who it affects

Screen reader users hear "Play episode" while the episode plays, so they think pressing it will play, not pause. Voice control users say "click Pause", which matches nothing.

## Tier

`likely`: the change is observed, but whether the new label matters for the name is a judgement in a few cases (a decorative flourish that comes and goes). [Understanding 4.1.2](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) requires names to be programmatically determinable as they change.

## How to fix

Update the name in the same handler that changes the label:

```js
play.addEventListener('click', () => {
  const playing = play.classList.toggle('playing');
  play.setAttribute('aria-label', playing ? 'Pause episode' : 'Play episode');
});
```

Or drop `aria-label` and let the button take its name from its visible text, so they can't drift apart. Or keep one fixed name ("Play") and expose the state with `aria-pressed` instead of swapping the label.

## Examples

- Barrier: [`fixtures/site/at/name-not-updated.html`](../../../fixtures/site/at/name-not-updated.html) (play icon becomes pause, name stays "Play episode")
- Correct pattern: [`fixtures/site/at/name-not-updated-ok.html`](../../../fixtures/site/at/name-not-updated-ok.html) (the name follows the icon)
