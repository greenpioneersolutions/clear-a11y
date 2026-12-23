---
id: at/template-text-left
title: Label, name or heading is leftover template text
engine: engine-at
wcag: [2.4.6, 4.1.2]
tier: likely
---

# Label, name or heading is leftover template text

**Rule:** `at/template-text-left` · **WCAG:** 2.4.6, 4.1.2 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A heading, a form field's label, or the name of a button, link or other control that is text left over from a page template or a component library, instead of words about the page. engine-at reads the accessible names in the browser's accessibility tree, so it checks what a screen reader announces, whether the text comes from the element's content, a `<label>`, `aria-label` or `aria-labelledby`.

Three kinds of leftover text are reported:

- **Stand-in words.** Headings: "Heading", "Heading 2", "Title", "Subtitle", "Untitled", "Section title", "Placeholder", "TBD" (the same template words [`at/heading-outline`](heading-outline.md) lists). Field labels: "Label", "Field label", "Input label", "Label text", "Placeholder", "Label 2", "Field 3". Buttons and links: "Button", "Button text", "Button label", "Link text". And "Lorem ipsum…" anywhere.
- **Template variables the page never filled in.** The whole text is `{{label}}`, `{{ section.title }}`, `{% … %}`, `<%= … %>`, `${title}`, `#{name}` or a single-brace `{name}`.
- **What code prints for a missing value.** The whole text is `undefined`, `null`, `NaN`, `[object Object]`, or one of them repeated ("undefined undefined", from a first and last name that were never set).

Only the whole text counts, after spaces are collapsed and a trailing ":" or required "\*" is taken off. "Title deeds", "Headings and labels" and a button named "Label printer settings" start with a template word but say what they are about, so they are not reported.

Each kind of element has its own word list, because some template words are real words elsewhere:

- A field labelled "Title" (Mr, Ms), "Link" (a field for a link to share), "Text", "Input" or "Field" (a converter or a filter builder) is not reported.
- A button named "Label" (apply a label), "Title" (sort by title) or "Heading" (a text editor's toolbar) is not reported. Neither is a link named "Link": test pages and demos use it for links that aren't the point.
- A heading "Todo" or "To do" is not reported: it is the first column of many task boards.
- `undefined`, `null` and `NaN` are matched only as code prints them, so a heading "Nan" (a name) or a menu option "None" stays. A heading or link whose whole text is in `<code>`, `<kbd>`, `<samp>` or `<var>` (a JavaScript reference page about `null`, a template guide about `{{label}}`) is about the keyword itself and is not reported.

Each placeholder heading gets its own finding here. [`at/heading-outline`](heading-outline.md) still lists it in its outline question when that question is asked for another reason, but a placeholder heading no longer asks the question on its own. Template text in the page title is [`at/page-title-default`](page-title-default.md), and placeholder words in alt text are [`at/alt-text-suspicious`](alt-text-suspicious.md).

## Who it affects

- Screen reader users who move from heading to heading hear "heading, Heading 2" and learn nothing about the section.
- Screen reader users who tab through a form hear "Field label, edit text" or "button, Button" and can't tell what to enter or what the button does.
- Voice control users have no meaningful word to say to reach a control named "undefined" or `{{label}}`.
- Everyone else sees the same words, and has to guess from what is around them.

## Tier

`likely`. [Understanding 2.4.6 Headings and Labels](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html) asks that headings and labels describe their topic or purpose, and a template's stand-in words or an unfilled variable can't. When the text is the accessible name of a field or control, it is also the name [Understanding 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) asks for, so those findings cite 4.1.2 too; headings cite 2.4.6 only. The match is exact and these words almost never have a real use, but a page can still use one on purpose (a form that asks for a bookmark's "Label"), so the rule is not a `violation`.

## Evidence

`evidence.axTree` is the element and its parent as the accessibility tree has them, with where the name came from. `evidence.data.kind` is `placeholder`, `token` or `missing-value`, `evidence.data.place` is `heading`, `field` or `control`, and `evidence.data.text` is the leftover text.

## How to fix

Replace the leftover text with words that say what the section is about, what to enter or what the control does:

```html
<!-- before -->
<h2>Heading 2</h2>
<label for="notes">Field label</label>
<textarea id="notes" name="notes"></textarea>
<button type="submit">Button</button>
<!-- after -->
<h2>Workshop times</h2>
<label for="notes">Anything we should know before your first session?</label>
<textarea id="notes" name="notes"></textarea>
<button type="submit">Book your place</button>
```

If the text comes from a variable (`{{ section.title }}`, a link that reads "undefined"), make sure the value is set before the page renders, and give the component a real default or render nothing instead of a placeholder. If a field really asks for a label, say whose label it is ("Bookmark label").

## Examples

- Barrier: [`fixtures/site/at/template-text-left.html`](../../../fixtures/site/at/template-text-left.html)
- Correct pattern: [`fixtures/site/at/template-text-left-ok.html`](../../../fixtures/site/at/template-text-left-ok.html)
