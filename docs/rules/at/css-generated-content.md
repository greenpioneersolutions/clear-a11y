---
id: at/css-generated-content
title: Text inserted with CSS
engine: engine-at
wcag: [1.3.1]
tier: needs-review
---

# Text inserted with CSS

**Rule:** `at/css-generated-content` · **WCAG:** 1.3.1 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A `::before` or `::after` pseudo-element whose CSS `content` adds words:

```css
#opening::after {
  content: ' 8am, seven days a week';
}
```

The rule reads the computed `content` of both pseudo-elements on every visible element (up to the first 3,000 on very large pages) and reports text with at least two letters or digits. It leaves out what is decoration:

- no text, or only spaces (`content: ""` for clearfix, layout and shapes);
- separators, bullets, arrows, quotes and stars, which have no letters (`"/"`, `"›"`, `"•"`, `" *"`);
- counters, `attr()`, `url()` and quote keywords;
- icon fonts: private-use characters (`"\f007"`) and font families such as Font Awesome or Material Icons;
- content marked decorative with an empty alternative: `content: "New" / ""`.

The same text inserted on many elements (one CSS rule) is one finding, listing up to 10 of the elements. Up to 10 findings per page.

## Who it affects

Text in CSS isn't part of the page's content. It disappears when styles are turned off or replaced (reader modes, user style sheets, some high-contrast and simplified views), it can't always be selected, copied or translated, and some assistive technology doesn't read it. If it carries meaning, such as a time, a price or a label, those people lose it.

## Tier

Browsers expose CSS content in the accessibility tree today, and much of it is decoration. Failure [F87](https://www.w3.org/WAI/WCAG22/Techniques/failures/F87) fails only content that carries meaning ([Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html)), which a person has to judge, so the rule is `needs-review`. It asks: "Does this text carry meaning people need?"

## Evidence

`evidence.data` has the inserted text, the pseudo-element, the computed `content` value and the selectors of up to 10 elements that get it.

## How to fix

Put the words in the HTML, and keep CSS content for decoration:

```html
<!-- before -->
<style>
  #opening::after {
    content: ' 8am, seven days a week';
  }
</style>
<p id="opening">We open at</p>
<!-- after -->
<p>We open at 8am, seven days a week.</p>
```

If the content is decoration, give it an empty alternative so screen readers skip it: `content: "★" / "";`.

## Examples

- Barrier: [`fixtures/site/at/css-generated-content.html`](../../../fixtures/site/at/css-generated-content.html)
- Correct pattern: [`fixtures/site/at/css-generated-content-ok.html`](../../../fixtures/site/at/css-generated-content-ok.html)
