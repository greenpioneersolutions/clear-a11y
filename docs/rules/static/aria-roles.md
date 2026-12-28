---
axe: aria-roles
title: Role that isn't a real ARIA role
wcag: [4.1.2]
---

# Role that isn't a real ARIA role

**Rule:** `static/aria-roles` · **WCAG:** 4.1.2 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `aria-roles`)

## What it catches

A `role` attribute whose value browsers can't use. The browser ignores it and treats the element as what it is underneath, usually a plain `<div>` or `<span>`, so the role you meant never reaches assistive technology. axe reports:

- a misspelled or made-up role, such as `role="navigaton"`, `role="buton"`, `role="tab-panel"`, `role="dropdown"` or `role="header"`;
- an abstract role: `command`, `composite`, `input`, `landmark`, `range`, `roletype`, `section`, `sectionhead`, `select`, `structure`, `widget` or `window`. These exist only to organize the ARIA specification, and authors must not use them. `role="section"` and `role="input"` are the common ones.

`role` can list more than one role, and the browser uses the first one it knows. So `role="navigaton navigation"` isn't reported, because `navigation` is a valid fallback; an abstract role anywhere in the list is. Upper or lower case doesn't matter. An empty `role` and elements hidden from screen readers aren't checked.

This rule checks that the role exists. Other rules check how it is used: [`aria-deprecated-role`](aria-deprecated-role.md) for roles ARIA has deprecated, [`aria-required-attr`](aria-required-attr.md) for the states a role needs, and [`aria-required-children`](aria-required-children.md) and [`aria-required-parent`](aria-required-parent.md) for roles that must come in a set.

## Who it affects

Screen reader users don't get the structure or control you built. A main menu marked `<div role="navigaton">` isn't a navigation landmark, so people who jump between landmarks to find the menu never reach it, and a "button" marked `role="buton"` is read as plain text with no hint that it does anything. Voice control users can't say "click button" to reach it either.

## How to fix

Correct the spelling, or use a role from the WAI-ARIA list. Better still, use the HTML element that already has the role: `<nav>`, `<button>`, `<section>` with a heading, `<header>`.

```html
<!-- Before: "navigaton" isn't a role, so this is a plain div -->
<div role="navigaton">
  <a href="?section=shoes">Shoes</a>
  <a href="?section=tents">Tents</a>
</div>

<!-- After: the nav element is a navigation landmark without any role -->
<nav aria-label="Main">
  <a href="?section=shoes">Shoes</a>
  <a href="?section=tents">Tents</a>
</nav>
```

Common replacements:

| Written                           | Use instead                                               |
| --------------------------------- | --------------------------------------------------------- |
| `role="navigaton"`, `role="nav"`  | `<nav>` or `role="navigation"`                            |
| `role="buton"`                    | `<button>` or `role="button"`                             |
| `role="tab-panel"`                | `role="tabpanel"`                                         |
| `role="header"`                   | `<header>` or `role="banner"` for the page header         |
| `role="section"`                  | `<section>` with a heading, or `role="region"` and a name |
| `role="input"`, `role="dropdown"` | `<input>`, `<select>`, or a role such as `textbox`        |

**React:** JSX writes `role` the same way. A typed role prop (`React.AriaRole`) suggests valid roles in your editor, and `eslint-plugin-jsx-a11y`'s `aria-role` rule catches invalid ones. **Vue:** the same as HTML.

## Correct pattern

A shop's main menu as a `<nav>` element, which is a navigation landmark with no `role` needed.

```html
<nav aria-label="Main">
  <ul>
    <li><a href="?section=shoes">Shoes</a></li>
    <li><a href="?section=tents">Tents</a></li>
    <li><a href="?section=sale">Sale</a></li>
  </ul>
</nav>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/ --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-roles` no longer fires on that element. A role that now works may bring new checks with it, such as the states or child roles it needs, so look at the whole scan.

## Examples

- Barrier: [`fixtures/site/static/role-misspelled.html`](../../../fixtures/site/static/role-misspelled.html) (a shop's main menu marked `role="navigaton"`)
- Correct pattern: [`fixtures/site/static/aria-roles-ok.html`](../../../fixtures/site/static/aria-roles-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-roles` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-roles)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [Definitions of roles](https://www.w3.org/TR/wai-aria-1.2/#role_definitions) in WAI-ARIA 1.2 (W3C), the full list of roles
- [Abstract roles](https://www.w3.org/TR/wai-aria-1.2/#abstract_roles) in WAI-ARIA 1.2 (W3C)
