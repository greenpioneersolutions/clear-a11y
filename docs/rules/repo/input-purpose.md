---
title: Input purpose in source (1.3.5)
engine: repo-eslint
wcag: [1.3.5]
---

# Input purpose in source (1.3.5)

**Rules:** `repo/input-purpose/autocomplete-missing` (`likely`), `repo/input-purpose/autocomplete-off` (`needs-review`), `repo/input-purpose/autocomplete-wrong-purpose` (`likely`) · **WCAG:** 1.3.5 · **Engine:** `repo-eslint` (repo scans of React, Preact, Vue and, with `--trust-repo-plugins`, Angular templates)

## What it catches

The same three problems that engine-at finds on a running page, found in your components' source with exact file and line:

- **`autocomplete-missing`**: an `<input>`, `<select>` or `<textarea>` that asks for the user's own data (name, email, phone, address, birthday, password, card details) with no `autocomplete` token, or `autocomplete="on"`. See [`at/autocomplete-missing`](../at/autocomplete-missing.md).
- **`autocomplete-off`**: the same kind of field with `autocomplete="off"`, on the field or its `<form>`. A question, because some fields turn autofill off for a reason. See the [decision](../../decisions/2026-12-20-autocomplete-off-is-a-needs-review-question.md).
- **`autocomplete-wrong-purpose`**: a valid token that names another purpose than the field's label, for example `autoComplete="email"` on a "Phone number" field (failure F107). See [`at/autocomplete-wrong-purpose`](../at/autocomplete-wrong-purpose.md).

The rules use engine-at's own pure functions (`@clear-a11y/engine-at/input-purpose`), so a field gets the same answer in source as on the page. They read the field's label (a wrapping `<label>`, or a `<label for>`/`htmlFor` in the same file), `aria-label`, `placeholder` and `title`, the `<fieldset>` legend (for split fields such as day, month and year of birth), the `lang` around it, `<option>` texts, the field's type and its `name` and `id`.

What source can't show is skipped rather than guessed:

- components such as `<TextField name="email">`: their props don't say what renders (scan the running app, or its Storybook, for those);
- fields with spread props (`{...props}`, `v-bind="attrs"`) or a computed `type` or `autocomplete`;
- fields whose label is an expression (`{t('email')}`): it may be about someone else ("Friend's email");
- disabled, read-only and hidden fields, custom comboboxes (`role="combobox"` or `aria-autocomplete`), and fields inside `<search>` or `role="search"`;
- a wrong purpose that only the field's type or name points to (the runtime check asks about it, with the rendered label in front of it).

Invalid tokens are `jsx-a11y/autocomplete-valid` in source and [`static/autocomplete-valid`](../static/autocomplete-valid.md) on the page.

## Who it affects

People with memory, language, cognitive or motor disabilities rely on the browser to fill in their details. A field without the right token makes them type everything by hand, or fills in the wrong data.

## How to fix

Each finding's `fix` names the exact attribute to add, written the way your source writes it (`autoComplete` in JSX, `autocomplete` in Vue and Angular templates), and `evidence.data.expected` holds the token:

```tsx
<label htmlFor="signup-email">Email address</label>
<input id="signup-email" type="email" name="email" autoComplete="email" />
```

## Examples

- Barrier: [`fixtures/repos/react-sample/src/components/SignupForm.tsx`](../../../fixtures/repos/react-sample/src/components/SignupForm.tsx) (email and name fields with no `autoComplete`)
- Correct pattern: [`fixtures/repos/react-sample/src/components/SignupFormOk.tsx`](../../../fixtures/repos/react-sample/src/components/SignupFormOk.tsx)

How the repo layer works and its limits: [Repo scanning](../../repo-scanning.md).
