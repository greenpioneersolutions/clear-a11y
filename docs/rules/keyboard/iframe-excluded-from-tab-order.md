---
id: keyboard/iframe-excluded-from-tab-order
title: Frame with controls taken out of the Tab order
engine: engine-keyboard
wcag: [2.1.1]
tier: violation
---

# Frame with controls taken out of the Tab order

**Rule:** `keyboard/iframe-excluded-from-tab-order` · **WCAG:** 2.1.1 · **Tier:** `violation` · **Engine:** `engine-keyboard`

## What it catches

An `<iframe>` (or `<frame>`) has a negative `tabindex`, usually `tabindex="-1"`, but the page inside it has links, buttons or form fields. A negative `tabindex` on a frame doesn't only skip the frame element: it takes everything inside the frame out of the page's Tab order, even controls that have their own `tabindex="0"`. Embedded maps, booking widgets, payment forms and video players are common places for it, often added to "tidy up" the Tab order.

## Who it affects

Keyboard-only and switch users can never reach the controls in the frame. Screen reader users who move with Tab miss them too. With a mouse everything works, so the problem is easy to miss.

## WCAG and tier

[2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html): all functionality must be operable from a keyboard. This is W3C ACT rule [akn7bn](https://www.w3.org/WAI/standards-guidelines/act/rules/akn7bn/) ("Iframe with interactive elements is not excluded from tab-order").

It is a `violation` because both halves are read directly: the frame's `tabindex` is negative, and its own document has visible, enabled elements in its Tab order. A frame the focus walk did enter is never reported. ACT's assumption applies: if the controls inside the frame do nothing at all, 2.1.1 may still be met.

## How to fix

Remove the negative `tabindex` from the frame (or set it to `0`), so Tab moves into it:

```html
<!-- Before -->
<iframe src="/map" title="Map of branches" tabindex="-1"></iframe>

<!-- After -->
<iframe src="/map" title="Map of branches"></iframe>
```

If the frame really has nothing to use (a decorative animation, a tracking pixel), take the controls out of its page, or hide the frame from everyone (`hidden`, or `display: none`).

## How it's detected

1. After the focus walk, in the page's default state, the engine lists the `iframe` and `frame` elements in the page with a negative `tabindex` (at most 20; a page with more is reported `cap` for this rule).
2. It skips frames that are inert (the `inert` attribute on the frame or an ancestor, or outside an open modal `<dialog>`), not rendered, 1x1 px or smaller, fully transparent (`opacity: 0` on the frame or an ancestor), or placed outside the page (an off-screen helper frame), and frames the walk reached after all.
3. For each remaining frame it reads the frame's own document through the browser's frame API, which works for cross-origin frames too, and counts the visible elements with `tabIndex >= 0` that aren't disabled (a disabled `<fieldset>` counts) or inert. Frames inside the frame don't count.
4. One or more is a finding. The message names the first few (`button "Zoom in"`), and the evidence holds the frame's `tabindex` and the count.

## Limitations

- Only frames in the top document are checked; a frame inside another frame is not.
- A frame whose document can't be read at all (it failed to load, or was removed while the engine read it) gets no finding. The rule is reported incomplete for that page view instead, so a missing finding there proves nothing.
- Elements inside the frame that only scripts make focusable, or that a scrollable region makes focusable, aren't counted.
- A lazy frame (`loading="lazy"`) that hasn't loaded yet has an empty document, so it gets no finding until it loads.
- Frames hidden behind a custom overlay (`aria-modal="true"` without `<dialog>`) are not treated as inert; the check runs in the default state, where such overlays are normally closed.
- axe-core has a similar rule (`frame-focusable-content`), but it needs axe running inside each frame, which the static engine doesn't do, so this rule is the one that reports it.

## Examples

- Barrier: [`fixtures/site/keyboard/iframe-excluded-from-tab-order.html`](../../../fixtures/site/keyboard/iframe-excluded-from-tab-order.html)
- Correct pattern: [`fixtures/site/keyboard/iframe-excluded-from-tab-order-ok.html`](../../../fixtures/site/keyboard/iframe-excluded-from-tab-order-ok.html) (frames with controls in the Tab order; `tabindex="-1"` only on frames with nothing to reach, hidden, inert or 1x1 frames)
