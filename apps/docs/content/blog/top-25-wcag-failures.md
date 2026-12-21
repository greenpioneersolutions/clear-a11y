---
title: The top 25 accessibility failures, and where Clear A11Y stands
description: The 25 most often failed WCAG success criteria, how typical tools and paid platforms handle them, how Clear A11Y handles each one today, and the path to 80% of what a human audit finds.
---

Published 13 December 2026. Updated 14 December 2026 with a cross-check against WebAIM's research, twice on 20 December 2026 and twice on 21 December 2026, with fresh benchmark runs after new checks merged.

**Of the 25 most-failed accessibility checks, Clear A11Y is ahead of typical tools on 24.**

We looked across the open market and the published research on what accessibility audits actually find, then checked it against [WebAIM's 2026 scan of a million home pages](#what-webaims-research-adds). The same 25 WCAG success criteria keep coming up. Most of them are the ones scanners miss and people have to find by hand. This page shows where Clear A11Y stands on each one, what the rest of the market does, and where we're headed.

| Figure   | What it means                                         |
| -------- | ----------------------------------------------------- |
| **86%**  | of known issues found on independent test sites today |
| **52%**  | found by a standard rules scanner on the same sites   |
| **100%** | of our hard failures are real (target: 95% or better) |
| **80%+** | our goal: of what a human audit finds                 |

Our figures are from the 21 December 2026 benchmark run; [How to read these numbers](#how-to-read-these-numbers) explains them.

## The 25 at a glance

Ranked from most to least often failed, grouped by Clear A11Y's status on each. The [full table](#the-top-25-one-by-one) has the detail.

- **Ahead of typical tools (24):** 1.4.3 Contrast (minimum), 4.1.2 Name, role, value, 1.1.1 Non-text content, 1.3.1 Info and relationships, 2.4.4 Link purpose, 2.4.7 Focus visible, 2.1.1 Keyboard, 3.3.2 Labels or instructions, 1.4.11 Non-text contrast, 2.4.3 Focus order, 1.4.10 Reflow, 1.4.4 Resize text, 1.3.2 Meaningful sequence, 1.4.1 Use of color, 2.4.6 Headings and labels, 3.1.1 Language of page, 2.4.2 Page titled, 4.1.3 Status messages, 2.5.3 Label in name, 2.4.1 Bypass blocks, 1.3.5 Identify input purpose, 1.4.5 Images of text, 1.4.13 Content on hover or focus, 1.4.12 Text spacing.
- **On par or in progress (1):** 2.5.8 Target size (minimum).
- **Gap (0):** none.

:::note[What changed later on 21 December]
A third set of checks merged on 21 December 2026 and was measured on `main` the same day. On the independent test sites, recall went from 83.8% to 85.7%, and every hard failure is still real (100%).

- **1.4.5:** a first check for [images of text](/reference/rules/at/image-of-text/). It asks about SVG images that draw words, image links, buttons and headings whose only content is a short, wide picture, banners whose alt text is a printed sentence, file names that say text, and phrases drawn on a canvas. Logos and photos are left out. Found 8 of 9, up from none, against none for the rules scanner.
- **1.4.3:** [placeholders](/reference/rules/visual/placeholder-contrast/), [words added with `::before` and `::after`](/reference/rules/visual/generated-text-contrast/) and gradient text are measured now, and the colors the scanner asks about are measured first. Its open contrast questions on the Before and After site's repaired pages are settled, so noise on those pages fell from 55 findings to 3.
- **Checks with no cases on the test sites yet:** custom checkboxes, radio buttons, switches and sliders and [faint checked states](/reference/rules/visual/state-change-contrast/) (1.4.11), [what widget relationships point at](/reference/rules/widgets/widget-relationships/) (4.1.2), [drag and drop with no keyboard way](/reference/rules/widgets/drag-keyboard/) (2.1.1), [focus rings lost in forced colors mode](/reference/rules/keyboard/focus-not-visible-forced-colors/) (2.4.7), [text drawn inside a box it isn't read with](/reference/rules/at/content-out-of-container/) and [right-to-left text shown out of order](/reference/rules/at/mixed-direction-text/) (1.3.2), color words in six more languages and charts drawn on a canvas (1.4.1), [titles compared with the links to them](/reference/rules/at/page-title-unlike-links/) (2.4.2), and source checks for routes with no title (2.4.2) and a fixed `lang` in translated apps (3.1.1). They show up on our own seeded pages instead, which grew from 465 to 514 issues with every new one found and no findings at all on the correct-pattern pages.

1.4.5 moved from "gap" to "ahead". No other criterion changed status.
:::

:::note[What changed on 21 December]
Two more sets of checks merged on 20 and 21 December 2026 and were measured on `main` on 21 December. On the independent test sites, recall went from 82.4% to 83.8%, and every hard failure is still real (100%).

- **1.1.1:** questions about [text alternatives hidden from screen readers](/reference/rules/at/image-hidden-informative/), [unnamed inline SVGs](/reference/rules/at/svg-no-name/), [canvases with words drawn on them](/reference/rules/at/canvas-no-alternative/) and [background images that carry content](/reference/rules/at/background-image-content/), plus [controls named only by an icon-font character](/reference/rules/at/icon-font-no-name/). Found 33 of 40, up from 27, against 25 for the rules scanner. [Suspicious alt text](/reference/rules/at/alt-text-suspicious/) no longer flags well-named files such as "W3C logo".
- **Checks with no cases on the test sites yet:** chart series told apart only by color (1.4.1), hover content tested with focus too (1.4.13), menus that open far from their control (2.4.3), one focus finding per focus style and arrow-key focus inside widgets (2.4.7), labels that vanish while typing and formats shown only in errors (3.3.2), the browser's own text size setting (1.4.4), unwired labels and Japanese, Chinese and Thai words (2.5.3), the `Content-Language` header (3.1.1) and SVG text contrast (1.4.3). They show up on our own seeded pages instead, which grew from 404 to 460 issues with every new one found and no findings at all on the correct-pattern pages.

1.1.1 moved from "on par" to "ahead": it now finds 8 more of the same cases than the rules scanner, where it found 2 more before. No other criterion changed status.
:::

:::note[What changed later on 20 December]
A second set of checks merged later on 20 December 2026 and was measured on `main` the same evening. On the independent test sites, recall went from 81.5% to 82.4% and every hard failure is now real (100%, up from 98.5%). Most of the new checks have no cases on those sites, so they show up on our own seeded pages instead, which grew from 361 to 404 issues with every new one found and no findings at all on the correct-pattern pages.

- **4.1.2:** [toggle buttons whose state doesn't change](/reference/rules/at/toggle-state-not-updated/), [names that don't follow a changed label](/reference/rules/at/name-not-updated/), and [frames that share a name but show different pages](/reference/rules/static/frame-same-name-different-content/). Found 60 of 61 on the test sites, up from 58.
- **1.3.2:** a question about [columns built from floats row by row](/reference/rules/at/reading-order/) (failure F1). Found 3 of 5, up from 2.
- **2.1.1:** [content that only appears on hover](/reference/rules/keyboard/hover-only-content/), [actions that only work on double-click](/reference/rules/keyboard/double-click-only/) and click handlers set on the whole page.
- **2.4.2, 2.4.1 and 3.1.1:** page titles and repeated menus compared across the pages of a scan, and language switchers pressed, including ones inside menus and language pickers.
- **1.4.12, 1.4.11 and 1.3.5:** text spacing inside shadow roots and frames and over inline `!important` styles, contrast of symbols such as arrows and check marks, and input purpose checked inside web components and in source code.

No criterion changed status. 3.3.2 now finds every case because one GDS case left the list: its search button labels the field, which WCAG accepts (technique G167).
:::

:::note[What changed on 20 December]
Checks merged on 20 December 2026 were measured the same day. The biggest moves on the independent test sites:

- **2.4.4:** [links with no purpose](/reference/rules/at/link-purpose-unclear/) and [same-named links to different places](/reference/rules/at/link-same-name-different-destination/), read with the context around each link. Found 16 of 23, up from 6.
- **2.4.6:** [duplicate](/reference/rules/at/label-duplicate/), [wordless](/reference/rules/at/label-no-text/) and [mismatched](/reference/rules/at/label-purpose-mismatch/) field labels, and one [heading outline question](/reference/rules/at/heading-outline/) per page. Found 6 of 15, up from none.
- **2.4.2:** [default and placeholder titles](/reference/rules/at/page-title-default/), [a second `<title>`](/reference/rules/at/page-title-multiple/) and [titles with only the site name](/reference/rules/at/page-title-site-name-only/). Found 11 of 16, up from 8.
- **1.4.4:** [text that won't grow](/reference/rules/visual/text-not-resizable/) and clipping that starts only at the zoomed layout. Found all 14, up from 10.
- **2.1.1 and 2.4.7:** [custom controls](/reference/rules/widgets/custom-control-keyboard/) and [unmarked tabs, accordions and menus](/reference/rules/widgets/unmarked-widget-keyboard/) tested with Enter and Space, [hover menus the keyboard can't reach](/reference/rules/keyboard/hover-link-unreachable/), and focus changes that only shift pixels. Both now find every case.

Three criteria moved from "gap" to "ahead" because of them: 2.4.4, 2.4.6 and 2.4.2. Three went down: 1.3.2 (4 of 5 to 2 of 5), 2.4.3 (4 of 4 to 3 of 4) and 3.3.2 (5 of 5 to 4 of 5). Each still finds more than a rules scanner on the same pages ([criterion by criterion](#criterion-by-criterion-on-the-same-pages)). The misses are listed in the [benchmark report](/concepts/benchmark-external/).
:::

## Where we are today

**Today we find 86%, 34 points more than a rules scanner.** These numbers come from our public benchmark: independent test sites with known, documented barriers, scored with no AI turned on. Every number below is from the same pages, so they compare directly.

| Tool                                     | Share of known issues found |
| ---------------------------------------- | --------------------------- |
| Standard rules scanner (same test sites) | 52%                         |
| Clear A11Y today (no AI)                 | 86%                         |
| Our goal (of what a human audit finds)   | 80%+                        |

On our own seeded test pages, Clear A11Y finds 96.9%, with no false hard failures.

### What that lead is made of

The extra coverage comes from engines that use the page the way a person does: pressing Tab, opening menus, zooming, resizing and listening to what a screen reader would say. A rules scanner reads the code as written and stops there.

### Where it is thin

We find 88% on the W3C ACT Rules test cases and 90% on the GDS audit pages, but 74% on the W3C Before and After Demonstration, the most realistic of the three (73% on 14 December, 68% earlier on 21 December). The new images-of-text questions won back more than the meaningful-sequence matches its "before" pages lost when a Tab-order check that never looked at reading order stopped counting. Checks that depend on what text _means_ are still our weakest area: we now find more than a rules scanner on link purpose, headings and labels and page titles, but vague or misleading text still needs a person or an AI judge, and images of text are only asked about, not settled. That's the work ahead.

### Criterion by criterion, on the same pages

The same test sites, scored for each of the 25, with every engine and with the rules scanner alone. No AI in either run. Each issue counts under the first criterion its source lists, as in the rules-scanner run, so the two columns compare directly. The [benchmark report](/concepts/benchmark-external/) counts an issue under every criterion it lists, so some of its rows differ.

| Rank | Criterion                        | Known issues on the test sites | Clear A11Y   | Rules scanner alone |
| ---- | -------------------------------- | ------------------------------ | ------------ | ------------------- |
| 1    | 1.4.3 Contrast (minimum)         | 18                             | 16 (89%)     | 18 (100%)           |
| 2    | 4.1.2 Name, role, value          | 61                             | 60 (98%)     | 58 (95%)            |
| 3    | 1.1.1 Non-text content           | 40                             | 33 (82%)     | 25 (62%)            |
| 4    | 1.3.1 Info and relationships     | 38                             | 37 (97%)     | 23 (61%)            |
| 5    | 2.4.4 Link purpose               | 23                             | 16 (70%)     | 6 (26%)             |
| 6    | 2.4.7 Focus visible              | 7                              | 7 (100%)     | 0 (0%)              |
| 7    | 2.1.1 Keyboard                   | 13                             | 13 (100%)    | 2 (15%)             |
| 8    | 3.3.2 Labels or instructions     | 4                              | 4 (100%)     | 0 (0%)              |
| 9    | 1.4.11 Non-text contrast         | none                           | not measured | not measured        |
| 10   | 2.4.3 Focus order                | 4                              | 3 (75%)      | 0 (0%)              |
| 11   | 1.4.10 Reflow                    | 1                              | 1 (100%)     | 0 (0%)              |
| 12   | 1.4.4 Resize text                | 14                             | 14 (100%)    | 5 (36%)             |
| 13   | 1.3.2 Meaningful sequence        | 5                              | 3 (60%)      | 0 (0%)              |
| 14   | 1.4.1 Use of color               | 8                              | 6 (75%)      | 0 (0%)              |
| 15   | 2.4.6 Headings and labels        | 15                             | 6 (40%)      | 0 (0%)              |
| 16   | 3.1.1 Language of page           | 21                             | 19 (90%)     | 15 (71%)            |
| 17   | 2.4.2 Page titled                | 16                             | 11 (69%)     | 8 (50%)             |
| 18   | 4.1.3 Status messages            | none                           | not measured | not measured        |
| 19   | 2.5.3 Label in name              | 16                             | 16 (100%)    | 16 (100%)           |
| 20   | 2.4.1 Bypass blocks              | 5                              | 5 (100%)     | 1 (20%)             |
| 21   | 2.5.8 Target size (minimum)      | 1                              | 1 (100%)     | 1 (100%)            |
| 22   | 1.3.5 Identify input purpose     | 10                             | 10 (100%)    | 10 (100%)           |
| 23   | 1.4.5 Images of text             | 9                              | 8 (89%)      | 0 (0%)              |
| 24   | 1.4.13 Content on hover or focus | none                           | not measured | not measured        |
| 25   | 1.4.12 Text spacing              | 14                             | 14 (100%)    | 13 (93%)            |

Where we tie the scanner on a criterion we rate "ahead" (2.5.3, 1.3.5), the test sites only hold cases a scanner can also see. Our extra checks, such as voice commands and wrong autocomplete purposes, aren't exercised there. On contrast (1.4.3) the scanner scores higher. Both misses are pages on the Before and After site that list failure F24, a text color set with no background color. The scanner alone gets credit for them through its open contrast questions. In the full run they go unmatched, most likely because our pixel check settles those questions as passing ([#188](https://github.com/greenpioneersolutions/clear-a11y/issues/188)). Each ticket asks for test cases that show the difference. Three criteria have no cases on these sites at all.

## The industry

**The industry's automated tools catch about a third of what an audit finds.** Across the market, automated scanning tops out well short of a human audit. The figures below are what the industry reports for itself. They are measured in different ways, so read them as ranges, not a league table.

| What                                 | Measured as                   | Reported figure |
| ------------------------------------ | ----------------------------- | --------------- |
| Typical automated scan               | share of audit barriers found | 30–40%          |
| Best automated claim                 | counted by issue volume       | about 57%       |
| Automation plus guided human testing | best claim in the market      | about 80%       |

- **What scanners are good at:** things that are present or absent in the code: a missing label, missing alt text, invalid ARIA, low contrast in plain CSS.
- **What they leave to people:** anything you have to _do_ to see: keyboard use, focus order, focus visibility, zoom and reflow, what gets announced, and whether text makes sense.
- **How many checks they reach:** agreed automated rules exist for roughly one in three WCAG A and AA success criteria, and most of those only partly.

## What WebAIM's research adds

**WebAIM's million-page scan backs the top of our list.** In February 2026, [WebAIM](https://webaim.org/projects/million/) tested the top 1,000,000 home pages against WCAG 2.2 A and AA with its WAVE scanner. 95.9% had detected failures, and the average page had 56.1 errors, up 10.1% from 2025. Six failure types make up 96% of everything it found, and they have been the same six for seven years. Every one of them sits near the top of our ranking.

| Failure WebAIM detected | Share of home pages | WCAG criteria (our mapping) | Our rank |
| ----------------------- | ------------------- | --------------------------- | -------- |
| Low contrast text       | 83.9%               | 1.4.3                       | 1        |
| Missing alt text        | 53.1%               | 1.1.1                       | 3        |
| Missing form labels     | 51%                 | 1.3.1, 3.3.2, 4.1.2         | 4, 8, 2  |
| Empty links             | 46.3%               | 2.4.4, 4.1.2                | 5, 2     |
| Empty buttons           | 30.6%               | 4.1.2, 1.1.1                | 2, 3     |
| Missing page language   | 13.5%               | 3.1.1                       | 16       |

### What a million pages can't show

WAVE counts only what code can detect, and WebAIM says plainly that a page with no detected errors is not proof of accessibility. Focus, keyboard use, reflow and status messages never show up in these numbers. That blind spot is where 15 of our top 25 live.

### What screen reader users say hurts most

WebAIM's [Screen Reader User Survey #10](https://webaim.org/projects/screenreadersurvey10/) (1,539 people, December 2023 to January 2024) ranked the most problematic things on the web:

1. CAPTCHA
2. Menus, tabs and dialogs that don't behave as expected
3. Links and buttons that don't make sense
4. Screens that change without warning
5. No keyboard access
6. Missing or poor alt text
7. Complex or difficult forms
8. Missing or poor headings

Four of the top five need behavior testing or a person to find. When looking for something on a long page, 71.6% of respondents start by moving through the headings.

### Signals deeper in the data

- Pages that use ARIA average 59.1 errors, against 42 without. 5.7% of pages have an ARIA menu, and 22% of those menus add barriers.
- Custom buttons (`role="button"`) average 4.8 per page, up from 3.6 in 2025. `tabindex` appears 30.4 times per page.
- 17.1% of pages have a skip link, and 1 in 10 of those is broken.
- 41.8% of pages skip heading levels, and 18.1% have more than one `h1`.
- 15.2% of pages have vague link text such as "click here" or "more".
- 10.8% of images that do have alt text have questionable or repetitive alt text.
- A third (33.1%) of form inputs aren't properly labelled.
- Only 19% of tables use valid data table markup.
- ReCAPTCHA is on 9.6% of pages.
- Pages now average 1,437 elements, up 14.3% in a year.

### What we changed because of it

- **Link purpose (2.4.4) moved up from 8 to 5.** Empty links are on 46.3% of pages, and users rank unclear links third.
- **Labels or instructions (3.3.2) moved up from 14 to 8.** Missing form labels are on 51% of pages, and users rank complex forms seventh.
- **Non-text content (1.1.1) moved up from 4 to 3**, ahead of Info and relationships. Missing alt text is WebAIM's second most common failure.
- **Language of page (3.1.1) moved up from 22 to 16.** It's one of WebAIM's six and still fails on 13.5% of pages.
- **Link purpose and labels now count as found by people and tools.** Scanners catch the empty cases. People are still needed for vague or misleading text.
- **Watch list.** Screens that change without warning (3.2.1 and 3.2.2, [#231](https://github.com/greenpioneersolutions/clear-a11y/issues/231)) and CAPTCHA (1.1.1 and 3.3.8, [#232](https://github.com/greenpioneersolutions/clear-a11y/issues/232)) rank high with users but aren't rows in our 25 yet. We already test both 3.2.1 and 3.2.2, including route changes and windows opened on focus and controls inside opened dialogs and panels. Nothing recognizes a CAPTCHA yet.

### Where the data points our work

- **Custom controls.** Growing `role="button"` use and the 22% of ARIA menus that add barriers point at testing controls built from `div`s, not only standard widgets ([#193](https://github.com/greenpioneersolutions/clear-a11y/issues/193), [#189](https://github.com/greenpioneersolutions/clear-a11y/issues/189)).
- **Alt text quality.** Questionable or repetitive alt text on 1 in 10 images is the case a missing-alt rule can't see ([#191](https://github.com/greenpioneersolutions/clear-a11y/issues/191)).
- **Vague links and headings.** Users rank unclear links third and navigate by headings first, so the meaning gaps matter most ([#195](https://github.com/greenpioneersolutions/clear-a11y/issues/195), [#202](https://github.com/greenpioneersolutions/clear-a11y/issues/202)).
- **Broken skip links.** We already follow skip links to where they land. Broken ones should keep showing up as findings ([#206](https://github.com/greenpioneersolutions/clear-a11y/issues/206)).

## Competitors

**Competitors are adding paid AI, but no one publishes how accurate it is.**

### Free rules scanners: about 30–40%

Browser extensions and command-line checkers. Fast and reliable for what they test, but they only read the code as it loads and never use the page.

### Paid testing platforms: up to about 57%

The best published automated figure, counted by issue volume. The newest step is AI-guided tests for keyboard, dialogs, images and controls.

- Cloud-only and priced per seat or by credits
- Accuracy not published
- A person still confirms every AI result
- Claims of "finds the most issues" with no method shown

### Overlay widgets: not a test

Scripts that promise to fix a site automatically. Regulators have fined at least one vendor for false compliance claims, and disabled users report they get in the way of assistive technology.

The best figure anyone claims, about 80%, comes from adding human-guided testing on top of automation. That is the same bar we've set for ourselves. The difference is that ours is open, self-hosted, works with your own AI model, and is published with a benchmark anyone can rerun.

## How Clear A11Y catches what others leave to people

Measure first, judge second. Anything that can be measured is measured in code. AI is used only for questions of meaning, and its answers are never treated as certain on their own. See [Architecture](/concepts/architecture/) for the engines behind each of these.

- **Opens every state.** Menus, dialogs, accordions and forms are opened, filled in and submitted, then tested again.
- **Walks the keyboard.** Presses Tab through the page and compares focus order with what's on screen, checking for a visible focus change at the stops it reaches.
- **Looks at real pixels.** Contrast, reflow at 320 px, enlarged text (an approximation of 200%) and text spacing are measured on the rendered page.
- **Listens like a screen reader.** Records what gets announced when the page updates, and in what order.
- **Speaks like a voice user.** Checks that "click Submit" would reach the right control.
- **Shows how sure it is.** Every finding is marked as a hard failure (`violation`), `likely`, or a quick yes/no question for a person (`needs-review`), with evidence attached.

## The top 25, one by one

**15 of the top 25 are usually found by people. We automate all 15 better than typical tools.**

The ranking combines what audits around the market report most often, cross-checked against WebAIM's 2026 data. Where WebAIM moved a criterion, the row says so. The top 10 are well supported; lower down, neighbouring ranks are close. "Ticket" links to the issue that tracks the remaining work on each criterion, and [#187](https://github.com/greenpioneersolutions/clear-a11y/issues/187) tracks all 25.

| Rank | Criterion                                      | Usually found by | Typical tools                                                                                      | Clear A11Y today                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Status | Ticket                                                                 |
| ---- | ---------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------- |
| 1    | **1.4.3** Contrast (minimum)                   | Tools            | Computed from CSS; text over images and gradients goes to a person.                                | Measures real pixels on the rendered page, including text over images and gradients. Reads modern color syntax (`oklch`, `lab`, `color-mix()` and others) and text inside open shadow roots and same-origin frames. Settles the scanner's open questions about text under or inside an open popup by checking what is drawn on top. Measures placeholder text, words added with `::before` and `::after`, and gradient text, measures the text the scanner asks about first, and suggests the nearest passing color in the fix. Lists text it still couldn't measure (outlined text, or more candidates than its limit) instead of passing it. Also measures text inside SVG charts and diagrams drawn over a solid color, which the scanner can only ask about, and drops the question when the contrast is high enough. | Ahead  | [#188](https://github.com/greenpioneersolutions/clear-a11y/issues/188) |
| 2    | **4.1.2** Name, role, value                    | People and tools | Catch missing names and invalid ARIA. Whether state changes are exposed needs a person or paid AI. | Operates controls, then checks that expanded, selected, pressed and checked states, slider values and active options really change, and that a name follows a changed label (F20). Frames that share a name are opened and compared. Checks what widget relationships point at: a menu button whose popup isn't a menu, combobox suggestions that aren't a listbox, or an active option outside its widget is a hard failure where WAI-ARIA says "must".                                                                                                                                                                                                                                                                                                                                                                  | Ahead  | [#189](https://github.com/greenpioneersolutions/clear-a11y/issues/189) |
| 3    | **1.1.1** Non-text content (up from 4)         | Tools            | Flag missing alt text. Whether it is accurate needs a person.                                      | Same missing-alt checks, plus a check for suspicious alt text such as file and camera names ("likely") that leaves well-named files alone. Asks about text alternatives hidden from screen readers (`aria-hidden`, a presentational role, or `alt=""` with a title), inline SVGs (unless their shapes are named) and canvases with no name, background images that are an element's only content, and gallery pictures whose alt text doesn't change with the picture (F20). Flags controls named only by an icon-font character ("likely"). Asks about charts and diagrams whose alt only names them with no long description nearby, and about alt text that reads like instructions to an AI. Two optional AI judges for alt quality exist, capped at "likely", but neither is measured with a real model yet.         | Ahead  | [#191](https://github.com/greenpioneersolutions/clear-a11y/issues/191) |
| 4    | **1.3.1** Info and relationships (down from 3) | People and tools | Check markup. Headings, lists and tables that are only visual need a person.                       | Checks markup and error links after a real submit. Also finds structure shown only by styling: text styled as a heading, typed bullet lists, table header rows made of data cells, field hints not linked to their field and text inserted with CSS. Checks tables cell by cell (row headers not marked, empty headers, tables inside headers, column headers with no cells, header markup in layout tables) and forms (option groups with no group name, required markers a screen reader doesn't get). All as "likely" or a question, never a hard failure.                                                                                                                                                                                                                                                             | Ahead  | [#190](https://github.com/greenpioneersolutions/clear-a11y/issues/190) |
| 5    | **2.4.4** Link purpose (up from 8)             | People and tools | Flag empty links. Vague link text needs a person.                                                  | Reads the context around each link (its sentence, list, table headers and heading). Flags links with no words (a lone "." or "»"), a generic link ("More") with no context at all, and a generic phrase shared by links in the same context that go to different places; asks when same-named links go to different places. An AI judge exists but isn't measured yet.                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Ahead  | [#195](https://github.com/greenpioneersolutions/clear-a11y/issues/195) |
| 6    | **2.4.7** Focus visible                        | People           | A person, or paid AI reading screenshots.                                                          | Tabs through the page and compares pixels at each focus stop it reaches (up to 100 per page state). No visible change is a hard failure, and so is a script that removes focus as soon as it arrives (failure F55). A change that only moves the same pixels around becomes a question, and focus that lands on something hidden or clipped is "likely". The evidence shows the stop without and with focus and the changed pixels side by side, with the CSS rule that removes the outline, and stops that share a focus style get one finding. Arrow-key focus inside tab lists, menus and other composite widgets is checked too. Asks about focus rings drawn only with a shadow or a background, which disappear in forced colors mode (Windows contrast themes).                                                    | Ahead  | [#192](https://github.com/greenpioneersolutions/clear-a11y/issues/192) |
| 7    | **2.1.1** Keyboard                             | People           | A person, or paid AI.                                                                              | Tests each widget pattern by pressing the keys it should answer to, presses Enter and Space on custom controls that answer a click, and tests tabs, accordions and menus built with no ARIA. Also reports frames whose controls were taken out of the Tab order, links in hover menus the keyboard can't reach, text that only appears on hover, actions that only work on double-click, and click handlers set on the whole page once a real click proves them. Finds drag and drop (sortable lists, boards, drag sliders, drop zones) with no keyboard way to do the same thing, pressing Space, Enter and the arrow keys to check. A scrolling box the browser itself lets you Tab to turns the scanner's hard failure into a question about Safari.                                                                   | Ahead  | [#193](https://github.com/greenpioneersolutions/clear-a11y/issues/193) |
| 8    | **3.3.2** Labels or instructions (up from 14)  | People and tools | Flag missing labels.                                                                               | Also flags fields labelled only by placeholder text, menus labelled only by the option they show, fields with no label at all and option groups with no question shown, and asks about required fields with no visible cue. Types into fields and flags labels and placeholders that vanish while typing ("likely"). Flags format rules (a date format, a length, "digits only") that only appear in the error after a submit, and asks about patterns and free-text dates with no visible format.                                                                                                                                                                                                                                                                                                                        | Ahead  | [#201](https://github.com/greenpioneersolutions/clear-a11y/issues/201) |
| 9    | **1.4.11** Non-text contrast                   | People           | No common rule. A person checks.                                                                   | Measures the contrast of field borders and icon buttons, and of symbols such as arrows and check marks against 3:1 ("likely" when the symbol is all its control shows, otherwise a question). A faint focus indicator becomes a yes/no question. Custom checkboxes, radio buttons, switches and sliders and fields inside web components are measured too, a checked state that changes too faintly is "likely", and controls left with the browser's own styling are left alone.                                                                                                                                                                                                                                                                                                                                         | Ahead  | [#194](https://github.com/greenpioneersolutions/clear-a11y/issues/194) |
| 10   | **2.4.3** Focus order                          | People           | A person, or paid AI.                                                                              | Walks the real Tab order and compares it with where things sit on screen ("likely"), without counting a return from an open submenu as a jump back. Checks that focus moves into dialogs, that Tab and Shift+Tab stay inside them and that focus comes back when they close, including overlays such as lightboxes that have no dialog role. Also reports runs of focus stops nobody can see. Reports menus and panels that open far from their control in the Tab order (failure F85), names the CSS or `tabindex` behind each jump back, and reads right-to-left rows in their own direction.                                                                                                                                                                                                                           | Ahead  | [#196](https://github.com/greenpioneersolutions/clear-a11y/issues/196) |
| 11   | **1.4.10** Reflow                              | People           | Not tested automatically by mainstream tools.                                                      | Renders at 320 px and finds sideways scrolling, overlapping text, text that gets cut off, links and controls that disappear, fixed content pushed off screen, and pinned bars that cover more than half the screen.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Ahead  | [#197](https://github.com/greenpioneersolutions/clear-a11y/issues/197) |
| 12   | **1.4.4** Resize text                          | People and tools | Only check whether zoom is blocked.                                                                | Approximates 200% text (doubles font sizes in a half-width viewport, plus a second 512 px layout on wide screens) and doubles the browser's own text size setting, then finds clipped or cut-off content, including clipping that only starts at the zoomed layout, and names the CSS that fixes the box's size. Also finds text that never reaches 200% (failure F94) and form controls whose text doesn't grow with the page (F80). Asks about blocked zoom shortcuts and links or controls lost at 200%, and answers its own truncation questions when the full text is on the page.                                                                                                                                                                                                                                   | Ahead  | [#198](https://github.com/greenpioneersolutions/clear-a11y/issues/198) |
| 13   | **1.3.2** Meaningful sequence                  | People           | A person.                                                                                          | Compares the order a screen reader speaks with where things are on screen, when flex, grid, floats, positioning or transforms move them; numbered steps read out of order are "likely". Asks about columns built from floats row by row, where a screen reader reads both headlines before either story (failure F1). Finds words typed with spaced-out letters, tables made of spaces and layout tables that read wrong row by row. Asks about text that CSS moves into a box it isn't read with (a badge drawn over the wrong card) and right-to-left words shown out of order inside left-to-right text. Reports show the reading order next to the on-screen order.                                                                                                                                                   | Ahead  | [#199](https://github.com/greenpioneersolutions/clear-a11y/issues/199) |
| 14   | **1.4.1** Use of color                         | People           | Check links inside text only.                                                                      | Finds links told apart from text by color alone (under 3:1 inside a sentence is a hard failure; a link on its own line, or with no hover or focus cue, becomes a question) and form errors shown only by turning red, orange or amber, after a real submit or on a page that loads with its errors. Also finds selected or current items and required fields marked only by color (F81), and asks about fields shown as accepted only in green, color-coded lists and "press the green button" instructions, reading color words in English, French, German, Dutch, Spanish, Portuguese and Italian. Also finds chart lines and bars told apart only by color, including charts drawn on a canvas or built from HTML boxes, and shows color-only findings next to a grayscale copy.                                       | Ahead  | [#200](https://github.com/greenpioneersolutions/clear-a11y/issues/200) |
| 15   | **2.4.6** Headings and labels                  | People           | A person, or paid AI.                                                                              | Catches empty headings, names that are ambiguous for voice users, field labels that repeat, have no words or don't match the field's code, and asks one outline question per page. Guided review shows the heading outline and the form's labels next to those questions. Whether a heading fits its section is still a gap.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Ahead  | [#202](https://github.com/greenpioneersolutions/clear-a11y/issues/202) |
| 16   | **3.1.1** Language of page (up from 22)        | Tools            | Check that a language is set and valid.                                                            | The same check, plus an offline language detector and a check of the script the text is written in, both compared with the page's `lang`. Other language claims (`hreflang`, `content-language`, `og:locale` and the `Content-Language` header) settle borderline cases. Presses language switchers, including ones inside menus and language pickers, and checks that `lang` follows the new language. Lists pages it can't judge (too little text, or a language the detector doesn't know). "Likely" or a question, never a hard failure. Also checks `lang` in `index.html` templates, app layouts and Nuxt's `htmlAttrs` in source code, and asks about one fixed `lang` in an app translated into several languages.                                                                                                | Ahead  | [#209](https://github.com/greenpioneersolutions/clear-a11y/issues/209) |
| 17   | **2.4.2** Page titled                          | People           | Flag a missing title.                                                                              | The same check, plus starter-template and placeholder titles ("React App", "Untitled Document", `{{title}}`) as "likely", and questions about a second `<title>` that fits the page better and pages titled with only the site name. Across a scan, asks one question per title that different pages share, and flags single-page-app route changes that keep the old title ("likely"), also inside Playwright tests. Uses the text of links to a page as evidence for its title, and asks when the title matches none of them. In source code, asks about routes that never set a title (Next.js, React Router, Angular, Vue Router) and flags starter-template titles. Guided review shows every scanned page's title next to the question.                                                                             | Ahead  | [#203](https://github.com/greenpioneersolutions/clear-a11y/issues/203) |
| 18   | **4.1.3** Status messages                      | People           | No tool we found tests this automatically.                                                         | Presses buttons, types into search and counted fields, changes selects and checkboxes, and submits forms empty. Records what assistive tech would announce, matches each message with it, and flags updates that stay silent, including late ones and ones that vanish. Asks when a routine message interrupts (`role="alert"`) or a time warning waits (polite). In your own Playwright tests, checks the message after actions a scan doesn't take, such as a real sign-in or checkout. Timers and loading are not tried on their own yet.                                                                                                                                                                                                                                                                              | Ahead  | [#204](https://github.com/greenpioneersolutions/clear-a11y/issues/204) |
| 19   | **2.5.3** Label in name                        | People           | Compare visible text with the accessible name.                                                     | Also simulates the commands voice-control users speak. Reads the label the way the page draws it (CSS text counts; visually hidden words and icon-font ligatures don't) and suggests a name that fixes it. Reads labels that sit next to a field but aren't wired to it, leaves shown keyboard shortcuts out of menu item names, and matches words in Japanese, Chinese and Thai.                                                                                                                                                                                                                                                                                                                                                                                                                                         | Ahead  | [#205](https://github.com/greenpioneersolutions/clear-a11y/issues/205) |
| 20   | **2.4.1** Bypass blocks                        | Tools            | Check that a skip mechanism exists.                                                                | Follows skip links hop by hop (named in English and seven other languages) and checks where focus lands, including skip links that land before a menu and menus built without navigation markup. A skip link that leads past every menu settles the scanner's open question for the page, and so do content placed before the menu and a button that hides it. Asks when the skip link comes too late in the Tab order. Across a scan, a block of links with no way past it that repeats on other pages becomes "likely", and one found on no other page settles the question.                                                                                                                                                                                                                                            | Ahead  | [#206](https://github.com/greenpioneersolutions/clear-a11y/issues/206) |
| 21   | **2.5.8** Target size (minimum)                | Tools            | Measure size, often switched off by default.                                                       | Measures real geometry with the spacing test. A target that both our rule and axe's flag is reported once. The two GDS links we flagged that the GDS list doesn't name were checked by hand and are real barriers (stacked links about 17 px tall), so they no longer count as false alarms.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | On par | [#207](https://github.com/greenpioneersolutions/clear-a11y/issues/207) |
| 22   | **1.3.5** Identify input purpose               | People           | Check that autocomplete values are valid.                                                          | Works out what each field is for (about 40 purposes, split fields, password and number fields; English, German, French and Spanish labels), flags a missing hint, asks about `off` and flags a hint that names the wrong purpose or contradicts another field's. Reads fields inside web components, and checks source code (JSX, Vue, Angular) with the same rules.                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Ahead  | [#208](https://github.com/greenpioneersolutions/clear-a11y/issues/208) |
| 23   | **1.4.5** Images of text                       | People           | Not tested automatically.                                                                          | Asks about images that seem to show words that could be real text: SVG images that draw text, short wide pictures that are a link's, button's or heading's only content, banners whose alt text is a printed sentence, file names that say text, and phrases drawn on a canvas. Logos, photos, charts and images in a figure are left out. Reads the markup, with no OCR, so each one stays a question; a pixel or AI check isn't there yet.                                                                                                                                                                                                                                                                                                                                                                              | Ahead  | [#210](https://github.com/greenpioneersolutions/clear-a11y/issues/210) |
| 24   | **1.4.13** Content on hover or focus           | People           | No tool we found tests this automatically.                                                         | Hovers and focuses up to 6 triggers per page state (CSS, script listeners, tooltips and popovers), one of each kind first, and checks that what pops up can be dismissed, can be hovered over and stays open, timed on a controlled clock. Reports the page as partly checked when kinds of trigger go untested.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Ahead  | [#211](https://github.com/greenpioneersolutions/clear-a11y/issues/211) |
| 25   | **1.4.12** Text spacing                        | People           | Only check inline styles.                                                                          | Applies the spacing values for real, including inside shadow roots and same-origin frames and over inline `!important` styles, finds clipped text and names the CSS that clips it. Inline `!important` spacing below the WCAG values is "likely".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Ahead  | [#212](https://github.com/greenpioneersolutions/clear-a11y/issues/212) |

## Where we're going

**The path to 80% of a human audit: tackle meaning, then prove it on real audits.** We now find 86% of the known issues on independent test sites, but those are test and demonstration pages, not a real audit. We think 80% of what a human audit finds is reachable. The last stretch won't come from more rules. It comes from measuring AI judgment properly and asking people sharp yes/no questions where code can't decide.

| Step  | Where           | What it takes                                                                                                                                                                                                                                                       |
| ----- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Today | 86%             | Measured on independent test sites on 21 December 2026, with no AI.                                                                                                                                                                                                 |
| Next  | Close the gaps  | AI judges for vague or misleading link text, headings, labels, page titles and alt text, and a pixel or AI check that settles the images-of-text questions, measured against a real model ([#116](https://github.com/greenpioneersolutions/clear-a11y/issues/116)). |
| Then  | Prove the leads | Test cases that exercise what scanners can't see on the criteria where we only tie them today, and the watch list ([#231](https://github.com/greenpioneersolutions/clear-a11y/issues/231), [#232](https://github.com/greenpioneersolutions/clear-a11y/issues/232)). |
| Goal  | 80%+            | Scored against real human audits ([#114](https://github.com/greenpioneersolutions/clear-a11y/issues/114)), with guided yes/no review for what's left.                                                                                                               |

## How to read these numbers

Our figures come from a reproducible benchmark on public test sites, run without AI: the 21 December 2026 run recorded in the repository, on `main` at `e97482d`, with every check merged by then. The rules-scanner figure is the axe-core layer on its own, run on 14 December on the same pages and the same issue lists. Industry figures are what the market reports and are measured on different material, so they show scale, not a head-to-head result. We haven't yet scored Clear A11Y against a real human audit or measured its AI judges with a live model, and the 80% goal will only be claimed once we have. No automated tool, ours included, can show that a site conforms to WCAG. WebAIM's figures are the share of home pages with at least one automatically detected failure. They show how common a problem is across the web, not how many issues an audit of one site will find.

See [How coverage is measured](/concepts/coverage/) and [External baseline and gap report](/concepts/benchmark-external/) for the method, and rerun it yourself with `pnpm nx run bench:run -- --suite=external`.

## Sources

- [The WebAIM Million, 2026](https://webaim.org/projects/million/): automated scan of the top 1,000,000 home pages, February 2026.
- [WebAIM Screen Reader User Survey #10](https://webaim.org/projects/screenreadersurvey10/): 1,539 respondents, December 2023 to January 2024.
- Clear A11Y's own benchmark: [How coverage is measured](/concepts/coverage/) and [External baseline and gap report](/concepts/benchmark-external/).
