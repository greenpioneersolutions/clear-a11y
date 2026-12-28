---
axe: aria-meter-name
title: Meter without a name
wcag: [1.1.1]
---

# Meter without a name

**Rule:** `static/aria-meter-name` · **WCAG:** 1.1.1 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `aria-meter-name`)

## What it catches

An element given `role="meter"` that has no name. A meter shows a measurement within a known range, such as storage used, battery level, password strength or a score, usually as a filled bar. It is a picture of a number, so it needs a name that says what it measures. axe accepts a name from any of these:

- `aria-label`;
- `aria-labelledby`, pointing at text;
- a `title` attribute.

Text inside the meter doesn't count. A meter never takes its name from its content, and screen readers don't read what is inside it.

The usual cause is a bar drawn with `<div>` elements and CSS, with a line of text above or beside it ("Storage used") that looks like its label but isn't linked to it. A `<label>` doesn't help a `<div>`: it only names form elements, a native `<meter>` among them.

axe only checks elements with `role="meter"` written on them. A native `<meter>` element with no `role` attribute isn't checked by this rule, so give it a `<label>` all the same. Elements hidden from screen readers aren't checked. axe only checks that a name is there; whether it says what is measured is for a person to judge. A meter with no `aria-valuenow` is [`aria-required-attr`](aria-required-attr.md). A bar that shows progress through a task, such as an upload, is a progress bar: see [`aria-progressbar-name`](aria-progressbar-name.md).

## Who it affects

Screen reader users hear "meter" and a number, such as "62", with nothing to say what the number measures or what it is out of. Sighted users read the label next to the bar; screen reader users miss it. Braille display users get the same bare value.

## How to fix

Link the meter to the text that labels it with `aria-labelledby`, or give it an `aria-label` when there is no visible label. Add `aria-valuetext` when the number alone doesn't say enough, such as "62 GB of 100 GB".

```html
<!-- Before: the text above the bar isn't linked to it -->
<p>Storage used</p>
<div class="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="62">
  <div class="meter-fill"></div>
</div>

<!-- After: the meter takes its name from the text -->
<p id="storage-label">Storage used</p>
<div
  class="meter"
  role="meter"
  aria-labelledby="storage-label"
  aria-valuemin="0"
  aria-valuemax="100"
  aria-valuenow="62"
  aria-valuetext="62 GB of 100 GB"
>
  <div class="meter-fill"></div>
</div>
```

Also:

- **Prefer a native `<meter>`** with a `<label>`: `<label for="storage">Storage used</label> <meter id="storage" min="0" max="100" value="62">62 GB of 100 GB</meter>`. The browser exposes the role, the range and the value for you.
- **Show the number as text too,** next to the bar, so people who can't judge a bar's length still get it.
- **A `title` alone** is a weak name: it shows only on mouse hover, so keyboard and touch users never see it.

**React:** JSX writes `aria-labelledby` and `aria-valuetext` the same way. A meter component that takes a `label` prop should render it as text and point `aria-labelledby` at it. **Vue:** the same as HTML.

## Correct pattern

A storage meter named by the text above it, with its value also shown as text.

```html
<div class="storage">
  <p id="storage-label">Storage used</p>
  <div
    id="storage-meter"
    class="meter"
    role="meter"
    aria-labelledby="storage-label"
    aria-valuemin="0"
    aria-valuemax="100"
    aria-valuenow="62"
    aria-valuetext="62 GB of 100 GB"
  >
    <div class="meter-fill"></div>
  </div>
  <p>62 GB of 100 GB</p>
</div>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/account --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-meter-name` no longer fires on that meter.

## Examples

- Barrier: [`fixtures/site/static/meter-no-name.html`](../../../fixtures/site/static/meter-no-name.html) (a storage meter drawn with CSS, below text that isn't linked to it)
- Correct pattern: [`fixtures/site/static/aria-meter-name-ok.html`](../../../fixtures/site/static/aria-meter-name-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-meter-name` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-meter-name)
- [Understanding SC 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) (W3C)
- [WAI-ARIA 1.2: the `meter` role](https://www.w3.org/TR/wai-aria-1.2/#meter)
- [ARIA Authoring Practices: Meter pattern](https://www.w3.org/WAI/ARIA/apg/patterns/meter/)
