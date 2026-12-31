---
axe: duplicate-id-aria
title: Id used by more than one element, where a label or ARIA points at it
wcag: [4.1.2]
---

# Id used by more than one element, where a label or ARIA points at it

**Rule:** `static/duplicate-id-aria` · **WCAG:** 4.1.2 · **Tier:** always `needs-review` (axe asks a person to confirm every failure) · **Engine:** `engine-static` (axe-core rule `duplicate-id-aria`)

## What it catches

Two or more elements with the same `id`, when something on the page refers to that id: a `<label for>`, or an ARIA attribute that points at other elements, such as `aria-labelledby`, `aria-describedby`, `aria-controls`, `aria-owns`, `aria-activedescendant`, `aria-errormessage` or `aria-details`. A browser that looks up an id takes the first element with it, so every reference lands there, even when it was meant for another copy.

One finding is reported for each repeated id, on the first element that has it. Hidden elements count too. Ids nothing refers to aren't checked by this rule.

The usual cause is a component that hard-codes its ids ("password-hint", "email", "error") and is used more than once on a page, or a block of markup copied and pasted.

axe never reports this rule as a `violation`: it asks a person to confirm every failure, because a repeated id only does harm when a reference ends up at the wrong element. Check where each reference should point.

## Who it affects

Screen reader users hear the wrong text: a field described by another field's hint, a button named by the wrong heading, or a field with no label at all, because its `<label for>` belongs to the first field with that id. Voice control users who say a field's label may land in the wrong field.

## How to fix

Give every element its own id, and point each reference at the right one.

```html
<!-- Before: both hints are "password-hint", so both fields get the first one -->
<p class="hint" id="password-hint">Use at least 12 characters.</p>
<input id="new-password" type="password" aria-describedby="password-hint" />
<p class="hint" id="password-hint">Type the same password again.</p>
<input id="confirm-password" type="password" aria-describedby="password-hint" />

<!-- After: each hint has its own id -->
<p class="hint" id="new-password-hint">Use at least 12 characters.</p>
<input id="new-password" type="password" aria-describedby="new-password-hint" />
<p class="hint" id="confirm-password-hint">Type the same password again.</p>
<input id="confirm-password" type="password" aria-describedby="confirm-password-hint" />
```

**React:** generate ids with `useId()` instead of writing them into a component, and build related ids from it (`` `${id}-hint` ``). **Vue:** Vue 3.5 has `useId()` too; in older versions, take an id prop or build one from a counter. Either way, a component used twice gets two sets of ids.

## Correct pattern

A change-password form where each field's hint has its own id.

```html
<form action="#">
  <div class="group">
    <label for="new-password">New password</label>
    <p class="hint" id="new-password-hint">Use at least 12 characters.</p>
    <input
      id="new-password"
      name="new-password"
      type="password"
      autocomplete="new-password"
      aria-describedby="new-password-hint"
    />
  </div>
  <div class="group">
    <label for="confirm-password">Confirm new password</label>
    <p class="hint" id="confirm-password-hint">Type the same password again.</p>
    <input
      id="confirm-password"
      name="confirm-password"
      type="password"
      autocomplete="new-password"
      aria-describedby="confirm-password-hint"
    />
  </div>
  <button type="submit">Save password</button>
</form>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/account/password --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/duplicate-id-aria` no longer fires for that id.

## Examples

- Barrier: [`fixtures/site/static/duplicate-id-hint.html`](../../../fixtures/site/static/duplicate-id-hint.html) (two password hints that share the id `password-hint`)
- Correct pattern: [`fixtures/site/static/duplicate-id-aria-ok.html`](../../../fixtures/site/static/duplicate-id-aria-ok.html) (the code above)

## Further reading

- [axe-core rule `duplicate-id-aria` on Deque University](https://dequeuniversity.com/rules/axe/4.14/duplicate-id-aria)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- Related rules: [`label`](label.md) for fields with no label, and [`at/hint-not-associated`](../at/hint-not-associated.md) for hints no field points at
