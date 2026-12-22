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

Destinations are read from `href` on HTML and SVG links (`xlink:href` too), and from a scripted `role="link"` with no `href` whose inline `onclick` assigns a fixed address to the page: `location = '/contact'`, `location.href = "/contact"` or `window.location = '/contact'`. Only `http` and `https` addresses count, and an address built at run time (`'/item?id=' + id`) is not read.

### Links that share one paragraph

ACT fd3a94 counts the whole paragraph as the context of each link in it, so two same-name links in one paragraph have the same context. Most such pairs in ACT's examples go to pages that serve the purpose the words next to each link give ("Learn more (About us) and get in touch (About us)"), so a shared paragraph is asked about only when:

- **one page, different parameters:** every link opens the same page and only the query differs (`contact-us?page=1`, `contact-us?page=2`). Only the page can show whether the parameter changes what it is for (ACT fd3a94 Failed Example 1). The evidence says `sharedParagraph: "same-page"`;
- **side by side on one site:** the links follow each other with no words between them, so nothing in the sentence belongs to one link more than the other (Failed Examples 7 and 8). The evidence says `sharedParagraph: "side-by-side"`. Same-name links side by side to two different sites ("We are on social media: ACT rules ACT rules", Passed Example 9) are left out: they are more often two places for one thing.

A `<div>` or other element with text of its own counts as a paragraph here, as a `<p>` does.

Not reported:

- other links that share a sentence, paragraph, list item or cell with other text, such as words between two links to separate pages. A link in a paragraph of its own still shares the list item that paragraph sits in: in search results, the result's title and excerpts are context for each section link ("How to fix") under it;
- links in separate paragraphs, list items or cells that each hold other text: that text is context this check can't compare;
- links with no destination it can read (a scripted link whose handler builds the address, or a `javascript:` URL);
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

<!-- Before: one sentence, one page, two parameters -->
<p>
  Questions? <a href="/contact?office=ghent">Write to us</a> or
  <a href="/contact?office=leeds">Write to us</a>.
</p>

<!-- After -->
<p>
  Questions? <a href="/contact?office=ghent">Write to the Ghent office</a> or
  <a href="/contact?office=leeds">write to the Leeds office</a>.
</p>
```

In a table, mark the cell that names each row as a row header (`<th scope="row">`), so it is associated with the link's cell.

If the links serve the same purpose, answer "yes" and no change is needed.

## Examples

- Barrier (each link alone in its paragraph, table cells without row headers, one sentence to one page with two parameters, side by side in one paragraph): [`fixtures/site/at/link-same-name-different-destination.html`](../../../fixtures/site/at/link-same-name-different-destination.html)
- Correct pattern (parent list items, table row headers, headings, the words next to each link in a `<p>` or a `<div>`, side by side to one place, search results with section links): [`fixtures/site/at/link-same-name-different-destination-ok.html`](../../../fixtures/site/at/link-same-name-different-destination-ok.html)
- Several pages: [`fixtures/site/at/link-destination/`](../../../fixtures/site/at/link-destination/index.html), an offices page whose two "Contact us" links open the Ghent and Leeds office pages.
