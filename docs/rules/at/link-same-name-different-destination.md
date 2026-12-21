---
id: at/link-same-name-different-destination
title: Same link name for different destinations
engine: engine-at
wcag: [2.4.4]
tier: needs-review
---

# Same link name for different destinations

**Rule:** `at/link-same-name-different-destination` · **WCAG:** 2.4.4 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

Two or more links with the same name ("Contact us", "ACT rules", "Price list (PDF)") and the same context that go to different URLs. This is the case of ACT rule [fd3a94](https://www.w3.org/WAI/standards-guidelines/act/rules/fd3a94/) (links with identical accessible names and the same context serve equivalent purposes). Generic names ("Read more", "Click here") are [`at/link-text-generic`](link-text-generic.md)'s job, at `likely`.

Links are grouped by their accessible name plus the context [Understanding 2.4.4](https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html) accepts:

- the text of the list items their list sits in;
- the table header cells associated with their cell (`<th>`, `scope`, `headers`; a row label in a `<td>` is not a header);
- their description (`aria-describedby`, `aria-description`, or a `title` that isn't the name);
- the heading before them (technique [H80](https://www.w3.org/WAI/WCAG22/Techniques/html/H80)).

A group is asked about when its links point to two or more different URLs. URLs are compared after small normalization, so the same page written two ways isn't counted twice: lower-case host, no trailing slash, no `index.html`, no tracking parameters (`utm_*`, `fbclid`, `gclid` and similar), other parameters sorted. The fragment (`#section`) is kept.

Not reported:

- links that share a sentence, paragraph, list item or cell with other text: the words next to each link ("Learn more (About us) and get in touch (About us)") are context this check can't split per link. A link in a paragraph of its own still shares the list item that paragraph sits in: in search results, the result's title and excerpts are context for each section link ("How to fix") under it;
- links with no `href` (a scripted `role="link"`) or a `javascript:` URL: there is no destination to compare;
- names with no letters or digits: [`at/link-purpose-unclear`](link-purpose-unclear.md) reports those.

One question per group, on its first link; the evidence lists every link in the group and every destination. At most 10 groups per page.

## In a scan of several pages

When the scan also visits the pages the links open (they are among the targets, or crawling found them), the runner uses those pages as evidence after the last page. It never fetches a page that isn't part of the scan.

- **Every destination is one page:** the same main heading, the same title, and the same text at the start of the main content (a redirect, or a copy of the page at another address). The links serve one purpose, so the question is dropped and listed under "resolved" in the report, with the pages it compared. Addresses with a fragment (`#hours`) are never settled this way, because two parts of one page can differ.
- **Every destination has its own main heading:** the question stays (two pages can still serve one purpose), but it names the headings: "The 2 links named "Contact us" have the same context and open pages headed "Ghent office" and "Leeds office". Do those pages serve the same purpose?"
- **Some destinations were visited:** the question is unchanged.

Whenever a destination was visited, the evidence lists it under `destinationPages` (address, title and main heading), and the fix suggests link names built from those headings.

## Who it affects

Screen reader users who list the links on a page hear "Contact us, Contact us" with no way to tell which office each one reaches. Speech-input users who say "click Contact us" get a list of identical choices.

## Tier

`needs-review`: two URLs can serve the same purpose (a redirect, a copy of the page, the same form with a different parameter), and ACT fd3a94 passes such links. Only the destination shows whether they do, so a person answers: "Do these links lead to pages that serve the same purpose?"

## How to fix

If the links go to different things, name each one, or give each its own context:

```html
<!-- Before -->
<p>Our office in Ghent:</p>
<p><a href="/ghent">Contact us</a></p>
<p>Our office in Leeds:</p>
<p><a href="/leeds">Contact us</a></p>

<!-- After: names that differ -->
<p><a href="/ghent">Contact the Ghent office</a></p>
<p><a href="/leeds">Contact the Leeds office</a></p>

<!-- After: context in the same paragraph -->
<p>Our office in Ghent: <a href="/ghent">Contact us</a></p>
<p>Our office in Leeds: <a href="/leeds">Contact us</a></p>
```

In a table, mark the cell that names each row as a row header (`<th scope="row">`), so it is associated with the link's cell.

If the links serve the same purpose, answer "yes" and no change is needed.

## Examples

- Barrier: [`fixtures/site/at/link-same-name-different-destination.html`](../../../fixtures/site/at/link-same-name-different-destination.html)
- Correct pattern (parent list items, table row headers, headings, the words next to each link, search results with section links): [`fixtures/site/at/link-same-name-different-destination-ok.html`](../../../fixtures/site/at/link-same-name-different-destination-ok.html)
- Several pages: [`fixtures/site/at/link-destination/`](../../../fixtures/site/at/link-destination/index.html), an offices page whose two "Contact us" links open the Ghent and Leeds office pages.
