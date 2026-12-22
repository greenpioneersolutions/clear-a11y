---
axe: summary-name
title: Details summary without a name
wcag: [4.1.2]
---

# Details summary without a name

**Rule:** `static/summary-name` · **WCAG:** 4.1.2 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `summary-name`)

## What it catches

A `<summary>` with no name. The `<summary>` is the part of a `<details>` element that people click or press to open and close it, so browsers expose it as a control, and a control needs a name. axe accepts a name from any of these:

- text inside the `<summary>` that screen readers can read;
- `aria-label`;
- `aria-labelledby`, pointing at text;
- a `title` attribute.

The usual causes are summaries that show only an icon (an "i" for more information, a chevron, three dots for more options) with the icon hidden from screen readers or drawn with CSS, and summaries whose text comes from data that turned out to be empty.

Only the first `<summary>` of each `<details>` is checked, since it is the only one that opens and closes it. A `<details>` with no `<summary>` gets a default one from the browser ("Details"), so it isn't reported.

axe only checks that a name is there. Whether the name says what opening it shows is for a person to judge.

## Who it affects

Screen reader users hear "collapsed" with nothing to say what it opens, and have to open it to find out. Voice control users can't say its name to press it. People who use the summary's text to scan a page of questions and answers lose that too.

## How to fix

Put words in the `<summary>` that say what it opens. When it must show only an icon, give it an `aria-label`.

```html
<!-- Before: the icon is hidden from screen readers, so the summary has no name -->
<details>
  <summary>
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">…</svg>
  </summary>
  <p>We deliver from Monday to Saturday.</p>
</details>

<!-- After: visible words -->
<details>
  <summary>Delivery days</summary>
  <p>We deliver from Monday to Saturday.</p>
</details>

<!-- Or, if it must stay an icon -->
<details>
  <summary aria-label="Delivery days">
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">…</svg>
  </summary>
  <p>We deliver from Monday to Saturday.</p>
</details>
```

Also:

- **Prefer visible words** over `aria-label`: everyone can read them, and voice control users can say them.
- **Text drawn with CSS** (`::before` content or a background image) is not a reliable name. Put the words in the HTML.
- **Don't put other controls** (links, buttons, form fields) inside a `<summary>`. Pressing them would also open and close the `<details>`, and screen readers may not reach them.

**React and Vue:** the element and attributes are the same. When the summary text comes from data, render a fallback label rather than an empty `<summary>`.

## Correct pattern

A question and answer, with the question as the summary's text.

```html
<details>
  <summary>Delivery and returns</summary>
  <p>We deliver from Monday to Saturday. You can send anything back within a month.</p>
</details>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/help --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/summary-name` no longer fires on that summary.

## Examples

- Barrier: [`fixtures/site/static/summary-no-name.html`](../../../fixtures/site/static/summary-no-name.html) (a summary that shows only an icon hidden from screen readers)
- Correct pattern: [`fixtures/site/static/summary-name-ok.html`](../../../fixtures/site/static/summary-name-ok.html) (the code above)

## Further reading

- [axe-core rule `summary-name` on Deque University](https://dequeuniversity.com/rules/axe/4.14/summary-name)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [The details element in the HTML standard](https://html.spec.whatwg.org/multipage/interactive-elements.html#the-details-element) (WHATWG)
