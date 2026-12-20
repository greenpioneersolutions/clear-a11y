---
id: at/required-not-exposed
title: Required field not exposed as required
engine: engine-at
wcag: [1.3.1]
tier: likely
---

# Required field not exposed as required

**Rule:** `at/required-not-exposed` · **WCAG:** 1.3.1 · **Tier:** `likely` / `needs-review` · **Engine:** `engine-at`

## What it catches

A field whose label shows that it is required, when the code doesn't say so. The label shows it with an asterisk at the start or end ("Email \*", "\* Email", also one inserted with CSS `::after`) or with the word "required" or "mandatory". The code says so with the `required` attribute or `aria-required="true"` (on the field, on any radio button of a group, or on the group itself), or with the word "required" in the accessible name.

The rule reads text fields, text areas, menus, lone checkboxes and switches, and radio or checkbox groups (whose label is their `<legend>` or, with no group name, the question shown above them; see [`at/group-not-labelled`](group-not-labelled.md)). Disabled, read-only and hidden fields are skipped. Up to 10 per page.

Marking a field required only with color (a red label) is not read here: that is 1.4.1.

## Who it affects

Sighted users see the asterisk. Screen readers announce the field without "required", or read the asterisk as "star" with no meaning, so screen reader users don't know they must fill it in until an error comes back after they submit.

## Tier

Required fields are expected to be exposed to assistive technology ([Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html), [ARIA2](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA2), [H90](https://www.w3.org/WAI/WCAG22/Techniques/html/H90)).

- `likely` when the cue is hidden from screen readers (an `aria-hidden` asterisk, or "required" in hidden text), or the asterisk isn't explained anywhere on the page.
- `needs-review` when the asterisk is read as part of the name and the page explains it ("Fields marked \* are required"): the information is then available in text, and a person decides whether that is enough. The finding asks.

It is never a `violation`: a script may enforce the field and announce it in a way the page read can't see.

## Evidence

`evidence.html` is the field or group. `evidence.data` has the `cue` (`asterisk` or `word`), the `visibleLabel` as shown and the `spokenLabel` as a screen reader reads it.

## How to fix

Add `required` to the field (or `aria-required="true"` to a custom control or a `role="radiogroup"`), keep the visible marker, and say once above the form what it means:

```html
<p>Fields marked <span aria-hidden="true">*</span> are required.</p>
<label for="full-name">Full name <span aria-hidden="true">*</span></label>
<input id="full-name" name="full-name" autocomplete="name" required />
```

## Examples

- Barrier: [`fixtures/site/at/required-not-exposed.html`](../../../fixtures/site/at/required-not-exposed.html) (a hidden asterisk, an explained asterisk read as "star", and a radio group marked required in its legend)
- Correct pattern: [`fixtures/site/at/required-not-exposed-ok.html`](../../../fixtures/site/at/required-not-exposed-ok.html)
