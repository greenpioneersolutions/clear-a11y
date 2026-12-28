---
axe: aria-deprecated-role
title: Deprecated ARIA role
wcag: [4.1.2]
---

# Deprecated ARIA role

**Rule:** `static/aria-deprecated-role` · **WCAG:** 4.1.2 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `aria-deprecated-role`)

## What it catches

An element whose role is one the ARIA specifications have deprecated. axe-core 4.14 knows three:

- `directory`, deprecated in WAI-ARIA 1.2: use a list instead (`<ul>`, or `role="list"`);
- `doc-biblioentry`, deprecated in DPUB-ARIA 1.1: use a list item (`<li>`) inside the bibliography list;
- `doc-endnote`, deprecated in DPUB-ARIA 1.1: use a list item (`<li>`) inside the endnotes list.

`directory` is the one seen on websites: the word sounds right for a staff directory, a store directory or a list of links, so it gets put on the container. The `doc-` roles come from digital publishing and e-book tools.

`role` can list more than one role, and the browser uses the first one it knows, so axe looks at that one. `role="directory list"` is reported; `role="list directory"` isn't, because `list` comes first. Elements hidden from screen readers aren't checked. A role that doesn't exist at all is [`aria-roles`](aria-roles.md).

## Who it affects

Screen reader users may get the wrong structure. Browsers and screen readers don't treat deprecated roles the same way, and support is being removed, so a `directory` may be read as a list in one browser and as nothing in another. When the role is ignored, people lose the "list, 12 items" that tells them how long the list is and lets them skip past it.

## How to fix

Remove the deprecated role and use the element or role that replaced it.

```html
<!-- Before: "directory" is deprecated -->
<div role="directory">
  <ul>
    <li>Ana Lopez, Accounts</li>
    <li>Sam Okafor, Support</li>
  </ul>
</div>

<!-- After: the list is already a list, so the role goes -->
<ul>
  <li>Ana Lopez, Accounts</li>
  <li>Sam Okafor, Support</li>
</ul>
```

For an e-book or publication, keep the container's role and change the entries:

```html
<section role="doc-endnotes" aria-label="Notes">
  <ol>
    <li id="note-1">First published in 1998.</li>
  </ol>
</section>
```

**React:** JSX writes `role` the same way; remove it from the component, or change the role a list component passes down. **Vue:** the same as HTML.

## Correct pattern

A staff directory as a plain list under a heading, with no `role` needed.

```html
<h2>Staff directory</h2>
<ul>
  <li>Ana Lopez, Accounts, extension 201</li>
  <li>Sam Okafor, Customer support, extension 202</li>
  <li>Mei Chen, Warehouse, extension 203</li>
</ul>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/staff --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-deprecated-role` no longer fires on that element. If you replaced a `doc-` role, check that its parent list still holds only list items ([`listitem`](listitem.md), [`list`](list.md)).

## Examples

- Barrier: [`fixtures/site/static/role-directory.html`](../../../fixtures/site/static/role-directory.html) (a staff directory wrapped in `role="directory"`)
- Correct pattern: [`fixtures/site/static/aria-deprecated-role-ok.html`](../../../fixtures/site/static/aria-deprecated-role-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-deprecated-role` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-deprecated-role)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [The `directory` role](https://www.w3.org/TR/wai-aria-1.2/#directory) in WAI-ARIA 1.2 (W3C), marked deprecated there
- [Digital Publishing WAI-ARIA Module 1.1](https://www.w3.org/TR/dpub-aria-1.1/) (W3C)
