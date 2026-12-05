---
id: widgets/tree-keyboard
title: Tree views work with the keyboard and expose expanded state
engine: engine-widgets
wcag: [2.1.1, 4.1.2]
tier: violation
---

# Tree views work with the keyboard and expose expanded state

**Rule:** `widgets/tree-keyboard` · **WCAG:** 2.1.1, 4.1.2 · **Tier:** `violation` or `needs-review` · **Engine:** `engine-widgets`

## What it catches

Tree views: `role="tree"` with `role="treeitem"` items. The engine:

1. focuses the tree's Tab stop and presses Down Arrow twice, recording the focused item (or the one `aria-activedescendant` points at);
2. on the first closed branch (`aria-expanded="false"`), presses Right Arrow and, if nothing opened, Enter, recording `aria-expanded` and how many items are visible;
3. when no key opened the branch, reloads the page and clicks it, to learn whether it opens at all.

## Who it affects

Keyboard users can't reach files or sections inside a folder that only opens with the mouse. Screen reader users hear "collapsed" for a branch that is open on screen.

## Tier

- `violation`, WCAG [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html): the tree isn't in the Tab sequence; Down Arrow doesn't move and the items aren't tabbable; or a branch opens with a click but with neither Right Arrow nor Enter.
- `violation`, WCAG [4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html): a key opens the branch on screen while `aria-expanded` stays `"false"`.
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

## Examples

- Barrier: [`fixtures/site/widgets/tree-keyboard.html`](../../../fixtures/site/widgets/tree-keyboard.html)
- Correct pattern: [`fixtures/site/widgets/tree-keyboard-ok.html`](../../../fixtures/site/widgets/tree-keyboard-ok.html)
