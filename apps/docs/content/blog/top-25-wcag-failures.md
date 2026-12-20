---
title: The top 25 accessibility failures, and where Clear A11Y stands
description: The 25 most often failed WCAG success criteria, how typical tools and paid platforms handle them, how Clear A11Y handles each one today, and the path to 80% of what a human audit finds.
---

Published 13 December 2026. Updated 14 December 2026 with a cross-check against WebAIM's research and a fresh benchmark run.

**Of the 25 most-failed accessibility checks, Clear A11Y is ahead of typical tools on 19.**

We looked across the open market and the published research on what accessibility audits actually find, then checked it against [WebAIM's 2026 scan of a million home pages](#what-webaims-research-adds). The same 25 WCAG success criteria keep coming up. Most of them are the ones scanners miss and people have to find by hand. This page shows where Clear A11Y stands on each one, what the rest of the market does, and where we're headed.

| Figure   | What it means                                         |
| -------- | ----------------------------------------------------- |
| **75%**  | of known issues found on independent test sites today |
| **52%**  | found by a standard rules scanner on the same sites   |
| **98%**  | of our hard failures are real (target: 95% or better) |
| **80%+** | our goal: of what a human audit finds                 |

Our figures are from the 14 December 2026 benchmark run; [How to read these numbers](#how-to-read-these-numbers) explains them.

## The 25 at a glance

Ranked from most to least often failed, grouped by Clear A11Y's status on each. The [full table](#the-top-25-one-by-one) has the detail.

- **Ahead of typical tools (19):** 1.4.3 Contrast (minimum), 4.1.2 Name, role, value, 1.3.1 Info and relationships, 2.4.7 Focus visible, 2.1.1 Keyboard, 3.3.2 Labels or instructions, 1.4.11 Non-text contrast, 2.4.3 Focus order, 1.4.10 Reflow, 1.4.4 Resize text, 1.3.2 Meaningful sequence, 1.4.1 Use of color, 3.1.1 Language of page, 4.1.3 Status messages, 2.5.3 Label in name, 2.4.1 Bypass blocks, 1.3.5 Identify input purpose, 1.4.13 Content on hover or focus, 1.4.12 Text spacing.
- **On par or in progress (2):** 1.1.1 Non-text content, 2.5.8 Target size (minimum).
- **Gap (4):** 2.4.4 Link purpose, 2.4.6 Headings and labels, 2.4.2 Page titled, 1.4.5 Images of text.

:::note[What changed on 14 December]
These checks merged on 13 December 2026, and the 14 December benchmark run measured them:

- **1.3.1:** structure shown only by styling: [text styled as a heading](/reference/rules/at/fake-heading/), [typed bullet lists](/reference/rules/at/fake-list/), [table header rows made of data cells](/reference/rules/at/table-header-not-marked/), [field hints not linked to their field](/reference/rules/at/hint-not-associated/) and [text inserted with CSS](/reference/rules/at/css-generated-content/).
- **1.4.1:** [links told apart by color alone](/reference/rules/visual/link-color-only/) and [form errors shown by color alone](/reference/rules/states/error-color-only/).
- **3.3.2:** [menus labelled only by the option they show](/reference/rules/at/placeholder-only-label/).
- **3.1.1:** [page text that isn't in the language its `lang` says](/reference/rules/at/page-language-mismatch/).
- **Keyboard:** [focus removed by script](/reference/rules/keyboard/focus-removed/) (2.4.7), [frames taken out of the Tab order](/reference/rules/keyboard/iframe-excluded-from-tab-order/) (2.1.1), [overlays such as lightboxes that don't keep focus](/reference/rules/keyboard/overlay-focus-not-contained/) (2.4.3), and [skip links followed hop by hop](/reference/rules/keyboard/skip-link-missing/) (2.4.1).

Five criteria moved from "on par" to "ahead" because of them: 1.3.1, 3.3.2, 1.4.1, 3.1.1 and 2.4.1. Each now finds clearly more than a rules scanner on the same pages ([criterion by criterion](#criterion-by-criterion-on-the-same-pages)).
:::

## Where we are today

**Today we find 75%, 23 points more than a rules scanner.** These numbers come from our public benchmark: independent test sites with known, documented barriers, scored with no AI turned on. Every number below is from the same pages, so they compare directly.

| Tool                                     | Share of known issues found |
| ---------------------------------------- | --------------------------- |
| Standard rules scanner (same test sites) | 52%                         |
| Clear A11Y today (no AI)                 | 75%                         |
| Our goal (of what a human audit finds)   | 80%+                        |

On our own seeded test pages, Clear A11Y finds 88%, with no false hard failures.

### What that lead is made of

The extra coverage comes from engines that use the page the way a person does: pressing Tab, opening menus, zooming, resizing and listening to what a screen reader would say. A rules scanner reads the code as written and stops there.

### Where it is thin

Coverage is now similar on all three test sites: 77% on the W3C ACT Rules test cases, 70% on the GDS audit pages and 73% on the W3C Before and After Demonstration, the most realistic of the three (up from 37% on 11 December). Checks that depend on what text _means_ are still our weakest area. On link purpose, headings and labels, page titles and images of text we find exactly what a rules scanner finds, and no more. That's the work ahead.

### Criterion by criterion, on the same pages

The same test sites, scored for each of the 25, with every engine and with the rules scanner alone. No AI in either run.

| Rank | Criterion                        | Known issues on the test sites | Clear A11Y   | Rules scanner alone |
| ---- | -------------------------------- | ------------------------------ | ------------ | ------------------- |
| 1    | 1.4.3 Contrast (minimum)         | 18                             | 16 (89%)     | 18 (100%)           |
| 2    | 4.1.2 Name, role, value          | 61                             | 58 (95%)     | 58 (95%)            |
| 3    | 1.1.1 Non-text content           | 40                             | 27 (68%)     | 25 (62%)            |
| 4    | 1.3.1 Info and relationships     | 38                             | 35 (92%)     | 23 (61%)            |
| 5    | 2.4.4 Link purpose               | 23                             | 6 (26%)      | 6 (26%)             |
| 6    | 2.4.7 Focus visible              | 7                              | 6 (86%)      | 0 (0%)              |
| 7    | 2.1.1 Keyboard                   | 13                             | 11 (85%)     | 2 (15%)             |
| 8    | 3.3.2 Labels or instructions     | 5                              | 5 (100%)     | 0 (0%)              |
| 9    | 1.4.11 Non-text contrast         | none                           | not measured | not measured        |
| 10   | 2.4.3 Focus order                | 4                              | 4 (100%)     | 0 (0%)              |
| 11   | 1.4.10 Reflow                    | 1                              | 1 (100%)     | 0 (0%)              |
| 12   | 1.4.4 Resize text                | 14                             | 10 (71%)     | 5 (36%)             |
| 13   | 1.3.2 Meaningful sequence        | 5                              | 4 (80%)      | 0 (0%)              |
| 14   | 1.4.1 Use of color               | 8                              | 5 (62%)      | 0 (0%)              |
| 15   | 2.4.6 Headings and labels        | 15                             | 0 (0%)       | 0 (0%)              |
| 16   | 3.1.1 Language of page           | 21                             | 19 (90%)     | 15 (71%)            |
| 17   | 2.4.2 Page titled                | 16                             | 8 (50%)      | 8 (50%)             |
| 18   | 4.1.3 Status messages            | none                           | not measured | not measured        |
| 19   | 2.5.3 Label in name              | 16                             | 16 (100%)    | 16 (100%)           |
| 20   | 2.4.1 Bypass blocks              | 5                              | 5 (100%)     | 1 (20%)             |
| 21   | 2.5.8 Target size (minimum)      | 1                              | 1 (100%)     | 1 (100%)            |
| 22   | 1.3.5 Identify input purpose     | 10                             | 10 (100%)    | 10 (100%)           |
| 23   | 1.4.5 Images of text             | 9                              | 0 (0%)       | 0 (0%)              |
| 24   | 1.4.13 Content on hover or focus | none                           | not measured | not measured        |
| 25   | 1.4.12 Text spacing              | 14                             | 13 (93%)     | 13 (93%)            |

Where we tie the scanner on a criterion we rate "ahead" (4.1.2, 2.5.3, 1.3.5, 1.4.12), the test sites only hold cases a scanner can also see. Our extra checks, such as state changes, voice commands and spacing actually applied, aren't exercised there. On contrast (1.4.3) the scanner scores higher. Both misses are pages on the Before and After site that list failure F24, a text color set with no background color. The scanner alone gets credit for them through its open contrast questions. In the full run they go unmatched, most likely because our pixel check settles those questions as passing ([#188](https://github.com/greenpioneersolutions/clear-a11y/issues/188)). Each ticket asks for test cases that show the difference. Three criteria have no cases on these sites at all.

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
- **Watch list.** Screens that change without warning (3.2.1 and 3.2.2, [#231](https://github.com/greenpioneersolutions/clear-a11y/issues/231)) and CAPTCHA (1.1.1 and 3.3.8, [#232](https://github.com/greenpioneersolutions/clear-a11y/issues/232)) rank high with users but aren't rows in our 25 yet. We already test native controls for both 3.2.1 and 3.2.2. Nothing recognizes a CAPTCHA yet.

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

**15 of the top 25 are usually found by people. We automate 12 of those better than typical tools.**

The ranking combines what audits around the market report most often, cross-checked against WebAIM's 2026 data. Where WebAIM moved a criterion, the row says so. The top 10 are well supported; lower down, neighbouring ranks are close. "Ticket" links to the issue that tracks the remaining work on each criterion, and [#187](https://github.com/greenpioneersolutions/clear-a11y/issues/187) tracks all 25.

| Rank | Criterion                                      | Usually found by | Typical tools                                                                                      | Clear A11Y today                                                                                                                                                                                                                                                                                                           | Status | Ticket                                                                 |
| ---- | ---------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------- |
| 1    | **1.4.3** Contrast (minimum)                   | Tools            | Computed from CSS; text over images and gradients goes to a person.                                | Measures real pixels on the rendered page, including text over images and gradients.                                                                                                                                                                                                                                       | Ahead  | [#188](https://github.com/greenpioneersolutions/clear-a11y/issues/188) |
| 2    | **4.1.2** Name, role, value                    | People and tools | Catch missing names and invalid ARIA. Whether state changes are exposed needs a person or paid AI. | Operates controls, then checks that expanded and selected states, checked radio buttons, slider values and active options really change. Toggle buttons and custom checkboxes and switches aren't checked yet.                                                                                                             | Ahead  | [#189](https://github.com/greenpioneersolutions/clear-a11y/issues/189) |
| 3    | **1.1.1** Non-text content (up from 4)         | Tools            | Flag missing alt text. Whether it is accurate needs a person.                                      | Same missing-alt checks, plus a check for suspicious alt text such as file names ("likely"). Two optional AI judges for alt quality exist, capped at "likely", but neither is measured with a real model yet.                                                                                                              | On par | [#191](https://github.com/greenpioneersolutions/clear-a11y/issues/191) |
| 4    | **1.3.1** Info and relationships (down from 3) | People and tools | Check markup. Headings, lists and tables that are only visual need a person.                       | Checks markup and error links after a real submit. Also finds structure shown only by styling: text styled as a heading, typed bullet lists, table header rows made of data cells, field hints not linked to their field and text inserted with CSS (as "likely" or a question, never a hard failure).                     | Ahead  | [#190](https://github.com/greenpioneersolutions/clear-a11y/issues/190) |
| 5    | **2.4.4** Link purpose (up from 8)             | People and tools | Flag empty links. Vague link text needs a person.                                                  | Flags a generic phrase ("read more") when two or more links in the same context share it and go to different places. An AI judge exists but isn't measured yet. Our biggest miss today.                                                                                                                                    | Gap    | [#195](https://github.com/greenpioneersolutions/clear-a11y/issues/195) |
| 6    | **2.4.7** Focus visible                        | People           | A person, or paid AI reading screenshots.                                                          | Tabs through the page and compares pixels at each focus stop it reaches (up to 40 per page state). No visible change is a hard failure, and so is a script that removes focus as soon as it arrives (failure F55).                                                                                                         | Ahead  | [#192](https://github.com/greenpioneersolutions/clear-a11y/issues/192) |
| 7    | **2.1.1** Keyboard                             | People           | A person, or paid AI.                                                                              | Tests each widget pattern by pressing the keys it should answer to. Also reports frames whose controls were taken out of the Tab order.                                                                                                                                                                                    | Ahead  | [#193](https://github.com/greenpioneersolutions/clear-a11y/issues/193) |
| 8    | **3.3.2** Labels or instructions (up from 14)  | People and tools | Flag missing labels.                                                                               | Also flags fields labelled only by placeholder text, and menus labelled only by the option they show. Required-field and format cues aren't checked yet.                                                                                                                                                                   | Ahead  | [#201](https://github.com/greenpioneersolutions/clear-a11y/issues/201) |
| 9    | **1.4.11** Non-text contrast                   | People           | No common rule. A person checks.                                                                   | Measures the contrast of field borders and icon buttons. A faint focus indicator becomes a yes/no question. Checkboxes, radio buttons, switches and sliders aren't measured yet.                                                                                                                                           | Ahead  | [#194](https://github.com/greenpioneersolutions/clear-a11y/issues/194) |
| 10   | **2.4.3** Focus order                          | People           | A person, or paid AI.                                                                              | Walks the real Tab order and compares it with where things sit on screen ("likely"). Checks that focus moves into dialogs, stays inside and comes back when they close, including overlays such as lightboxes that have no dialog role.                                                                                    | Ahead  | [#196](https://github.com/greenpioneersolutions/clear-a11y/issues/196) |
| 11   | **1.4.10** Reflow                              | People           | Not tested automatically by mainstream tools.                                                      | Renders at 320 px and finds sideways scrolling and overlapping text.                                                                                                                                                                                                                                                       | Ahead  | [#197](https://github.com/greenpioneersolutions/clear-a11y/issues/197) |
| 12   | **1.4.4** Resize text                          | People and tools | Only check whether zoom is blocked.                                                                | Approximates 200% text (doubles font sizes in a half-width viewport) and finds clipped or cut-off content.                                                                                                                                                                                                                 | Ahead  | [#198](https://github.com/greenpioneersolutions/clear-a11y/issues/198) |
| 13   | **1.3.2** Meaningful sequence                  | People           | A person.                                                                                          | Compares the order a screen reader speaks with where things are on screen, when flex, grid, floats, positioning or transforms move them; numbered steps read out of order are "likely". Finds words typed with spaced-out letters, tables made of spaces and layout tables that read wrong row by row.                     | Ahead  | [#199](https://github.com/greenpioneersolutions/clear-a11y/issues/199) |
| 14   | **1.4.1** Use of color                         | People           | Check links inside text only.                                                                      | Finds links told apart from text by color alone (under 3:1 inside a sentence is a hard failure; a link on its own line, or with no hover or focus cue, becomes a question) and form errors shown only by turning red, after a real submit or on a page that loads with its errors.                                         | Ahead  | [#200](https://github.com/greenpioneersolutions/clear-a11y/issues/200) |
| 15   | **2.4.6** Headings and labels                  | People           | A person, or paid AI.                                                                              | Catches empty headings and names that are ambiguous for voice users. Judging whether a heading is descriptive is still a gap.                                                                                                                                                                                              | Gap    | [#202](https://github.com/greenpioneersolutions/clear-a11y/issues/202) |
| 16   | **3.1.1** Language of page (up from 22)        | Tools            | Check that a language is set and valid.                                                            | The same check, plus an offline language detector that compares the page's text with its `lang` ("likely" or a question, never a hard failure).                                                                                                                                                                            | Ahead  | [#209](https://github.com/greenpioneersolutions/clear-a11y/issues/209) |
| 17   | **2.4.2** Page titled                          | People           | Flag a missing title.                                                                              | The same check. Generic, duplicate and app-route titles aren't caught yet.                                                                                                                                                                                                                                                 | Gap    | [#203](https://github.com/greenpioneersolutions/clear-a11y/issues/203) |
| 18   | **4.1.3** Status messages                      | People           | No tool we found tests this automatically.                                                         | Presses buttons, types into search and counted fields, changes selects and checkboxes, and submits forms empty. Records what assistive tech would announce, matches each message with it, and flags updates that stay silent, including late ones and ones that vanish. Timers and loading are not tried on their own yet. | Ahead  | [#204](https://github.com/greenpioneersolutions/clear-a11y/issues/204) |
| 19   | **2.5.3** Label in name                        | People           | Compare visible text with the accessible name.                                                     | Also simulates the commands voice-control users speak.                                                                                                                                                                                                                                                                     | Ahead  | [#205](https://github.com/greenpioneersolutions/clear-a11y/issues/205) |
| 20   | **2.4.1** Bypass blocks                        | Tools            | Check that a skip mechanism exists.                                                                | Follows skip links hop by hop and checks where focus lands, including skip links that land before a menu and menus built without navigation markup. A skip link that leads past every menu settles the scanner's open question for the page.                                                                               | Ahead  | [#206](https://github.com/greenpioneersolutions/clear-a11y/issues/206) |
| 21   | **2.5.8** Target size (minimum)                | Tools            | Measure size, often switched off by default.                                                       | Measures real geometry with the spacing test. A duplicate between our rule and axe's caused the only false alarms; the ticket fixes it.                                                                                                                                                                                    | On par | [#207](https://github.com/greenpioneersolutions/clear-a11y/issues/207) |
| 22   | **1.3.5** Identify input purpose               | People           | Check that autocomplete values are valid.                                                          | Works out what each field is for (about 40 purposes, split fields, password and number fields; English, German, French and Spanish labels), flags a missing hint, asks about `off` and flags a hint that names the wrong purpose.                                                                                          | Ahead  | [#208](https://github.com/greenpioneersolutions/clear-a11y/issues/208) |
| 23   | **1.4.5** Images of text                       | People           | Not tested automatically.                                                                          | No check yet.                                                                                                                                                                                                                                                                                                              | Gap    | [#210](https://github.com/greenpioneersolutions/clear-a11y/issues/210) |
| 24   | **1.4.13** Content on hover or focus           | People           | No tool we found tests this automatically.                                                         | Hovers up to 6 triggers per page state and checks that what pops up can be dismissed, can be hovered over and stays open.                                                                                                                                                                                                  | Ahead  | [#211](https://github.com/greenpioneersolutions/clear-a11y/issues/211) |
| 25   | **1.4.12** Text spacing                        | People           | Only check inline styles.                                                                          | Applies the spacing values for real and finds clipped text.                                                                                                                                                                                                                                                                | Ahead  | [#212](https://github.com/greenpioneersolutions/clear-a11y/issues/212) |

## Where we're going

**The path from 75% to 80%: tackle meaning, then prove it on real audits.** We think 80% of what a human audit finds is reachable. The last stretch won't come from more rules. It comes from measuring AI judgment properly and asking people sharp yes/no questions where code can't decide.

| Step  | Where            | What it takes                                                                                                                                                                                                                                                       |
| ----- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Today | 75%              | Measured on independent test sites on 14 December 2026, with no AI.                                                                                                                                                                                                 |
| Next  | Close the 4 gaps | Link purpose, headings and labels, page titles and images of text: code checks first, then AI judges measured against a real model ([#116](https://github.com/greenpioneersolutions/clear-a11y/issues/116)).                                                        |
| Then  | Prove the leads  | Test cases that exercise what scanners can't see on the criteria where we only tie them today, and the watch list ([#231](https://github.com/greenpioneersolutions/clear-a11y/issues/231), [#232](https://github.com/greenpioneersolutions/clear-a11y/issues/232)). |
| Goal  | 80%+             | Scored against real human audits ([#114](https://github.com/greenpioneersolutions/clear-a11y/issues/114)), with guided yes/no review for what's left.                                                                                                               |

## How to read these numbers

Our figures come from a reproducible benchmark on public test sites, run without AI: the 14 December 2026 run recorded in the repository, on `main` with every check merged on 13 December. The rules-scanner figure is the axe-core layer on its own, run the same day on the same pages. Industry figures are what the market reports and are measured on different material, so they show scale, not a head-to-head result. We haven't yet scored Clear A11Y against a real human audit or measured its AI judges with a live model, and the 80% goal will only be claimed once we have. No automated tool, ours included, can show that a site conforms to WCAG. WebAIM's figures are the share of home pages with at least one automatically detected failure. They show how common a problem is across the web, not how many issues an audit of one site will find.

See [How coverage is measured](/concepts/coverage/) and [External baseline and gap report](/concepts/benchmark-external/) for the method, and rerun it yourself with `pnpm nx run bench:run -- --suite=external`.

## Sources

- [The WebAIM Million, 2026](https://webaim.org/projects/million/): automated scan of the top 1,000,000 home pages, February 2026.
- [WebAIM Screen Reader User Survey #10](https://webaim.org/projects/screenreadersurvey10/): 1,539 respondents, December 2023 to January 2024.
- Clear A11Y's own benchmark: [How coverage is measured](/concepts/coverage/) and [External baseline and gap report](/concepts/benchmark-external/).
