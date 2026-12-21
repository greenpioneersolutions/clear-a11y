---
id: states/format-cue-missing
title: Expected format not shown before input
engine: engine-states
wcag: [3.3.2]
tier: needs-review
---

# Expected format not shown before input

**Rule:** `states/format-cue-missing` · **WCAG:** 3.3.2 · **Tier:** `likely` / `needs-review` · **Engine:** `engine-states`

## What it catches

A field that expects its value in a set format, where nothing on the page gives that format before someone types. The engine checks it two ways.

**After submitting (`likely`).** The states engine already submits each form empty and with values a correct form must reject. When the error message for a field states a rule, and the text the field showed before the submit didn't, the field is reported. The rules it reads in error text:

- a length: "at least 8 characters", "the 16 digits", "a 4-digit number"
- a date format: "DD/MM/YYYY", "MM/YY", "in the format ..."
- a character rule: "digits only", "no spaces", "include a number", "a capital letter and a symbol"
- an example value with a digit in it: "for example AB1 2CD"

"Shown before the submit" means the field's visible label, its visible hint (`aria-describedby`), other visible text in its own group, and its placeholder. A rule counts as shown when that text has the same number, the same character class, a date format or a written date, or an example. Errors that name no rule ("Enter your name", "Invalid date of birth") are not reported here.

**Before input (`needs-review`).** Fields whose own markup says they expect a format, with no visible format, example or rule before input:

- a text field with a `pattern` attribute;
- a free-text date: a text field with `autocomplete="bday"` or `cc-exp`, or whose label or name says date, date of birth or expiry. Native `type="date"` inputs and separate day, month and year boxes show their own format and are left alone;
- a password field with a `minlength`.

This half is a question, not a finding: 3.3.2 asks for format instructions where a specific format is needed, and a person decides whether this field is one. Phone, postcode and card fields without a `pattern` are not asked about, because many of them take any common format; the post-submit check still reports them when their error states a rule.

A field reported both ways gets one finding: the `likely` one from the submit.

WCAG references: [Understanding SC 3.3.2 Labels or Instructions](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html) asks for instructions on required formats before input; [G89](https://www.w3.org/WAI/WCAG22/Techniques/general/G89) (expected data format and example) is a sufficient technique.

## Who it affects

Everyone who has to guess a date order or password rule, get it wrong, and try again. People with cognitive disabilities lose the most, and screen reader users have to find and read the error before they can fix the field.

## How to fix

Show the format before input, next to the label, and link it to the field. Repeat it in the error.

```html
<label for="dob">Date of birth</label>
<p id="dob-hint">Use the format DD/MM/YYYY, for example 27/03/2007</p>
<input id="dob" autocomplete="bday" aria-describedby="dob-hint dob-error" />
<p id="dob-error" hidden></p>
```

## Examples

- Barrier: [`fixtures/site/states/format-cue-missing.html`](../../../fixtures/site/states/format-cue-missing.html)
- Correct pattern: [`fixtures/site/states/format-cue-missing-ok.html`](../../../fixtures/site/states/format-cue-missing-ok.html)
