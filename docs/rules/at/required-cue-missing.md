---
id: at/required-cue-missing
title: Required field not marked in visible text
engine: engine-at
wcag: [3.3.2]
tier: needs-review
---

# Required field not marked in visible text

**Rule:** `at/required-cue-missing` · **WCAG:** 3.3.2 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

Forms that don't tell people, before they submit, which fields they must fill in. It reads each form of two or more fields (fields outside any form count as one form) and reports two things:

- **A required field with no visible cue.** The field has `required` or `aria-required="true"`, its label has no asterisk and no "required", and the form has either another field that does carry a cue (so this one reads as optional) or another text field, menu or radio group that is neither required nor marked "(optional)" (so nobody can tell them apart).
- **An asterisk nobody explains.** Labels use an asterisk and no visible text on the page says what it means ("\* required", "Fields marked \* are required", "Required fields are marked with an asterisk"). Reported once per form, on its first starred field.

These forms pass:

- Every field is required and none is marked (a sign-in form), or the optional ones say "(optional)" (the [GOV.UK pattern](https://design-system.service.gov.uk/patterns/question-pages/)).
- The page says "All fields are required" or "Fields are required if not otherwise noted".
- The page names the colour the required fields are shown in: "Fields in red must be filled in", "Required fields are shown in red", "Rot markierte Felder müssen ausgefüllt werden", "Les champs en rouge sont obligatoires" (read in English, German, French, Spanish and Dutch). That note is the instruction 3.3.2 asks for. Whether colour alone may show which fields it covers is a separate question under 1.4.1, asked by [`states/required-color-only`](../states/required-color-only.md) ([F81](https://www.w3.org/WAI/WCAG22/Techniques/failures/F81)).
- A lone checkbox ("Remember me") is a yes/no choice that is naturally optional, so it never makes a form look mixed.
- Single-field forms (a search box, a newsletter sign-up).

The rule reads the page before anything is submitted. Telling whether an error message after a submit states a rule no text showed before is a separate check in the states engine, not this rule. Up to 10 per page. The word that marks one label is read in English and in French, German, Spanish, Dutch, Italian, Portuguese and Polish ("obligatoire", "Pflichtfeld", "obligatorio", "verplicht", "obbligatorio", "obrigatório", "wymagane", and their words for optional); sentences about the whole form ("All fields are required", what the asterisk means) are read in English only, except the note that names a colour, which is also read in German, French, Spanish and Dutch.

## Who it affects

People with cognitive or memory disabilities, and everyone else, have to guess which fields they can skip, and find out only from the errors after they submit. Screen magnifier users who see one field at a time can't compare fields to spot a pattern.

## Tier

[Understanding 3.3.2](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html) asks for instructions on required fields ([G83](https://www.w3.org/WAI/WCAG22/Techniques/general/G83), [H90](https://www.w3.org/WAI/WCAG22/Techniques/html/H90)), but how they are given varies: a note at the top of a page the rule doesn't link to the form, a step that says it, or a form where it is obvious. So the rule is `needs-review`. It asks: "Can people tell, before they submit, that this field must be filled in?" or "Does some visible text tell people that the asterisk marks a required field?"

## Evidence

`evidence.html` is the field. `evidence.data` has the `reason` (`no-cue` or `asterisk-unexplained`), the `visibleLabel` and whether the field is `required` in code.

## How to fix

Mark required fields in their label, or mark the optional ones and say that all others are required. If you use an asterisk, explain it once in text before the fields:

```html
<p><span aria-hidden="true">*</span> marks a required field.</p>
<label for="email">Email address <span aria-hidden="true">*</span></label>
<input id="email" type="email" autocomplete="email" required />

<label for="company">Company (optional)</label>
<input id="company" autocomplete="organization" />
```

## Examples

- Barrier: [`fixtures/site/at/required-cue-missing.html`](../../../fixtures/site/at/required-cue-missing.html) (required and optional fields that look the same, and asterisks with no explanation)
- Correct pattern: [`fixtures/site/at/required-cue-missing-ok.html`](../../../fixtures/site/at/required-cue-missing-ok.html)
