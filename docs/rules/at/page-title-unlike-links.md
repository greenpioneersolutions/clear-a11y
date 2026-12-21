---
id: at/page-title-unlike-links
title: Title shares no words with the links that lead to the page
engine: runner
wcag: [2.4.2]
tier: needs-review
---

# Title shares no words with the links that lead to the page

**Rule:** `at/page-title-unlike-links` · **WCAG:** 2.4.2 · **Tier:** `needs-review` · **Engine:** `runner` (the site pass, which sees every page of a scan; it runs when engine-at runs)

## What it catches

A page whose title says something different from what the rest of the site calls it:

```html
<!-- on /help and /help/delivery -->
<a href="/help/returns">Returns and refunds</a>

<!-- /help/returns -->
<title>Our promise – Northwind Gardens</title>
<h1>Returns and refunds</h1>
```

The links that lead to a page are the site's own description of it. One page view can't see them, so the runner checks this after the last page of a scan:

1. On each page, in the default state of the first viewport, it reads every link's address and text (the `aria-labelledby` text, else `aria-label`, else the link's text with image `alt` text, else `title`). Only pages the scan already loaded are read; nothing is fetched.
2. After the last page, it gathers the texts of links on other scanned pages that point at each scanned page. Addresses are compared like the [shared-title check](page-title-duplicate.md): a query string, a fragment, a trailing slash or an index file name don't make another page. Links from a page to itself don't count.
3. It asks about a page when its title has topic words, at least one incoming link text describes the page, and the title shares no word with the page's main heading or with any of those link texts.

Words are compared without case, and without common English words ("the", "and", "our"). A plural matches its singular ("returns", "return"), and a word matches a longer word it starts ("deliver", "delivery") when it has four letters or more. Link texts that only say where a link sits or what it does ("Home", "Read more", "Next") don't describe a page, so they are left out.

When the page already has another title finding (a default title, the site name only, a shared title, a stale route title, or an empty title from axe), this rule adds no second question: that finding gets the link texts instead (see [Evidence](#evidence)).

Scanning one page never fires this rule. Scan several pages that link to each other (a list of URLs, or `--crawl`) to use it.

**In Playwright tests**, the [`@clear-a11y/playwright`](../../playwright.md#page-titles-across-a-test) fixture reads the links of each page the first time it records the page's title, and the reporter runs this check over the pages of every test. Pages and links are taken in address order, since tests finish in any order, so the evidence and the questions are the same in every run. The question is in the report, not in `a11y.findings()`: one test can't see what the other tests' pages link to.

## Who it affects

A screen reader announces the title first when a page opens, and the title names the browser tab and the history entry. Someone who followed a link called "Returns and refunds" and hears "Our promise" can think they reached the wrong page. People with memory or attention difficulties, and anyone with several tabs open, rely on the title to know where they are.

## Tier

`needs-review`. [Understanding 2.4.2 Page Titled](https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html) asks for a title that describes the page's topic or purpose. A title can do that in other words than the links use, and links can be vague, so a person decides. The question shows what the site calls the page: "Links on other pages of this scan call this page "Returns and refunds", and its title is "Our promise – Northwind Gardens". Does the title say what this page is?"

## Evidence

`evidence.data` has the `title`, the main `heading`, `incomingLinks` (for the page: each link text, the pages it is on, at most five, and how many pages use it; at most ten texts, the ones the most pages use first) and `suggestedTitle`, the describing link text the most pages use.

Other title findings get the same `incomingLinks` in their evidence, one entry per page they are about (for a finding that covers several pages, each page in `evidence.data.pages`). Their question starts with the link texts, and their fix suggests a title from them. Their tier, confidence and target don't change: the link texts are evidence for the person or the judge that answers the question, never a reason to drop or settle a finding.

## How to fix

Start the title with what the page is, in the words people followed to get there, then the site name:

```html
<title>Returns and refunds – Northwind Gardens</title>
```

If the title is right and the links are vague or out of date, fix the link text instead, so the links and the title agree.

## Examples

- Barrier (a set of three pages, logged on the returns page): [`fixtures/site/at/page-title-unlike-links/returns.html`](../../../fixtures/site/at/page-title-unlike-links/returns.html)
- Correct pattern: [`fixtures/site/at/page-title-unlike-links-ok/`](../../../fixtures/site/at/page-title-unlike-links-ok/index.html), every page titled with what links call it
