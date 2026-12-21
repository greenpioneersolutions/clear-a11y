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
- for form fields, their `<label>`, the visible text `aria-labelledby` points at, or, when neither exists, the only short text next to the field inside its wrapper (a label that isn't a `<label>`);
- for a field named by `aria-label` with none of those, the short text that sits where its label goes, even though nothing connects it to the field (see "Labels that aren't wired up" below);
- an empty field's placeholder, when nothing else is shown.

The label is read as the page draws it: text clipped out of view (the "visually hidden" pattern) or moved off the page is left out, CSS `::before`/`::after` text counts, and a word drawn in an icon font (a Material Icons ligature such as "search") is an icon, not something to say. A hint in parentheses at the end ("Search by date (YYYY-MM-DD)") is also tried without it, since people leave it out and [Understanding 2.5.3](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html) lets the name leave it out too.

For a menu item, the keyboard shortcut it shows after its command ("Rename F2", "Save Ctrl+S", "New window ⇧⌘N") is also left out: people say the command, not its keys, and the finding's command is "click Rename".

### Labels that aren't wired up

Many forms put the label in a `<div>` or `<span>` beside the field, or in a grid cell of its own, and give the field an `aria-label`. Neither axe-core nor [`at/label-in-name`](../at/label-in-name.md) compare those: the field has no `<label>` text. A voice user still reads the text and says it. For a field named by `aria-label`, with no `<label>`, no `aria-labelledby` and no text in its own wrapper, this rule reads the layout around it and takes the nearest short text (at most 8 words and 60 characters):

- before the field on its line (to its left, or to its right on a right-to-left page), up to 320px away, or just above it, up to 48px above and over its column;
- for a checkbox, radio button or switch, the text just after it on its line comes first, where its label usually sits.

Headings, legends, table headers, alerts and live regions, text the field's `aria-describedby` points at, text inside another control, a `<label>` that belongs to another control, text in another list item or table row than the field (the task above an edit field in a to-do list), and text past another control (the "Day" label of the field before) are never the field's label. When the field's placeholder is in its name, the nearby text is taken to be something else.

The finding is `likely` when one text clearly belongs to the field: it is within 40px beside it or 24px above it, no other text is within 16px of the same distance, and it is not in another table cell than the field (in a table, the text beside a field is often the row's item, and the column header is the label). Otherwise it is `needs-review` and asks whether that text is the field's label. Its `evidence.data.labelSource` is `nearby`, and `labelAmbiguous` says which case it is. The fix is to make the text the field's `<label>`, which also connects them for screen readers (1.3.1).

### How words are compared

Words are compared after ignoring case, punctuation and spacing, as whole words. Japanese, Chinese, Thai, Lao, Khmer and Burmese are written without spaces, so text in those scripts is split into words with the browser's word segmenter (`Intl.Segmenter`) in the control's language (its nearest `lang`): "検索" (search) is a word of "商品を検索" (search products), "搜索" of "搜索商品" and "ค้นหา" of "ค้นหาสินค้า". Because a segmenter can split the same characters differently inside a longer text, the label's characters also count when they start or end on a word boundary of the name. Text in other scripts is split on spaces. engine-at uses the same matcher, and the eight-word limit on one spoken phrase counts these words too.

A control counts as reached when the words are anywhere in its name, even if other controls match too: voice software then offers it among numbered choices. The finding says what the command reaches instead, if anything: `evidence.data.reaches` lists their selectors, and `evidence.data.reachedControls` gives each one's `selector`, `role` and accessible `name` in the same order. Its `evidence.announcement` is the command it tested ("click Email me offers"), and its fix suggests a name that starts with the visible label (also in `evidence.data.suggestedName`): "Search" named "Find products" gets "Search products". The HTML report shows the command as "Voice command", what it reached instead as "What it reached", and the suggestion as "Suggested name".

Icon-only controls and one-character symbols are left to [`voice/no-visible-label`](no-visible-label.md), which reports them under 2.4.6, not 2.5.3: they show no text label. Controls with no accessible name at all are left to axe-core's `button-name`, `link-name` and `label` rules.

### Overlap with other rules

For buttons and links this is the same barrier as [`at/label-in-name`](../at/label-in-name.md) and axe-core's `label-content-name-mismatch`. When they flag the same element, the runner keeps one finding with the evidence of each ([ADR 0005](../../adr/0005-overlapping-rules.md)). This rule also catches fields whose visible text is not their `<label>` (text beside them, or a placeholder), which neither of the others checks.

## Who it affects

Voice control users, including people with limited hand use, repetitive strain injuries or tremor. Saying "click Email me offers" does nothing, or activates a different control, and they fall back to "show numbers" or a mouse grid.

## Tier

`likely`: the simulation is deterministic, but which nearby text counts as a field's visible label is a heuristic when there is no `<label>`, and [Understanding 2.5.3](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html) leaves room for judgment about which text is the label.

`needs-review` in two cases, with a yes/no question: the label is a placeholder (a hint inside the field more than a label), or it is text near a field that nothing connects to it and another text is about as close, or the nearest text is not right beside it.

## How to fix

Make the visible text the label, or start the accessible name with it:

```html
<!-- before: the text beside the checkbox is not its label -->
<input id="offers" type="checkbox" aria-label="Marketing consent" /> <span>Email me offers</span>
<!-- after -->
<input id="offers" type="checkbox" /> <label for="offers">Email me offers</label>
```

For a menu item, leave the shortcut out of the name and give it in `aria-keyshortcuts`:

```html
<!-- before: says "Change file name", shows "Rename" -->
<li role="menuitem" aria-label="Change file name">Rename <span aria-hidden="true">F2</span></li>
<!-- after: the name is "Rename" -->
<li role="menuitem" aria-keyshortcuts="F2">Rename <span aria-hidden="true">F2</span></li>
```

## Examples

- Barrier: [`fixtures/site/voice/no-match.html`](../../../fixtures/site/voice/no-match.html)
- Barrier (label drawn with CSS): [`fixtures/site/at/label-in-name-css.html`](../../../fixtures/site/at/label-in-name-css.html)
- Barrier (hidden words inside the label): [`fixtures/site/at/label-in-name-hidden-words.html`](../../../fixtures/site/at/label-in-name-hidden-words.html)
- Correct pattern: [`fixtures/site/voice/no-match-ok.html`](../../../fixtures/site/voice/no-match-ok.html)
- Correct pattern (clipped text, icon-font words, a hint in parentheses): [`fixtures/site/at/label-in-name-rendered-ok.html`](../../../fixtures/site/at/label-in-name-rendered-ok.html)
- Barrier (a link named by its web address): [`fixtures/site/voice/no-match-url-name.html`](../../../fixtures/site/voice/no-match-url-name.html)
- Barrier (a menu item renamed, with its shortcut shown beside it): [`fixtures/site/voice/no-match-menu-shortcut.html`](../../../fixtures/site/voice/no-match-menu-shortcut.html)
- Barrier (a field's `<label>` replaced by a different `aria-label`): [`fixtures/site/voice/no-match-field-label.html`](../../../fixtures/site/voice/no-match-field-label.html)
- Barrier (text beside a field that isn't its label, `likely`): [`fixtures/site/voice/no-match-unwired.html`](../../../fixtures/site/voice/no-match-unwired.html)
- Barrier (a placeholder the name leaves out, `needs-review`): [`fixtures/site/voice/no-match-placeholder.html`](../../../fixtures/site/voice/no-match-placeholder.html)
- Correct pattern (text beside fields, a heading above one, a placeholder in the name): [`fixtures/site/voice/no-match-unwired-ok.html`](../../../fixtures/site/voice/no-match-unwired-ok.html)
- Correct pattern (menu items that show a keyboard shortcut): [`fixtures/site/voice/no-match-menu-shortcut-ok.html`](../../../fixtures/site/voice/no-match-menu-shortcut-ok.html)
- Correct pattern (links named by their words, one with a file type added after them): [`fixtures/site/voice/no-match-url-name-ok.html`](../../../fixtures/site/voice/no-match-url-name-ok.html)
- Correct pattern (a field named by its `<label>`, and an `aria-label` that starts with the label): [`fixtures/site/voice/no-match-field-label-ok.html`](../../../fixtures/site/voice/no-match-field-label-ok.html)
- Correct pattern (Japanese, Chinese and Thai labels inside longer names): [`fixtures/site/voice/no-match-cjk-ok.html`](../../../fixtures/site/voice/no-match-cjk-ok.html)
- Barrier (a Thai label the name leaves out): [`fixtures/site/voice/no-match-thai.html`](../../../fixtures/site/voice/no-match-thai.html)
