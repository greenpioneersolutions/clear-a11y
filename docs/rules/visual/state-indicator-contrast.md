---
id: visual/state-indicator-contrast
title: Selected, checked or pressed state has a faint indicator
engine: engine-visual
wcag: [1.4.11]
tier: violation
---

# Selected, checked or pressed state has a faint indicator

**Rule:** `visual/state-indicator-contrast` · **WCAG:** 1.4.11 · **Tier:** `violation` / `likely` / `needs-review` · **Engine:** `engine-visual`

## What it catches

A custom widget whose state is shown only by something too faint to see:

- the selected tab marked only by a pale underline (`#d9d9d9` on white, about 1.4:1);
- a switch whose only sign of being on is where a pale thumb sits on its track;
- a toggle button (`aria-pressed`), a custom checkbox or radio button (`role="checkbox"`, `role="radio"`), or the current link in a menu (`aria-current`), drawn the same way.

SC 1.4.11 asks that the visual information people need to identify a component's state has a contrast ratio of at least 3:1 against the colors next to it. This rule measures that on the real pixels.

## Who it affects

People with low vision, and anyone on a dim screen or in glare. They can see the tabs or the switch, but not which tab is selected or whether the switch is on.

## How it's measured

The engine looks for widgets with an ARIA state: tabs and listbox options (`aria-selected`), elements with `role="checkbox"`, `"switch"`, `"radio"`, `"menuitemcheckbox"` or `"menuitemradio"` (`aria-checked`), toggle buttons (`aria-pressed`) and current items (`aria-current`). It measures one widget per group (a tab list, a list of links, a group of switches), at most 20 per page view. Native inputs are measured by [`visual/state-change-contrast`](state-change-contrast.md). Custom elements (a tag name with a hyphen, which may react to its own attributes), disabled and hidden widgets, content in frames and widgets bigger than 480 × 160 px are left out. So are widgets people can't reach in the state being scanned: inert ones, ones inside an `aria-hidden="true"` subtree, and, while a modal dialog is open, everything outside it (the backdrop dims it, and it is inert). After a widget is scrolled into view, the element at its center must be the widget or something inside it, and the same goes for its peer when the peer is on screen: a widget under a sticky bar or an overlay is not measured, because its pixels aren't what people see of it.

For each widget it compares two looks:

1. **The widget as it is.** It is scrolled into view and blurred if it has focus (its focus ring would be part of the change), and the engine takes a screenshot of it with 16 px around it, so an underline or marker drawn just outside it is included.
2. **The widget in its other state.** When a peer of the same kind in the same group is in the other state (the tabs that aren't selected, a switch that is off), the engine gives the widget that peer's state attribute, its `data-state`-style attributes and the few class names that differ between them. No events are fired and no script runs; only the page's CSS redraws the widget. It checks that the widget's computed colors, borders, shadows, fonts and the positions of its `::before`, `::after` and descendants now match the peer's: the "other state" is then what the page really shows. A lone switch, checkbox or toggle button is given its opposite `aria-checked` or `aria-pressed` value instead. A lone tab or current link is not measured.

It takes the second screenshot, puts every attribute back exactly as it was (in the same order), and takes a third. If the first and third screenshots differ (an animation, or a page that reacted), nothing is reported.

Then it compares the two looks pixel by pixel:

- Each pixel that changed is rated by the contrast between its two colors, the "change of contrast" engine-keyboard uses for focus indicators. A dark underline, bold text, an icon or a thumb that stands out gives many changed pixels at 3:1 or more, and the widget passes.
- The changed part is also measured, in the "on" look, against the most common unchanged color within 3 px of it: the white track around a thumb, the page around an underline. A change of hue between two colors that both stand out from what is next to them (a switch track that turns from dark gray to dark blue) is not reported here: [Understanding 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) says a state shown by a change of color alone is more likely a 1.4.1 problem. The states engine looks at that with [`states/selected-color-only`](../states/selected-color-only.md).

A widget is reported when at least 6 pixels changed, fewer than half its shorter side (at least 4) changed by 3:1 or more, and the changed part reaches less than 3:1 against the colors next to it.

## Tier

- `violation` when a flat mark (an underline, a thumb, a dot) appears or moves, no changed pixel reaches 3:1 (up to 2, for anti-aliased edges), and the other look was checked against a real peer in that state.
- `likely` when a few changed pixels reach 3:1, or the other look couldn't be checked against a peer (a lone switch, or a peer drawn a little differently, such as the first tab with a rounded corner).
- `needs-review` when the measurement is uncertain: the change is drawn with a gradient, an image or many colors. Also when the only change is the widget's background color from edge to edge, such as a pressed button that turns pale blue: Understanding 1.4.11 leans to SC 1.4.1 for a state shown by color alone, so a person decides whether another cue shows it. The question asks for a cue with at least 3:1 contrast.

## How to fix

Draw the state with something that has at least 3:1 contrast against the colors next to it.

```css
/* Before: the selected tab's underline is #d9d9d9, about 1.4:1 against the white page */
[role='tab'][aria-selected='true'] {
  border-bottom-color: #d9d9d9;
}
/* After: #1a5fb4, 6.4:1 */
[role='tab'][aria-selected='true'] {
  border-bottom-color: #1a5fb4;
}
```

For a switch, give the thumb at least 3:1 against the track (a `#595959` thumb on a white track is 7:1), or change the track's fill to a color with 3:1 against the thumb and the page when it is on. Bold text, a check mark or an icon next to the state also works.

## Limits

- The other state is set without events, so a page that draws the state only in a script (a class set in a click handler) is measured through the peer's classes. With no peer in the other state, such a widget shows no change and is not measured.
- Only one widget per group is measured, so a group whose widgets are drawn differently is judged by its first one in the "on" state.
- A mark drawn more than 16 px outside the widget isn't seen.
- Measurement assumes device scale factor 1, which is what the runner uses.

## WCAG

[SC 1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) (AA): visual information required to identify user interface components and states, except for inactive components, has a contrast ratio of at least 3:1 against adjacent colors. The Understanding document covers states under "User Interface Components": any visual information needed to indicate state, such as whether a component is selected, needs 3:1 against the adjacent colors. It does not ask for 3:1 between two states that are never side by side, which is why the changed part is measured against the colors next to it.

## Examples

- Barrier, a selected tab marked only by a faint underline: [`fixtures/site/visual/state-indicator-contrast.html`](../../../fixtures/site/visual/state-indicator-contrast.html)
- Barrier, switches whose on state is only a faint thumb's position: [`fixtures/site/visual/state-indicator-contrast-switch.html`](../../../fixtures/site/visual/state-indicator-contrast-switch.html)
- Correct pattern: [`fixtures/site/visual/state-indicator-contrast-ok.html`](../../../fixtures/site/visual/state-indicator-contrast-ok.html)
