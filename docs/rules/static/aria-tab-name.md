---
axe: aria-tab-name
title: Tab without a name
wcag: [4.1.2]
---

# Tab without a name

**Rule:** `static/aria-tab-name` · **WCAG:** 4.1.2 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `aria-tab-name`)

## What it catches

An element given `role="tab"` that has no name. A tab's name is normally its own text, so this finding means the tab has nothing in it that screen readers can read. axe accepts a name from any of these:

- text inside the tab that screen readers can read;
- `aria-label`;
- `aria-labelledby`, pointing at text;
- a `title` attribute.

The usual cause is an icon-only tab: a list view and a map view, or a grid and a table, shown as two icons drawn with an SVG marked `aria-hidden="true"`, an icon font or a CSS background image, with no label added. Tab text hidden with `aria-hidden`, or drawn with CSS `::before` content, has the same effect.

axe checks tabs built from elements with no name of their own, such as a `<div>`, `<span>` or `<li>`. A `<button role="tab">` is left to [`button-name`](button-name.md), and an `<a href role="tab">` to [`link-name`](link-name.md). Elements hidden from screen readers aren't checked. axe only checks that a name is there; whether it says what the tab shows is for a person to judge. Clear A11Y's [`widgets/tabs-keyboard`](../widgets/tabs-keyboard.md) checks that the tabs work with the arrow keys, and [`widgets/tabs-selected-state`](../widgets/tabs-selected-state.md) that the selected tab says so.

## Who it affects

Screen reader users hear "tab, 1 of 2, selected" with nothing to say what the tab shows, so they have to open each one to find out. Voice control users can't say the tab's name to open it, and fall back to "show numbers". Braille display users get the role and no name.

## How to fix

Give each tab visible text. When the design must stay icon-only, give each tab an `aria-label`, and consider a tooltip so sighted users learn the words too. A `<button>` is the best element for a tab: it works with Enter and Space and can be focused without extra code.

```html
<!-- Before: the tabs show only icons, and have no names -->
<span id="tab-list" role="tab" aria-selected="true" tabindex="0">
  <svg aria-hidden="true" width="24" height="24">…</svg>
</span>

<!-- After: visible text next to the icon -->
<button id="tab-list" type="button" role="tab" aria-selected="true">
  <svg aria-hidden="true" width="24" height="24">…</svg>
  List
</button>

<!-- Or, icon only: a name with aria-label -->
<button id="tab-list" type="button" role="tab" aria-selected="true" aria-label="List">
  <svg aria-hidden="true" width="24" height="24">…</svg>
</button>
```

Also:

- **Use the word people would say,** so voice control users can guess it.
- **Name the tab list too,** with `aria-label` or `aria-labelledby` on the `role="tablist"` element, so people know what the tabs switch between.
- **A `title` alone** is a weak name: it shows only on mouse hover, so keyboard and touch users never see it.

**React:** JSX writes `role`, `aria-selected` and `aria-label` the same way. A tab component that renders icons should take a label and render it as text, or as `aria-label` when it's icon-only. **Vue:** the same as HTML.

## Correct pattern

Store results shown as a list or a map, with tabs that have visible text, the arrow keys, Home and End.

```html
<div role="tablist" aria-label="Show stores as">
  <button
    id="tab-list"
    type="button"
    role="tab"
    aria-selected="true"
    aria-controls="panel-list"
    tabindex="0"
  >
    List
  </button>
  <button
    id="tab-map"
    type="button"
    role="tab"
    aria-selected="false"
    aria-controls="panel-map"
    tabindex="-1"
  >
    Map
  </button>
</div>
<div id="panel-list" role="tabpanel" aria-labelledby="tab-list" tabindex="0">
  <p>Harbour Street store, open until 20:00.</p>
</div>
<div id="panel-map" role="tabpanel" aria-labelledby="tab-map" tabindex="0" hidden>
  <p>The Harbour Street store is next to the ferry terminal.</p>
</div>
<script>
  const tabs = [...document.querySelectorAll('[role=tab]')];
  const select = (tab) => {
    for (const t of tabs) {
      const selected = t === tab;
      t.setAttribute('aria-selected', String(selected));
      t.tabIndex = selected ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !selected;
    }
    tab.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (event) => {
      const last = tabs.length - 1;
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: last }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select(tabs[(next + tabs.length) % tabs.length]);
    });
  });
</script>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/stores --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-tab-name` no longer fires on those tabs. If you changed the tabs to `<button>` elements, `button-name` checks their names from then on.

## Examples

- Barrier: [`fixtures/site/static/tab-no-name.html`](../../../fixtures/site/static/tab-no-name.html) (store results shown as a list or a map, with two icon-only tabs built from `<span>` elements)
- Correct pattern: [`fixtures/site/static/aria-tab-name-ok.html`](../../../fixtures/site/static/aria-tab-name-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-tab-name` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-tab-name)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [ARIA Authoring Practices: Tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/)
