---
id: at/link-text-generic
title: Same generic link text for different destinations
engine: engine-at
wcag: [2.4.4]
tier: likely
---

# Same generic link text for different destinations

**Rule:** `at/link-text-generic` · **WCAG:** 2.4.4 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

Two or more links with the same generic name ("Click here", "Read more", "More", "Here", "Learn more", "Details"...) that go to different places, when nothing in their programmatically determined context tells them apart.

The generic phrases come from one shared list in `@clear-a11y/core` (`GENERIC_LINK_PHRASES`), with English, Spanish, French and German phrases ("Leer más", "En savoir plus", "Weiterlesen"). The engine picks the list by the link's language: the `lang` of the nearest element that has one, usually `<html lang>`. A page in Spanish, French or German is checked with its own list plus the English one. A page with no `lang`, or in another language, is checked with the English list only, because a phrase that is generic in one language can be an ordinary word in another (German "hier" is French for "yesterday"). Accents don't matter: "Leer mas" counts as "Leer más".

The engine groups generic links by their accessible name plus their programmatically determined context:

- the rest of the text in the same paragraph, list item or table cell (all of the list item, when the link's paragraph sits inside one);
- the text of the list items their list sits in ("Shipping" above a nested "More");
- the table header cells associated with their cell (`<th>`, `scope`, `headers`; a row label in a `<td>` is not a header, ACT rule [5effbb](https://www.w3.org/WAI/standards-guidelines/act/rules/5effbb/) Failed Example 6);
- their description (`aria-describedby`, `aria-description`, or a `title` that isn't the name);
- the nearest heading before the link. Text only styled to look like a heading is not one.

A group whose links point to two or more different URLs is reported, one finding per link. URLs are compared after small normalization (lower-case host, no trailing slash, no `index.html`, no tracking parameters such as `utm_*`), so the same page written two ways counts once; links with no `href` or a `javascript:` URL are left out. Links whose `aria-label` or `aria-labelledby` makes the name specific ("Read more about the 2025 annual report") have a different name and aren't grouped.

The same check for names that aren't generic ("Contact us" twice, to two offices) is [`at/link-same-name-different-destination`](link-same-name-different-destination.md), at `needs-review`. A single generic link with no context at all is [`at/link-purpose-unclear`](link-purpose-unclear.md). Whether a single "Read more" link is clear enough in its sentence is a judgment call for the AI layer's `ai/link-purpose` judge.

In a scan of several pages, the runner adds each destination the scan also visited to the evidence (`destinationPages`: address, title and main heading), and the fix suggests link text built from those headings ("Annual report 2025" for a "Read more" that opens that page). It never fetches a page that isn't part of the scan, and it doesn't change the tier.

## Who it affects

- Screen reader users who pull up a list of links, or tab from link to link, hear "Read more, Read more, Read more" with no way to tell the destinations apart.
- Speech-input users who say "click Read more" get a list of identical choices.

## Tier

`likely`: the measurement is exact, but context outside what code reads (an image right before the link, the words next to each link in one long sentence) can occasionally make the purpose clear. [Understanding 2.4.4 Link Purpose (In Context)](https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html) accepts context from the same sentence, paragraph, list item, table cell, associated table header cell or preceding heading (technique [H80](https://www.w3.org/WAI/WCAG22/Techniques/html/H80)); this rule only reports links where none of these differ.

## How to fix

Make the link text say where it goes, or give each link distinguishing context:

```html
<!-- Before -->
<li><a href="/news/new-office">Read more</a></li>
<li><a href="/news/award">Read more</a></li>

<!-- After: descriptive link text -->
<li><a href="/news/new-office">We opened a new office</a></li>
<li><a href="/news/award">We won a design award</a></li>

<!-- Or: context in the same list item -->
<li>We opened a new office. <a href="/news/new-office">Read more</a></li>

<!-- In a table: make the row label a row header -->
<tr>
  <th scope="row">Shipping</th>
  <td><a href="/shipping">Details</a></td>
</tr>
```

## Examples

- Barrier: [`fixtures/site/at/link-text-generic.html`](../../../fixtures/site/at/link-text-generic.html) and [`fixtures/site/ai/link-purpose.html`](../../../fixtures/site/ai/link-purpose.html)
- Correct pattern: [`fixtures/site/at/link-text-generic-ok.html`](../../../fixtures/site/at/link-text-generic-ok.html)
- Spanish and French: [`fixtures/site/at/link-text-generic-es.html`](../../../fixtures/site/at/link-text-generic-es.html) ("Leer más") and [`fixtures/site/at/link-text-generic-fr.html`](../../../fixtures/site/at/link-text-generic-fr.html) ("En savoir plus"), with their correct patterns [`link-text-generic-es-ok.html`](../../../fixtures/site/at/link-text-generic-es-ok.html) and [`link-text-generic-fr-ok.html`](../../../fixtures/site/at/link-text-generic-fr-ok.html)
