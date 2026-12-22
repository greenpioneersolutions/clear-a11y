---
id: at/link-purpose-unclear
title: Link with no purpose and no context
engine: engine-at
wcag: [2.4.4]
tier: likely
---

# Link with no purpose and no context

**Rule:** `at/link-purpose-unclear` · **WCAG:** 2.4.4 · **Tier:** `likely` or `needs-review` · **Engine:** `engine-at`

## What it catches

A link whose name says nothing about where it goes, when the context WCAG accepts doesn't say it either. [Understanding 2.4.4 Link Purpose (In Context)](https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html) lets a link's purpose come from its text plus its programmatically determined context:

- the rest of its sentence, paragraph, list item or table cell (all of the list item, when its paragraph sits inside one, and the list items its list sits in);
- a table header cell associated with its cell (`<th>`, `scope`, `headers`);
- its description (`aria-describedby`, `aria-description`, or a `title` that isn't its name);
- the heading before it (technique [H80](https://www.w3.org/WAI/WCAG22/Techniques/html/H80)).

Text that is only styled to look like a heading (bold, large) is not a heading and gives no context ([`at/fake-heading`](fake-heading.md)).

The rule reports three patterns:

| Pattern                                                                                                                                                                                   | No context at all | Some context                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | --------------------------------- |
| **Symbols only.** The name has no letters or digits: `.`, `»`, `→`.                                                                                                                       | `likely`          | `needs-review`                    |
| **Generic and alone.** The name is a generic phrase ("More", "Click here", "Read more", "Continue", "Go"), and the link isn't already in an `at/link-text-generic` group.                 | `likely`          | no finding (the AI judge can ask) |
| **Hidden completing text.** The visible name is generic or only symbols, and words inside the link that would explain it are hidden with `display:none`, `visibility:hidden` or `hidden`. | `likely`          | `needs-review`                    |

Generic phrases come from the shared list in `@clear-a11y/core`, picked by the link's language (its nearest `lang`): English, plus Spanish ("Más información"), French ("Lire la suite") or German ("Mehr erfahren") on a page in that language. See [`at/link-text-generic`](link-text-generic.md) for how the list is chosen.

Hidden text inside a link is usually meant for screen readers ("Read more<span hidden> about football</span>"). `display:none` and `visibility:hidden` hide it from screen readers too, so the link is still just "Read more". The fix is to hide it only visually (technique [C7](https://www.w3.org/WAI/WCAG22/Techniques/css/C7)).

Not reported:

- links with no name at all: that is axe-core's [`link-name`](../static/link-name.md);
- links named with `aria-label` or `aria-labelledby` (hidden text isn't their name);
- a generic link with any context: whether "Read more" under a heading is clear enough is a judgment for the opt-in AI judge [`ai/link-purpose`](../ai/link-purpose.md);
- specific but unclear names ("Workshop", "HTML") and a link alone in a paragraph after unrelated text (failure F63): also left to the AI judge.

In a scan of several pages, when the scan also visited the page the link opens, the runner adds that page to the evidence (`destinationPages`: address, title and main heading), and the fix suggests link text built from its heading. It never fetches a page that isn't part of the scan, and it doesn't change the tier.

## Who it affects

- Screen reader users who pull up a list of links, or tab from link to link, hear only the name: "More", "full stop", "right arrow".
- Speech-input users have to guess what to say to activate the link.
- People with cognitive disabilities can't tell where the link leads before following it.

## Tier

`likely` when the link has none of the context sources above: the name is measured, and nothing WCAG counts as context is there. `needs-review` (with a yes/no question) for a symbol-only name or hidden completing text when some context exists, because a person has to decide whether that context explains the link.

## How to fix

Name the link for where it goes, or put the explanation in its context:

```html
<!-- Before -->
<p><a href="/sale">More</a></p>
<p>Visit GOV.UK <a href="https://www.gov.uk/">.</a></p>
<a href="/football">Read more<span style="display:none"> about football</span></a>

<!-- After: descriptive link text -->
<p><a href="/sale">Winter sale: 20% off until Sunday</a></p>
<p>Visit the <a href="https://www.gov.uk/">GOV.UK website</a>.</p>

<!-- After: visually hidden (not display:none) completing text -->
<a href="/football">Read more<span class="visually-hidden"> about football</span></a>

<!-- After: context in the same sentence -->
<p>Everything is 20% off until Sunday. <a href="/sale">Read more</a></p>
```

## Examples

- Barrier: [`fixtures/site/at/link-purpose-unclear.html`](../../../fixtures/site/at/link-purpose-unclear.html), plus a lone "Más información" in [`fixtures/site/at/link-text-generic-es.html`](../../../fixtures/site/at/link-text-generic-es.html) and a lone "Lire la suite" in [`fixtures/site/at/link-text-generic-fr.html`](../../../fixtures/site/at/link-text-generic-fr.html)
- Correct pattern: [`fixtures/site/at/link-purpose-unclear-ok.html`](../../../fixtures/site/at/link-purpose-unclear-ok.html)
- External: ACT rule [5effbb](https://www.w3.org/WAI/standards-guidelines/act/rules/5effbb/) Failed Examples 1 to 3, and the GDS "Link contains only a full stop" page.
