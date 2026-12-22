---
axe: label-content-name-mismatch
title: Control whose name leaves out its visible text
wcag: [2.5.3]
---

# Control whose name leaves out its visible text

**Rule:** `static/label-content-name-mismatch` · **WCAG:** 2.5.3 · **Tier:** `violation`, or `needs-review` when axe is unsure or the text is drawn in an icon font · **Engine:** `engine-static` (axe-core rule `label-content-name-mismatch`)

## What it catches

A button, link, tab, menu item or other control that shows text on screen, but whose accessible name (the name assistive technology uses) has been replaced with an `aria-label` or `aria-labelledby` that doesn't contain that text. For example, a button that reads "Search" with `aria-label="Find products"`.

axe compares the two ignoring case, punctuation and text in parentheses. The visible text has to appear in the name as one phrase, in the same order:

| Visible text    | Accessible name                  | Result |
| --------------- | -------------------------------- | ------ |
| Read more       | Read more about the Trail runner | passes |
| Add to basket   | Add to basket: Trail runner      | passes |
| Search          | Find products                    | fails  |
| Search products | Products search                  | fails  |

What the rule leaves out:

- Controls without an `aria-label` or `aria-labelledby`. Their name already comes from their text.
- Form fields, whose name comes from a `<label>`. Clear A11Y's [`at/label-in-name`](../at/label-in-name.md) and [`voice/no-match`](../voice/no-match.md) check those.

axe asks a person to check (`needs-review`) when the visible text is a single letter, a symbol or an emoji ("X", "+"), because those can't be compared word for word, and when the control is a switch, checkbox or radio button (or the menu item versions of those), because its visible text may be its current value ("Off") rather than its label.

Clear A11Y then checks each result against the text the page actually draws, because axe reads the text in the HTML:

- When nothing readable is left once text clipped out of view and words drawn in an icon font are set aside (a Material Icons ligature such as "search", or a single letter such as "X" used as a symbol), the result is dropped. The control shows no text label, so 2.5.3 doesn't apply ([Understanding 2.5.3](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html) says text used as a symbol isn't a visible label). An icon-only control's name is still checked by [`voice/no-visible-label`](../voice/no-visible-label.md).
- When part of the text is drawn in an icon font, a `violation` becomes `needs-review`: axe compared the name with the icon's word, which people don't see.
- When the label is in a script written without spaces (Thai, Japanese, Chinese and others) and its words are in the `aria-label` or `aria-labelledby` name, the result is dropped. axe splits words on spaces, so it doesn't find the Thai label "ค้นหา" (search) in the name "ค้นหาสินค้า" (search products), though it is that name's first word. The words are found with `Intl.Segmenter` in the control's language, the same matcher [`at/label-in-name`](../at/label-in-name.md) and [`voice/no-match`](../voice/no-match.md) use. A Thai label that really isn't in the name is still reported.

A font counts as an icon font when its name is a known one (Material Icons and Symbols, Font Awesome, Bootstrap Icons and others) or contains the word "icons", or when a word of four or more letters is drawn about one em wide, which is how a ligature icon looks once its font has loaded.

The usual causes are an `aria-label` added to give "more context" that rewords the button, a visible label that was changed while the `aria-label` wasn't, and a component that sets `aria-label` from a prop.

### Overlap with Clear A11Y rules

[`at/label-in-name`](../at/label-in-name.md) and [`voice/no-match`](../voice/no-match.md) look for the same barrier from the accessibility tree and from what a voice user would say. When more than one of them flags the same control, the report keeps one finding with the evidence of each ([ADR 0005](../../adr/0005-overlapping-rules.md)). Its fix guidance comes from the `at/label-in-name` page, with a link to this one.

## Who it affects

People who use speech input (Voice Control, Dragon) say the words they see: "click Search". If the accessible name is "Find products", nothing happens, and they have to fall back to slower commands. Screen reader users who can also see the screen hear words that don't match what is in front of them, and people who listen to a page with text-to-speech can't tell which button is being read.

## How to fix

The simplest fix is to remove the `aria-label` and let the visible text be the name. If the control needs more context, keep the visible text at the start of the name: add visually hidden text after it, or start the `aria-label` with the same words.

```html
<!-- Before: the name doesn't contain "Search" -->
<button type="submit" aria-label="Find products">Search</button>

<!-- After: the visible text is the name -->
<button type="submit">Search</button>

<!-- After, with extra context that starts with the visible text -->
<button type="submit">Search<span class="visually-hidden"> products</span></button>
```

Change the visible text and the name together. If designers rename a button, search for any `aria-label` on it.

**React:** `aria-label` and `aria-labelledby` are written the same in JSX. Component libraries often have a prop that becomes `aria-label` (for example `label` or `ariaLabel` on an icon button); check that it starts with any text the component shows. **Vue:** nothing differs.

## Correct pattern

A product card. The button has no `aria-label`: visually hidden text after "Add to basket" says which product it is. The link's `aria-label` starts with its visible text, "Read more".

```css
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
```

```html
<article aria-labelledby="shoe-name">
  <h2 id="shoe-name">Trail runner</h2>
  <p>89 euros, sizes 38 to 47.</p>
  <p>
    <button type="button">Add to basket<span class="visually-hidden">: Trail runner</span></button>
  </p>
  <p><a href="/shoes/trail-runner" aria-label="Read more about the Trail runner">Read more</a></p>
</article>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/shoes --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/label-content-name-mismatch` no longer fires on that control. Add `at` and `voice` (`--engines static,at,voice`) to check the related Clear A11Y rules on form fields too.

## Examples

- Barrier: [`fixtures/site/at/label-in-name.html`](../../../fixtures/site/at/label-in-name.html) (a "Search" button renamed "Find products")
- Correct pattern: [`fixtures/site/static/label-content-name-mismatch-ok.html`](../../../fixtures/site/static/label-content-name-mismatch-ok.html) (the code above)
- Correct pattern (Thai, Japanese and Chinese labels inside longer names): [`fixtures/site/voice/no-match-cjk-ok.html`](../../../fixtures/site/voice/no-match-cjk-ok.html)
- Barrier (a Thai label the name leaves out): [`fixtures/site/voice/no-match-thai.html`](../../../fixtures/site/voice/no-match-thai.html)
- Correct pattern: [`fixtures/site/at/label-in-name-rendered-ok.html`](../../../fixtures/site/at/label-in-name-rendered-ok.html) (an icon-font word and a one-letter symbol that are not reported)

## Further reading

- [axe-core rule `label-content-name-mismatch` on Deque University](https://dequeuniversity.com/rules/axe/4.14/label-content-name-mismatch)
- [Understanding SC 2.5.3 Label in Name](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html) (W3C)
- Related Clear A11Y rules: [`at/label-in-name`](../at/label-in-name.md), [`voice/no-match`](../voice/no-match.md) and the opt-in AI judge [`ai/label-in-name`](../ai/label-in-name.md)
