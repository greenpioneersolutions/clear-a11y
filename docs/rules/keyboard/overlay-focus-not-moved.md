---
id: keyboard/overlay-focus-not-moved
title: Focus not moved into the opened dialog
engine: engine-keyboard
wcag: [2.4.3]
tier: likely
---

# Focus not moved into the opened dialog

**Rule:** `keyboard/overlay-focus-not-moved` · **WCAG:** 2.4.3 · **Tier:** `likely` · **Engine:** `engine-keyboard`

## What it catches

A dialog opens, but keyboard focus stays on the button behind it (or on the page body). This includes panels that float over the page like a dialog without saying so in their markup, such as a lightbox built from a plain `<div>`.

## Who it affects

Keyboard-only and switch users must Tab through the rest of the page to reach the dialog, often behind a backdrop where they can't see focus. Screen reader users may not notice the dialog opened.

## WCAG and tier

[2.4.3 Focus Order](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html): when a dialog opens, focus order that leaves focus behind it does not preserve operability. The [ARIA Authoring Practices dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) says focus moves into the dialog. The tier is `likely` for declared dialogs: a few non-modal dialogs legitimately leave focus where it was. For a panel recognized by behaviour (no dialog role) it is `needs-review`, with the question "Does it cover the page like a dialog, so focus should move into it when it opens?", because the page never said it is a dialog. Menus and popovers are not checked, because many disclosure-style menus correctly keep focus on the button.

## How to fix

Move focus into the dialog when it opens: to the first control, or to the dialog itself with `tabindex="-1"` so its title is announced.

```js
opener.addEventListener('click', () => {
  backdrop.hidden = false;
  dialog.focus(); // <div role="dialog" tabindex="-1" aria-labelledby="...">
});
```

Native `<dialog>` opened with `showModal()` does this for you.

## How it's detected

**Declared dialogs.** In dialog states (`stateMeta.kind` is `modal`, `dialog` or `alertdialog`), before anything else moves focus, the engine finds the open dialog and checks whether `document.activeElement` is the dialog or inside it.

**Panels without a dialog role (#132).** In the default state the engine looks for overlays by what they do:

1. **Gate.** The page must hold a hidden element (not rendered) whose computed `position` is `fixed`, or `absolute` with no positioned ancestor, that has text or a control and is not, isn't inside and doesn't contain a declared overlay (`<dialog>`, `role="dialog"`/`alertdialog`, `aria-modal`, `role="menu"`/`menubar`/`listbox`, `popover`) or a live region or tooltip. Without one, nothing is pressed.
2. **Triggers.** Only Tab stops, in Tab order, with links that point at the hidden element first. Allowed: links whose `href` is `#`, empty or `javascript:`, links to the hidden element's `#id`, buttons that can't submit a form, `input type="button"` and `role="button"`. Never: controls with `aria-expanded`, `aria-pressed`, `aria-checked`, `popovertarget` or an `aria-haspopup` other than `dialog` (disclosures and toggles, where focus correctly stays on the control), submit and reset controls, disabled controls, names that look destructive (delete, sign out, pay, ...) or that record a setting (accept, reject, dismiss, dark mode, language, currency, ...). At most `keyboard.maxOverlayProbes` triggers per page (default 6; `0` turns the probe off).
3. **Press.** For each trigger: a fresh page load, focus on the trigger, a 200 ms wait (so bars that appear on scroll or on a timer are already showing), a note of what is on screen, Enter (never a mouse click), and another 200 ms wait.
4. **Overlay.** Something that wasn't showing before (a node re-rendered with the same selector and size doesn't count) is an overlay when it is painted on top at its centre, holds text or a control, doesn't contain the trigger, isn't a declared overlay or a live region, and covers at least **3% of the viewport when `fixed`** or **50% when `absolute`**. Below 3% are toasts and snackbars (a 344 x 48 px snackbar is 1.6% of 1280 x 800); a small lightbox without a backdrop (400 px wide, a few lines) is 4 to 6%, so a "most of the viewport" threshold would miss it. Dropdowns are placed with `absolute` next to their trigger, so an absolute element must cover most of the screen.
5. **Placed right after its trigger.** When focus stayed on the trigger, the engine checks whether the overlay comes right after it in the page: the trigger's next element, or inside the same container below `<body>` (the same `<main>`, the same section). If so, it presses Tab once and checks whether focus lands inside the overlay, then puts focus back on the trigger. When it does, this rule isn't reported: the next Tab goes into the new content, which is technique [SCR26](https://www.w3.org/WAI/WCAG22/Techniques/client-side-script/SCR26) ("Inserting dynamic content into the Document Object Model immediately following its trigger element"), the opposite of failure [F85](https://www.w3.org/WAI/WCAG22/Techniques/failures/F85). The GDS "focus is not retained within the lightbox" page has this shape; its barrier, focus leaving the lightbox, is [`keyboard/overlay-focus-not-contained`](overlay-focus-not-contained.md)'s finding. An overlay appended to `<body>` is still reported, even when nothing comes between it and the trigger (the GDS "focus is not moved immediately to lightbox" page), and so is a declared dialog, since the dialog pattern moves focus in (#196).
6. **Checks.** On that overlay the engine runs this rule, `keyboard/click-not-focusable` for controls inside it (a close "button" that is a `<span>`), [`keyboard/overlay-focus-not-contained`](overlay-focus-not-contained.md), `keyboard/escape-does-not-close` and `keyboard/focus-not-returned`. Their findings are `needs-review`, except `click-not-focusable`, which keeps its own tier (`likely` when a click listener was seen).

While probing, every request that isn't GET or HEAD is aborted, a navigation to another document is answered with an empty `204` so the page stays, and `window.open` does nothing. When probing ends, cookies, `localStorage` and `sessionStorage` are put back as they were and the page is loaded again. A declared dialog is never probed, so it is reported once, in its dialog state.

## Limitations

- Declared dialogs need the state explorer (S03) to open them. If it opens a dialog in a way a user wouldn't (for example without a click), the result may differ.
- Panels without a dialog role are found only when the page holds them hidden before the press. Panels built from nothing on the press are not probed.
- Probing costs a page load per trigger, on pages that pass the gate.
- Placement is read from the page's structure: any panel in the same container below `<body>` as its trigger counts, and the Tab press decides (other controls in between take the next Tab, so the panel is still reported). A panel that comes next in the Tab order but is drawn far from its trigger on screen is not reported.

## Examples

- Barrier: [`fixtures/site/keyboard/overlay-focus-not-moved.html`](../../../fixtures/site/keyboard/overlay-focus-not-moved.html), [`states/modal-focus.html`](../../../fixtures/site/states/modal-focus.html), [`keyboard/overlay-without-role.html`](../../../fixtures/site/keyboard/overlay-without-role.html) (no dialog role)
- Correct pattern: [`fixtures/site/keyboard/overlay-focus-not-moved-ok.html`](../../../fixtures/site/keyboard/overlay-focus-not-moved-ok.html), [`keyboard/overlay-focus-not-contained-ok.html`](../../../fixtures/site/keyboard/overlay-focus-not-contained-ok.html) (no dialog role), [`keyboard/overlay-beside-trigger-ok.html`](../../../fixtures/site/keyboard/overlay-beside-trigger-ok.html) (no dialog role, placed right after its button, the next Tab goes into it)
