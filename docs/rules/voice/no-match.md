---
id: voice/no-match
title: Spoken label does not reach the control
engine: engine-voice
wcag: [2.5.3]
tier: likely
---

# Spoken label does not reach the control

**Rule:** `voice/no-match` · **WCAG:** 2.5.3 · **Tier:** `likely` · **Engine:** `engine-voice`

## What it catches

People who use voice control (Dragon, Apple Voice Control, Windows Voice Access) operate a page by saying what they see: "click Email me offers". The software looks for a control whose **accessible name** contains those words. This rule does the same for every visible control on the page: it takes the label a sighted user reads, says "click <label>", and checks the command reaches that control.

The visible label is:

- for buttons, links, tabs and menu items, their own text (each line of a long text counts: on a card, people say the first line);
- for form fields, their `<label>`, the visible text `aria-labelledby` points at, or, when neither exists, the only short text next to the field inside its wrapper (a label that isn't a `<label>`); an empty field's placeholder counts too.

Words are compared after ignoring case, punctuation and spacing, as whole words. A control counts as reached when the words are anywhere in its name, even if other controls match too: voice software then offers it among numbered choices. The finding says what the command reaches instead, if anything.

Icon-only controls and one-character symbols are left to [`voice/no-visible-label`](no-visible-label.md). Controls with no accessible name at all are left to axe-core's `button-name`, `link-name` and `label` rules.

### Overlap with other rules

For buttons and links this is the same barrier as [`at/label-in-name`](../at/label-in-name.md) and axe-core's `label-content-name-mismatch`. When they flag the same element, the runner keeps one finding with the evidence of each ([ADR 0005](../../adr/0005-overlapping-rules.md)). This rule also catches fields whose visible text is not their `<label>`, which neither of the others checks.

## Who it affects

Voice control users, including people with limited hand use, repetitive strain injuries or tremor. Saying "click Email me offers" does nothing, or activates a different control, and they fall back to "show numbers" or a mouse grid.

## Tier

`likely`: the simulation is deterministic, but which nearby text counts as a field's visible label is a heuristic when there is no `<label>`, and [Understanding 2.5.3](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html) leaves room for judgment about which text is the label.

## How to fix

Make the visible text the label, or start the accessible name with it:

```html
<!-- before: the text beside the checkbox is not its label -->
<input id="offers" type="checkbox" aria-label="Marketing consent" /> <span>Email me offers</span>
<!-- after -->
<input id="offers" type="checkbox" /> <label for="offers">Email me offers</label>
```

## Examples

- Barrier: [`fixtures/site/voice/no-match.html`](../../../fixtures/site/voice/no-match.html)
- Correct pattern: [`fixtures/site/voice/no-match-ok.html`](../../../fixtures/site/voice/no-match-ok.html)
