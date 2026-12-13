---
id: at/character-key-shortcut
title: Single-character keyboard shortcut
engine: engine-at
wcag: [2.1.4]
tier: needs-review
---

# Single-character keyboard shortcut

**Rule:** `at/character-key-shortcut` · **WCAG:** 2.1.4 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

Only on pages with a key listener on `window`, `document`, `<html>` or `<body>`: the engine reloads the page, removes focus from everything and presses each letter, digit and `/ ? . , + - = [ ]` once, with no modifier. Browsers do nothing for these keys when the page body has focus, so a key that moves focus, changes the page, scrolls or changes the URL is a single-character shortcut. If the page changes on its own (timers, animations), DOM changes are ignored and only focus, scroll and URL changes count.

Then it looks for a setting on the page that turns the shortcuts off or remaps them, by trying it. From a fresh load it flips each visible checkbox or switch whose name mentions shortcuts, keys, a modifier (Ctrl, Alt, Meta, Cmd) or the keyboard (up to 6), scrolls the page back to the top, and presses the keys again (up to 8 of them, reloading after each key that still works; a control that leaves the first two keys working is not a shortcut setting, and the trial stops). It also opens up to 2 buttons or disclosures whose name says they are about shortcuts ("Keyboard shortcuts", "Shortcut settings", "Hotkeys"), but not actions on a shortcut ("Delete shortcut", "Add shortcut") or form submit buttons, and tries the toggles they reveal. A key that no longer does anything after a toggle has a working off or remap setting, which 2.1.4 allows, and is not reported.

Only toggles named for shortcuts are tried, so a control that happens to make a key do nothing ("List view" next to a key that switches to list view, a footer checkbox that scrolls the page to the bottom) is not taken for a setting; radio buttons are never tried for the same reason. The probe reloads the page before each try but doesn't flip controls back, so a setting the page saves (in `localStorage` or on the server) stays changed after the scan. A shortcut that only works while a component has focus never fires in this probe, because nothing is focused.

## Who it affects

- Speech input users: dictated words are typed as letters, and each letter can fire a shortcut.
- Keyboard users with tremors, who hit keys by accident.

## Tier

`needs-review`. 2.1.4 allows single-key shortcuts that can be turned off, remapped to include a modifier, or that only work while a specific component has focus. The engine accepts a setting it can prove on the page; a settings page elsewhere on the site, or a setting behind a button whose name doesn't mention shortcuts, can't be seen from here. See [Understanding 2.1.4 Character Key Shortcuts](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html).

## How to fix

Require a modifier, or offer a setting to turn shortcuts off or remap them:

```js
document.addEventListener('keydown', (event) => {
  if (!event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'j') nextStory();
});
```

```html
<details>
  <summary>Keyboard shortcuts</summary>
  <label><input type="checkbox" id="shortcuts-on" checked /> Use single-key shortcuts</label>
</details>
```

## Examples

- Barrier: [`fixtures/site/wcag/2-1-4-character-key-shortcuts.html`](../../../fixtures/site/wcag/2-1-4-character-key-shortcuts.html) and [`fixtures/site/wcag/2-1-4-character-key-shortcuts-symbol.html`](../../../fixtures/site/wcag/2-1-4-character-key-shortcuts-symbol.html) (`+` and `-`, with an unrelated checkbox that doesn't turn them off)
- Correct pattern: [`fixtures/site/wcag/2-1-4-character-key-shortcuts-ok.html`](../../../fixtures/site/wcag/2-1-4-character-key-shortcuts-ok.html) and [`fixtures/site/wcag/2-1-4-character-key-shortcuts-settings-ok.html`](../../../fixtures/site/wcag/2-1-4-character-key-shortcuts-settings-ok.html) (a "Keyboard shortcuts" disclosure with an off switch and an Alt remap)
