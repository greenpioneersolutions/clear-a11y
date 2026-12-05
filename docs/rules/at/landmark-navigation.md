---
id: at/landmark-navigation
title: Landmarks a screen reader user cannot tell apart
engine: engine-at
wcag: [1.3.1]
tier: needs-review
---

# Landmarks a screen reader user cannot tell apart

**Rule:** `at/landmark-navigation` · **WCAG:** 1.3.1 · **Tier:** `needs-review` · **Engine:** `engine-at` (virtual screen reader)

## What it catches

The virtual screen reader navigates the page by landmark (banner, navigation, main, complementary, contentinfo, search, form, region) and reports a landmark announced exactly like an earlier one of the same kind: two `<nav>` elements without names are both "navigation". The later one is reported, and the earlier ones are listed in `evidence.data.same`. A `<form>` or `region` without an accessible name is skipped: it is not a landmark ([HTML-AAM](https://www.w3.org/TR/html-aam-1.0/), WAI-ARIA), so screen readers don't list it, even though the virtual screen reader says "form".

Found by the **virtual screen reader**: engine-at loads [Guidepup's Virtual Screen Reader](https://github.com/guidepup/virtual-screen-reader) into the page (offline, nothing is fetched) and reads the page the way a screen reader's virtual cursor does. It is a model of a screen reader, not a real one, so this rule never reports a `violation`. Turn it off with `"at": { "virtualScreenReader": false }`.

## Who it affects

Screen reader users jump from landmark to landmark to find the menu, the content or the footer. When two landmarks sound the same, they have to enter each one to find out which is which.

## Tier

`needs-review`: [ARIA landmark guidance](https://www.w3.org/WAI/ARIA/apg/practices/landmark-regions/) asks for a unique name when a landmark role is used more than once, and [Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) covers structure being available to assistive technology, but whether two unnamed landmarks fail depends on context. A person decides.

## How to fix

Name each repeated landmark:

```html
<nav aria-label="Main">...</nav>
<footer>
  <nav aria-label="Footer">...</nav>
</footer>
```

## Examples

- Barrier: [`fixtures/site/at/landmark-navigation.html`](../../../fixtures/site/at/landmark-navigation.html)
- Correct pattern: [`fixtures/site/at/landmark-navigation-ok.html`](../../../fixtures/site/at/landmark-navigation-ok.html)
