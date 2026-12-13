---
title: The top 25 accessibility failures, and where Clear A11Y stands
description: The 25 most often failed WCAG success criteria, how typical tools and paid platforms handle them, how Clear A11Y handles each one today, and the path to 80% of what a human audit finds.
---

Published 13 December 2026.

**Of the 25 most-failed accessibility checks, Clear A11Y is ahead of typical tools on 14.**

We looked across the open market and the published research on what accessibility audits actually find. The same 25 WCAG success criteria keep coming up. Most of them are the ones scanners miss and people have to find by hand. This page shows where Clear A11Y stands on each one, what the rest of the market does, and where we're headed.

| Figure   | What it means                                         |
| -------- | ----------------------------------------------------- |
| **63%**  | of known issues found on independent test sites today |
| **52%**  | found by a standard rules scanner on the same sites   |
| **98%**  | of our hard failures are real (target: 95% or better) |
| **80%+** | our goal: of what a human audit finds                 |

Our figures are from the 11 December 2026 benchmark run; [How to read these numbers](#how-to-read-these-numbers) explains them.

## The 25 at a glance

Ranked from most to least often failed, grouped by Clear A11Y's status on each. The [full table](#the-top-25-one-by-one) has the detail.

- **Ahead of typical tools (14):** 1.4.3 Contrast (minimum), 4.1.2 Name, role, value, 2.4.7 Focus visible, 2.1.1 Keyboard, 1.4.11 Non-text contrast, 2.4.3 Focus order, 1.4.10 Reflow, 1.4.4 Resize text, 1.3.2 Meaningful sequence, 4.1.3 Status messages, 2.5.3 Label in name, 1.3.5 Identify input purpose, 1.4.13 Content on hover or focus, 1.4.12 Text spacing.
- **On par or in progress (7):** 1.3.1 Info and relationships, 1.1.1 Non-text content, 1.4.1 Use of color, 3.3.2 Labels or instructions, 2.4.1 Bypass blocks, 2.5.8 Target size (minimum), 3.1.1 Language of page.
- **Gap (4):** 2.4.4 Link purpose, 2.4.6 Headings and labels, 2.4.2 Page titled, 1.4.5 Images of text.

:::note[New since the first version of this summary]
These checks merged on 13 December 2026, after the benchmark below was run:

- **1.3.1:** structure shown only by styling: [text styled as a heading](/reference/rules/at/fake-heading/), [typed bullet lists](/reference/rules/at/fake-list/), [table header rows made of data cells](/reference/rules/at/table-header-not-marked/), [field hints not linked to their field](/reference/rules/at/hint-not-associated/) and [text inserted with CSS](/reference/rules/at/css-generated-content/).
- **1.4.1:** [links told apart by color alone](/reference/rules/visual/link-color-only/) and [form errors shown by color alone](/reference/rules/states/error-color-only/).
- **3.3.2:** [menus labelled only by the option they show](/reference/rules/at/placeholder-only-label/).
- **3.1.1:** [page text that isn't in the language its `lang` says](/reference/rules/at/page-language-mismatch/).
- **Keyboard:** [focus removed by script](/reference/rules/keyboard/focus-removed/) (2.4.7), [frames taken out of the Tab order](/reference/rules/keyboard/iframe-excluded-from-tab-order/) (2.1.1), [overlays such as lightboxes that don't keep focus](/reference/rules/keyboard/overlay-focus-not-contained/) (2.4.3), and [skip links followed hop by hop](/reference/rules/keyboard/skip-link-missing/) (2.4.1).

Their statuses below are unchanged until the next benchmark run measures them.
:::

## Where we are today

**Today we find 63%, eleven points more than a rules scanner.** These numbers come from our public benchmark: independent test sites with known, documented barriers, scored with no AI turned on. Every number below is from the same pages, so they compare directly.

| Tool                                     | Share of known issues found |
| ---------------------------------------- | --------------------------- |
| Standard rules scanner (same test sites) | 52%                         |
| Clear A11Y today (no AI)                 | 63%                         |
| Our goal (of what a human audit finds)   | 80%+                        |

On our own seeded test pages, Clear A11Y finds 83%, with no false hard failures.

### What that lead is made of

The extra coverage comes from engines that use the page the way a person does: pressing Tab, opening menus, zooming, resizing and listening to what a screen reader would say. A rules scanner reads the code as written and stops there.

### Where it is thin

On the most realistic test site, the W3C Before and After Demonstration, coverage drops to about 37%. Checks that depend on what text _means_, such as whether a link or heading is clear, are still our weakest area. That's the work ahead.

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

**17 of the top 25 are usually found by people. We automate 11 of those better than typical tools.**

The ranking combines what audits around the market report most often. Ranks 1 to 8 are consistent everywhere; lower down, neighbouring ranks are close. "Ticket" links to the issue that tracks the remaining work on each criterion, and [#187](https://github.com/greenpioneersolutions/clear-a11y/issues/187) tracks all 25.

| Rank | Criterion                            | Usually found by | Typical tools                                                                                      | Clear A11Y today                                                                                                                                                                                                                                                                                       | Status | Ticket                                                                 |
| ---- | ------------------------------------ | ---------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | ---------------------------------------------------------------------- |
| 1    | **1.4.3** Contrast (minimum)         | Tools            | Computed from CSS; text over images and gradients goes to a person.                                | Measures real pixels on the rendered page, including text over images and gradients.                                                                                                                                                                                                                   | Ahead  | [#188](https://github.com/greenpioneersolutions/clear-a11y/issues/188) |
| 2    | **4.1.2** Name, role, value          | People and tools | Catch missing names and invalid ARIA. Whether state changes are exposed needs a person or paid AI. | Operates controls, then checks that expanded and selected states, checked radio buttons, slider values and active options really change. Toggle buttons and custom checkboxes and switches aren't checked yet.                                                                                         | Ahead  | [#189](https://github.com/greenpioneersolutions/clear-a11y/issues/189) |
| 3    | **1.3.1** Info and relationships     | People and tools | Check markup. Headings, lists and tables that are only visual need a person.                       | Checks markup and error links after a real submit. Also finds structure shown only by styling: text styled as a heading, typed bullet lists, table header rows made of data cells, field hints not linked to their field and text inserted with CSS (as "likely" or a question, never a hard failure). | On par | [#190](https://github.com/greenpioneersolutions/clear-a11y/issues/190) |
| 4    | **1.1.1** Non-text content           | Tools            | Flag missing alt text. Whether it is accurate needs a person.                                      | Same missing-alt checks, plus a check for suspicious alt text such as file names ("likely"). Two optional AI judges for alt quality exist, capped at "likely", but neither is measured with a real model yet.                                                                                          | On par | [#191](https://github.com/greenpioneersolutions/clear-a11y/issues/191) |
| 5    | **2.4.7** Focus visible              | People           | A person, or paid AI reading screenshots.                                                          | Tabs through the page and compares pixels at each focus stop it reaches (up to 40 per page state). No visible change is a hard failure, and so is a script that removes focus as soon as it arrives (failure F55).                                                                                     | Ahead  | [#192](https://github.com/greenpioneersolutions/clear-a11y/issues/192) |
| 6    | **2.1.1** Keyboard                   | People           | A person, or paid AI.                                                                              | Tests each widget pattern by pressing the keys it should answer to. Also reports frames whose controls were taken out of the Tab order.                                                                                                                                                                | Ahead  | [#193](https://github.com/greenpioneersolutions/clear-a11y/issues/193) |
| 7    | **1.4.11** Non-text contrast         | People           | No common rule. A person checks.                                                                   | Measures the contrast of field borders and icon buttons. A faint focus indicator becomes a yes/no question. Checkboxes, radio buttons, switches and sliders aren't measured yet.                                                                                                                       | Ahead  | [#194](https://github.com/greenpioneersolutions/clear-a11y/issues/194) |
| 8    | **2.4.4** Link purpose               | People           | Flag empty links. Vague link text needs a person.                                                  | Flags a generic phrase ("read more") when two or more links in the same context share it and go to different places. An AI judge exists but isn't measured yet. Our biggest miss today.                                                                                                                | Gap    | [#195](https://github.com/greenpioneersolutions/clear-a11y/issues/195) |
| 9    | **2.4.3** Focus order                | People           | A person, or paid AI.                                                                              | Walks the real Tab order and compares it with where things sit on screen ("likely"). Checks that focus moves into dialogs, stays inside and comes back when they close, including overlays such as lightboxes that have no dialog role.                                                                | Ahead  | [#196](https://github.com/greenpioneersolutions/clear-a11y/issues/196) |
| 10   | **1.4.10** Reflow                    | People           | Not tested automatically by mainstream tools.                                                      | Renders at 320 px and finds sideways scrolling and overlapping text.                                                                                                                                                                                                                                   | Ahead  | [#197](https://github.com/greenpioneersolutions/clear-a11y/issues/197) |
| 11   | **1.4.4** Resize text                | People and tools | Only check whether zoom is blocked.                                                                | Approximates 200% text (doubles font sizes in a half-width viewport) and finds clipped or cut-off content.                                                                                                                                                                                             | Ahead  | [#198](https://github.com/greenpioneersolutions/clear-a11y/issues/198) |
| 12   | **1.3.2** Meaningful sequence        | People           | A person.                                                                                          | Compares the order a screen reader speaks with the visual order where CSS flex or grid reorders content. Floats and absolute positioning aren't compared.                                                                                                                                              | Ahead  | [#199](https://github.com/greenpioneersolutions/clear-a11y/issues/199) |
| 13   | **1.4.1** Use of color               | People           | Check links inside text only.                                                                      | Finds links told apart from text by color alone (under 3:1 inside a sentence is a hard failure; a link on its own line, or with no hover or focus cue, becomes a question) and form errors shown only by turning red, after a real submit or on a page that loads with its errors.                     | On par | [#200](https://github.com/greenpioneersolutions/clear-a11y/issues/200) |
| 14   | **3.3.2** Labels or instructions     | People           | Flag missing labels.                                                                               | Also flags fields labelled only by placeholder text, and menus labelled only by the option they show. Required-field and format cues aren't checked yet.                                                                                                                                               | On par | [#201](https://github.com/greenpioneersolutions/clear-a11y/issues/201) |
| 15   | **2.4.6** Headings and labels        | People           | A person, or paid AI.                                                                              | Catches empty headings and names that are ambiguous for voice users. Judging whether a heading is descriptive is still a gap.                                                                                                                                                                          | Gap    | [#202](https://github.com/greenpioneersolutions/clear-a11y/issues/202) |
| 16   | **2.4.2** Page titled                | People           | Flag a missing title.                                                                              | The same check. Generic, duplicate and app-route titles aren't caught yet.                                                                                                                                                                                                                             | Gap    | [#203](https://github.com/greenpioneersolutions/clear-a11y/issues/203) |
| 17   | **4.1.3** Status messages            | People           | No tool we found tests this automatically.                                                         | Presses buttons and submits forms empty, records what assistive tech would announce, and flags updates that stay silent.                                                                                                                                                                               | Ahead  | [#204](https://github.com/greenpioneersolutions/clear-a11y/issues/204) |
| 18   | **2.5.3** Label in name              | People           | Compare visible text with the accessible name.                                                     | Also simulates the commands voice-control users speak.                                                                                                                                                                                                                                                 | Ahead  | [#205](https://github.com/greenpioneersolutions/clear-a11y/issues/205) |
| 19   | **2.4.1** Bypass blocks              | Tools            | Check that a skip mechanism exists.                                                                | Follows skip links hop by hop and checks where focus lands, including skip links that land before a menu and menus built without navigation markup. A skip link that leads past every menu settles the scanner's open question for the page.                                                           | On par | [#206](https://github.com/greenpioneersolutions/clear-a11y/issues/206) |
| 20   | **2.5.8** Target size (minimum)      | Tools            | Measure size, often switched off by default.                                                       | Measures real geometry with the spacing test. A duplicate between our rule and axe's caused the only false alarms; the ticket fixes it.                                                                                                                                                                | On par | [#207](https://github.com/greenpioneersolutions/clear-a11y/issues/207) |
| 21   | **1.3.5** Identify input purpose     | People           | Check that autocomplete values are valid.                                                          | Works out what each field is for and flags a missing hint.                                                                                                                                                                                                                                             | Ahead  | [#208](https://github.com/greenpioneersolutions/clear-a11y/issues/208) |
| 22   | **3.1.1** Language of page           | Tools            | Check that a language is set and valid.                                                            | The same check, plus an offline language detector that compares the page's text with its `lang` ("likely" or a question, never a hard failure).                                                                                                                                                        | On par | [#209](https://github.com/greenpioneersolutions/clear-a11y/issues/209) |
| 23   | **1.4.5** Images of text             | People           | Not tested automatically.                                                                          | No check yet.                                                                                                                                                                                                                                                                                          | Gap    | [#210](https://github.com/greenpioneersolutions/clear-a11y/issues/210) |
| 24   | **1.4.13** Content on hover or focus | People           | No tool we found tests this automatically.                                                         | Hovers up to 6 triggers per page state and checks that what pops up can be dismissed, can be hovered over and stays open.                                                                                                                                                                              | Ahead  | [#211](https://github.com/greenpioneersolutions/clear-a11y/issues/211) |
| 25   | **1.4.12** Text spacing              | People           | Only check inline styles.                                                                          | Applies the spacing values for real and finds clipped text.                                                                                                                                                                                                                                            | Ahead  | [#212](https://github.com/greenpioneersolutions/clear-a11y/issues/212) |

## Where we're going

**The path from 63% to 80%: measure what just landed, then tackle meaning.** We think 80% of what a human audit finds is reachable. The last stretch won't come from more rules. It comes from measuring AI judgment properly and asking people sharp yes/no questions where code can't decide.

| Step  | Where            | What it takes                                                                                                                                                                |
| ----- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Today | 63%              | Measured on independent test sites, with no AI.                                                                                                                              |
| Next  | About 68%        | The keyboard, structure, color and language checks have merged. About 68% is what each of them reported on its own; the next benchmark run will show what they add together. |
| Then  | Close the 4 gaps | Page titles, link purpose, headings and images of text, using code checks plus AI judges measured against real models.                                                       |
| Goal  | 80%+             | Scored against real human audits, with guided yes/no review for what's left.                                                                                                 |

## How to read these numbers

Our figures come from a reproducible benchmark on public test sites, run without AI: the 11 December 2026 run recorded in the repository (the rules-scanner baseline, the axe-core layer on its own, was recorded on 5 December 2026 on the same pages). They predate the checks that merged on 13 December, so the 68% step is an estimate from what those changes reported on their own, not a measurement. Industry figures are what the market reports and are measured on different material, so they show scale, not a head-to-head result. We haven't yet scored Clear A11Y against a real human audit or measured its AI judges with a live model, and the 80% goal will only be claimed once we have. No automated tool, ours included, can show that a site conforms to WCAG.

See [How coverage is measured](/concepts/coverage/) and [External baseline and gap report](/concepts/benchmark-external/) for the method, and rerun it yourself with `pnpm nx run bench:run -- --suite=external`.
