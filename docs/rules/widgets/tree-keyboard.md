---
id: widgets/tree-keyboard
title: Tree views work with the keyboard and expose names and states
engine: engine-widgets
wcag: [2.1.1, 4.1.2]
tier: violation
---

# Tree views work with the keyboard and expose names and states

**Rule:** `widgets/tree-keyboard` · **WCAG:** 2.1.1, 4.1.2 · **Tier:** `violation`, `likely` or `needs-review` · **Engine:** `engine-widgets`

## What it catches

Tree views: `role="tree"` with `role="treeitem"` items. The engine:

1. as the page loads, reads each visible item's name sources (text, `aria-label`, `aria-labelledby`, `title`, image `alt`, CSS-generated content) and its `aria-selected`, class and inline style;
2. focuses the tree's Tab stop and presses Down Arrow twice, recording the focused item (or the one `aria-activedescendant` points at) and, again, each item's `aria-selected`, class and inline style;
3. on the first closed branch (`aria-expanded="false"`), presses Right Arrow and, if nothing opened, Enter, recording `aria-expanded` and how many items are visible;
4. when no key opened the branch, reloads the page and clicks it, to learn whether it opens at all.

## Who it affects

Keyboard users can't reach files or sections inside a folder that only opens with the mouse. Screen reader users hear "collapsed" for a branch that is open on screen, an empty "tree item" for an item shown only as an icon, and the old item as "selected" after the selection has moved on screen.

## Tier

- `violation`, WCAG [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html): the tree isn't in the Tab sequence; Down Arrow doesn't move and the items aren't tabbable; or a branch opens with a click but with neither Right Arrow nor Enter.
- `violation`, WCAG [4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html): a key opens the branch on screen while `aria-expanded` stays `"false"`; or a visible item has no name at all. WAI-ARIA 1.2 requires a name for `treeitem`. The check is cautious: any text inside the item (its child items included), any `aria-label`, `aria-labelledby`, `title` or image `alt` inside it, or any CSS-generated content counts as a name, so only an item with none of these is reported.
- `likely`, WCAG 4.1.2: Down Arrow moves the selected look to another item while `aria-selected="true"` stays where it was. "Selected look" is the class and inline style the `aria-selected="true"` item had when the page loaded, before anything had focus, and the looks must swap between the two items, so a focus style is not taken for a selection. It is `likely`, not `violation`, because a class that only marks focus can't be ruled out in every case.
- `needs-review`: every item is its own Tab stop and Down Arrow does nothing, or a branch opens with Enter but not with Right Arrow (operable, but not the APG tree view pattern).

## How to fix

```html
<ul role="tree" aria-label="Shared files">
  <li role="treeitem" aria-expanded="false" tabindex="0">
    <span>Documents</span>
    <ul role="group">
      <li role="treeitem" tabindex="-1">Budget.xlsx</li>
    </ul>
  </li>
</ul>
```

Keep one Tab stop. Up and Down Arrow move between visible items, Right Arrow opens a closed branch (or moves into an open one), Left Arrow closes it (or moves to the parent), and `aria-expanded` always matches what is shown. See the [APG tree view pattern](https://www.w3.org/WAI/ARIA/apg/patterns/treeview/).

Give an icon-only item a name: visible text next to the icon, or `aria-label` on the item. When the tree has a selection, set `aria-selected` in the same code that moves the selected look, or draw the look from the attribute so the two can't disagree:

```css
[role='treeitem'][aria-selected='true'] {
  background: #dbe7f7;
}
[role='treeitem'][aria-expanded='false'] > [role='group'] {
  display: none;
}
```

## Examples

- Barrier: [`fixtures/site/widgets/tree-keyboard.html`](../../../fixtures/site/widgets/tree-keyboard.html)
- Correct pattern: [`fixtures/site/widgets/tree-keyboard-ok.html`](../../../fixtures/site/widgets/tree-keyboard-ok.html)
- Barrier (4.1.2: stale `aria-expanded`, an unnamed item, stale `aria-selected`): [`fixtures/site/widgets/tree-state.html`](../../../fixtures/site/widgets/tree-state.html)
- Correct pattern: [`fixtures/site/widgets/tree-state-ok.html`](../../../fixtures/site/widgets/tree-state-ok.html)
