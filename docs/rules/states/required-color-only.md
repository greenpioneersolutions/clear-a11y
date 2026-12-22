---
id: states/required-color-only
title: Required field marked by colour alone
engine: engine-states
wcag: [1.4.1]
tier: likely
---

# Required field marked by colour alone

**Rule:** `states/required-color-only` · **WCAG:** 1.4.1 · **Tier:** `likely` · **Engine:** `engine-states`

## What it catches

A form where the labels of required fields differ from the labels of optional fields only by colour, for example required labels in red. This is failure [F81](https://www.w3.org/WAI/WCAG22/Techniques/failures/F81). It needs no AI provider.

The states engine reads each form as the page loads (fields outside any form count as one form). It groups the visible labels of text fields, menus and text areas by whether their field is required (`required` or `aria-required="true"`). A required field's label is reported when all of these are true:

- the form has at least one optional field, and no optional label says "optional" (or the word for it in the label's language, see below);
- the label has no asterisk and no "required" or "mandatory" text (or the word for it in the label's language), in its text, in CSS `::before` or `::after` content, or in a visible hint the field points at with `aria-describedby`;
- it differs from the most common look of the optional labels only by colour: same weight, style, size, font, case, no icon, no underline, no border;
- its text or background is a colour with a name (red, orange, blue...) that the optional labels don't have. Black against grey isn't reported;
- its field isn't `aria-invalid="true"` (a red label may then mean an error, which [`states/error-color-only`](error-color-only.md) covers).

Nothing is reported when fewer than half of the unmarked required labels have the colour: then colour isn't what marks them. Up to 20 forms per page.

### Marker words in other languages

The engine reads the marker words of the label's language, from the nearest `lang` attribute on the label or around it. English words count in every language.

| Language   | Required                                       | Optional                                           |
| ---------- | ---------------------------------------------- | -------------------------------------------------- |
| English    | required, mandatory, compulsory, obligatory    | optional                                           |
| French     | obligatoire, requis (and their other forms)    | facultatif, optionnel (and their other forms)      |
| German     | Pflichtfeld, Pflichtangabe, erforderlich       | optional, freiwillig                               |
| Spanish    | obligatorio, requerido (and their other forms) | opcional, opcionales                               |
| Dutch      | verplicht, verplichte, vereist                 | optioneel, optionele                               |
| Italian    | obbligatorio (and its other forms)             | facoltativo, opzionale (and their other forms)     |
| Portuguese | obrigatório (and its other forms)              | opcional, opcionais, facultativo                   |
| Polish     | wymagane, obowiązkowe (and their other forms)  | opcjonalne, nieobowiązkowe (and their other forms) |

On a page with no `lang` at all, every list counts, because a marker word only ever stops a report. Words are matched whole: "Pflichtfeldnummer" is not "Pflichtfeld". Italian "richiesto" is left out because "richiesta" is also an everyday word for a request.

There is no exemption for a difference in lightness. [Understanding 1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html) says a cue besides colour is needed whatever the contrast when people have to know which colour means what, and "red means required" is that case.

## How it relates to other rules

- [`at/required-cue-missing`](../at/required-cue-missing.md) (3.3.2) reports required fields with no visible cue at all, colour or not. On a form like this one both rules can report the same field: one for the instruction (3.3.2), one for colour (1.4.1).
- [`at/required-not-exposed`](../at/required-not-exposed.md) (1.3.1) reports an asterisk or "required" text the code doesn't expose. A red label alone is not read there.
- The AI judge `ai/color-only` also looks at required-field labels marked only by colour, when an AI provider is set up. This rule makes the same check without one.

## Tier

`likely`: the colour difference is measured, but the form may say which fields are required in a way the engine doesn't read, such as an instruction above the form that names them. An instruction that relies on the colour itself ("fields in red must be filled in") doesn't help: it is the failure.

## Who it affects

People who can't tell red from the text colour (most people with red-green colour blindness see dark red as near black), people with low vision or using high contrast modes, and screen reader users when the field isn't marked `required` in code either. They find out which fields they had to fill in only from the errors after they submit.

## How to fix

Say it in text, and keep the colour as an extra cue:

```html
<label for="name">Full name (required)</label>
<input id="name" autocomplete="name" required />

<label for="phone">Phone number (optional)</label>
<input id="phone" type="tel" autocomplete="tel" />
```

An asterisk works too, when the page explains it above the form ("Fields marked \* are required").

## Evidence

`evidence.html` is the label. `evidence.data` has the form's selector, the colour `channels` that differ (`text`, `background`), the label's `color` and the `optionalColor` of the optional labels.

`evidence.screenshot` is a crop of the label in colour, with the same crop in grayscale to its right, so a reviewer sees what a person who sees no colour sees (`evidence.data.screenshotGrayscale` is `true`). See [grayscale evidence](chart-color-only.md#grayscale-evidence). `evidence.data.grayscale` has the two colours and the greys they become (`grays`), their contrast (`ratio`) and whether they stay 3:1 apart (`survives`). The rule has no lightness exemption, so a label is reported even when `survives` is `true`: "red means required" needs the colour to be known.

## Examples

- Barrier: [`fixtures/site/states/required-color-only.html`](../../../fixtures/site/states/required-color-only.html)
- Correct pattern: [`fixtures/site/states/required-color-only-ok.html`](../../../fixtures/site/states/required-color-only-ok.html)
- Barrier on a German page: [`fixtures/site/states/required-color-only-de.html`](../../../fixtures/site/states/required-color-only-de.html)
- Correct pattern on a German page, with "(Pflichtfeld)" in the labels: [`fixtures/site/states/required-color-only-de-ok.html`](../../../fixtures/site/states/required-color-only-de-ok.html)
