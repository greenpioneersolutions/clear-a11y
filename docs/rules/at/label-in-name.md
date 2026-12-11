---
id: at/label-in-name
title: Visible label not in accessible name
engine: engine-at
wcag: [2.5.3]
tier: likely
---

# Visible label not in accessible name

**Rule:** `at/label-in-name` · **WCAG:** 2.5.3 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A control whose visible label is not contained in its accessible name. Only author-supplied names can drift, so the engine checks controls whose name comes from `aria-label` or `aria-labelledby` (read from the accessibility tree). The visible label is the control's rendered text, or its `<label>` text for form fields. Both are compared after ignoring case, whitespace and punctuation, as whole words.

Icon-only controls and one-character symbols ("X", "+", "→") are skipped: whether their name fits is a judgment call for the AI layer.

The parts the browser draws inside a native control, such as the month, day and year fields and the picker button of `<input type="date">`, `time` and `datetime-local`, are skipped too. They live in the browser's own shadow root, so the page can't change them; the input itself is checked like any other field.

### Overlap with axe-core

axe-core 4.14 runs its own `label-content-name-mismatch` rule by default (it is tagged `wcag21a`), so `engine-static` reports it as `static/label-content-name-mismatch`. engine-voice's [`voice/no-match`](../voice/no-match.md) finds the same barrier from what a voice user would say. When two or three of these rules flag the same element in the same page state, the runner keeps **one** finding: the more severe tier (axe's `violation` wins over this rule's `likely`; this rule wins over an axe `needs-review`), with the evidence of both (the accessibility-tree snippet and the visible label from this rule, the HTML snippet from axe). The finding's `evidence.data.alsoReportedBy` lists the rules that were folded in. See [ADR 0005](../../adr/0005-overlapping-rules.md).

The two rules are not identical, so each can still report on its own: axe only checks controls whose role takes its name from content (buttons, links, tabs, menu items) against their own text, while this rule also checks form fields whose `<label>` text differs from their `aria-label`.

## Who it affects

Speech-input users (Dragon, Voice Control) say what they see: "click Search". If the accessible name is "Find products", nothing happens. Screen reader users who can see the screen hear words that don't match it.

## Tier

`likely`: the comparison is deterministic, but [Understanding 2.5.3 Label in Name](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html) leaves room for judgment (for example, which text counts as the label when a control has several pieces of text).

## How to fix

Start the accessible name with the visible text, or drop the `aria-label`:

```html
<!-- before -->
<button aria-label="Find products">Search</button>
<!-- after -->
<button aria-label="Search products">Search</button>
```

## Examples

- Barrier: [`fixtures/site/at/label-in-name.html`](../../../fixtures/site/at/label-in-name.html)
- Correct pattern: [`fixtures/site/at/label-in-name-ok.html`](../../../fixtures/site/at/label-in-name-ok.html)
- Correct pattern (native date and time inputs): [`fixtures/site/at/native-date-time-inputs-ok.html`](../../../fixtures/site/at/native-date-time-inputs-ok.html)
