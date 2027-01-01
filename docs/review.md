# Guided review

Guided review turns a scan into a fast manual audit. You open the scanned pages in a real browser window, and each finding is highlighted on the live page with a small panel next to it. You agree or disagree with one keystroke, add a note if you want, and move on. You can also log barriers the scan missed. At the end you get an audit report (HTML and JSON) to hand to a product team.

You judge findings that are already filled in, with the element, the success criterion and the question in front of you, instead of hunting for issues from scratch.

## Start a review

From a scan you already ran:

```sh
clear-a11y scan https://localhost:3000/ https://localhost:3000/checkout --format json,html
clear-a11y review .clear-a11y/report.json --tester "Sam Rivera"
```

Or scan and review in one step:

```sh
clear-a11y review https://localhost:3000/ https://localhost:3000/checkout --tester "Sam Rivera"
```

A Chromium window opens on the first page. Work through the items, then close the window or choose **Finish**. Everything is saved after every action, so you can stop at any moment and pick up later:

```sh
clear-a11y review .clear-a11y/review/20261204-101500-1a2b3c4d
```

The tester name defaults to `$CLEAR_A11Y_TESTER`, then your user name. It appears on the audit report.

To review a WCAG-EM page sample from `clear-a11y sample`, page by page, see [walk a page sample](#walk-a-page-sample-wcag-em).

In the desktop app, open **Review questions** and press **Review live** for the chosen scan. It opens the same window and keeps one session per scan in the app's data folder. A new scan's session carries verdicts from earlier sessions of the same pages in that folder, as below. See [the desktop app](desktop.md).

## What you see

For each finding the overlay:

- outlines the element on the page (scrolled into view),
- shows the finding's message, WCAG success criterion, tier and, for `needs-review` items, the yes/no question,
- for keyboard findings, draws the focus path on the page as numbered stops, with backward jumps dashed in red,
- for reading-order findings, numbers each item on the page in the order a screen reader reads it (see [reading order on the page](#reading-order-on-the-page)),
- offers **Agree**, **Disagree** and **Skip**, an optional note, **Previous**, **New issue**, **Move panel** and **Finish**,
- for a problem repeated on other pages or in other components, says how often it appears and lets you apply your verdict to all of them (see [the next section](#the-same-problem-on-many-pages)),
- for page title, heading and label questions, shows what you need to answer them in one place (see [titles, headings and labels](#titles-headings-and-labels)),
- when the finding's evidence has it, shows what a screen reader would say there (see [screen reader](#screen-reader)),
- at the bottom, a **Virtual screen reader** block that reads any element you point at, on request (**Read element**, or Alt+Shift+R; see [read an element with the virtual screen reader](#read-an-element-with-the-virtual-screen-reader)).

The panel sits in the corner farthest from the element. When you move keyboard focus on the page to something the panel covers, the panel moves to another corner so it never hides focus. Use **Move panel** (Alt+Shift+O) or **Hide** (Alt+Shift+H) if it covers something else you need to see.

When a finding was seen in a hidden state (an open menu, a dialog, a form after submitting), the page is put back in that state first, using the same state explorer the scan used. If the state can't be reopened, the panel says so and you can open it yourself.

## Titles, headings and labels

Some questions are about a whole page or a whole site, not one element. The panel shows the context for them under the question. Each block can be collapsed.

- **Page titles (2.4.2 Page Titled).** Every finding on 2.4.2 (a title shared by several pages, a title that is only the site name, a single-page app route that keeps the old title, a default title) shows **Page titles**: a table of every scanned page, with its address, its title and its main heading. The page on screen is marked "This page", and a title used by other pages says "Same title as 2 other pages". The table asks one question for the site: "Does each title say what its page is about, and can you tell the pages apart?" Titles come from the scan. When the review opens a page, or a state of it, the table shows what that page showed then, with its main heading (the first visible `<h1>` in `<main>`, else the first visible `<h1>`). A heading that says "Not read yet" belongs to a page the review hasn't opened. The panel lists up to 30 rows; the audit report lists them all.
- **Heading outline (2.4.6 Headings and Labels, 1.3.1).** The outline question (`at/heading-outline`, one per page) shows the page's headings, indented by level, with the first sentence of each section and what the scan noticed about a heading ("Skips from h2 to h4", "Gives a number, not a topic", "Same heading more than once in this section"). Answer whether each heading says what its section is about.
- **Labels (2.4.6).** Label questions (`at/label-duplicate`, `at/label-no-text`, `at/label-purpose-mismatch`) show **Labels in this form**: each field of the form with its label text, its type and the fieldset it is in, read from the live page. The fields the question is about are marked. The label text is what the page wires to the field (`aria-labelledby`, then `aria-label`, then `<label>`); the finding's evidence has the accessible name the scan computed.

This context is for reading only: it never creates, changes or clears a finding. You still give one verdict per finding, and a title question repeated on several pages is already one finding ([titles across pages](rules/at/page-title-duplicate.md)).

## Screen reader

You don't have to be a screen reader user to check "what does a screen reader say here?". When the finding under review carries it, the panel shows a **Screen reader** block:

- **What it says**: the announcement in the finding's evidence, one phrase or announcement per line. From the virtual screen reader, these are the phrases it spoke at each stop; from the announcement recorder, each live-region announcement with its politeness (`polite: "Added to basket"`).
- **Read in this order** and **Shown in this order**: for reading-order and announcement-order questions, the order a screen reader reads the parts in next to the order the page shows them.
- **Landmarks, in page order**: for landmark questions, the landmarks a screen reader lists.
- **Accessibility tree**: the roles, names and states a screen reader works from, when the finding has an accessibility-tree snippet.
- When the opt-in real screen reader check ran (`at.guidepup`, [ADR 0015](adr/0015-real-screen-reader-confirmation.md)) and confirmed the finding, a line names it: "VoiceOver said the same words in the same order …". Under it, **What VoiceOver said** (or **What NVDA said**) lists the reader's own phrases that held those words, one per line, up to 20 lines and 3,000 characters. These are the real screen reader's words, kept apart from the virtual screen reader's lines.

A note says where the text comes from. Most of it is from Clear A11Y's **virtual screen reader**, an offline model of how a screen reader reads the page, not VoiceOver, NVDA or JAWS: real screen readers word things differently. The block shows only what the scan recorded, and it doesn't follow focus to other elements. To hear any element, ask for a reading (see [read an element with the virtual screen reader](#read-an-element-with-the-virtual-screen-reader)). Issues you log also get a reading: the virtual screen reader reads the element when you save the issue (see [log an issue the scan missed](#log-an-issue-the-scan-missed)). Its title says "Screen reader (virtual)" when the text is from the virtual screen reader. The audit report shows the same block under each finding that has it.

### Read an element with the virtual screen reader

To check what a screen reader says for an element the finding doesn't cover, open **Virtual screen reader** at the bottom of the panel and press **Read element**, or press Alt+Shift+R from anywhere. It reads:

- the element on the page you last moved focus to (Tab to it first; Alt+Shift+R leaves focus where it is, so you can Tab and read, Tab and read),
- in the **New issue** form, the element you chose for the issue,
- before you have focused anything on the page, the finding's element.

The block is there for every finding, on [page stops](#walk-a-page-sample-wcag-em) and in the **New issue** form. On a page stop there is no finding's element, so Tab to an element first; with nothing to read, the panel says so.

The panel shows the lines as text, one stop per line, the same way a logged issue stores them:

```text
Before: link, Shoes
Before: end of navigation, Main
This element: link, Trail Shop
After: heading, Trail shoes, level 1
```

- It reads on request only, never on each focus change: the virtual screen reader reads the page from the top with "next item" until just past the element (at most 1,500 stops), which can take a few seconds. The panel says "Reading …" while it works, and the result is announced in its status region.
- It gives up after 15 seconds and says so. When the element is hidden from screen readers (for example `aria-hidden="true"`), or is too far down a very long page, the reading never reaches it, and the panel says that instead of showing lines.
- One reading runs on a page at a time. Pressing Read element again while it runs says it is still reading. A reading that timed out can still be running in the page: a new request then says to try again in a few seconds, and saving a new issue waits for it to finish.
- It keeps the same limits as a logged issue's reading: up to 3 stops before the element, up to 10 inside it (the rest are counted) and up to 3 after it, clipped to 20 lines and 3,000 characters.
- It is labelled as Clear A11Y's **virtual screen reader**: an offline model ([ADR 0013](adr/0013-virtual-screen-reader.md)), not VoiceOver, NVDA or JAWS. Real screen readers word things differently, so check anything that matters with one.
- It is read-only and display only: nothing on the page is focused or clicked, the reading is not saved, and it never creates, changes or clears a finding. Log an issue to keep a reading. The panel itself is in a shadow root and is not read. Page text is shown as plain text, never as markup.
- A new item or page clears the last reading.

## Reading order on the page

Reading-order questions (`at/reading-order`, `at/announcement-order` and `at/layout-table-reading-order`, 1.3.2 Meaningful Sequence) ask whether reading the items in a screen reader's order changes their meaning. When the finding carries the position of each item, the panel draws the order over the live page: a dashed box around each item and a numbered badge at its top left corner, 1 for the item a screen reader reads first. Numbers that run backward or jump around the layout show the mismatch at a glance. For a control's name, the numbers mark the pieces of the name in the order they are announced; for a layout table, the cells in the order a screen reader reads them, row by row.

- The boxes are where the scan saw the items, in page coordinates, so they move with the page when you scroll. If the page has changed since the scan, a number can sit off its item: judge from the **Read in this order** and **Shown in this order** lists in the **Screen reader** block.
- **Show the reading order numbers on the page** turns them off and on (they can cover what you want to read). The panel remembers your choice for the next item.
- The numbers use the same colours as the focus path stops and are hidden from assistive technology: the panel says what they mean in text, and the lists give both orders.

The HTML report draws the same numbers on the finding's screenshot crop. Like the rest of the panel, the numbers are for reading only: they never create, change or clear a finding.

## The same problem on many pages

Real sites repeat the same broken component on many pages: the header, the footer, a card, a form field from a design system. Guided review shows such a problem once, as "This problem appears 23 times on 9 pages", and you judge that one, the representative. Under the verdict buttons, **Apply your verdict to** offers:

| Choice                                         | What happens                                                                                                                            |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **All 23 instances** (the default)             | Every other instance gets the same verdict and is not shown.                                                                            |
| **All 23, then spot-check 2 of them**          | Every other instance but two gets the verdict. Two random instances open next, on other pages where possible. Offered from 4 instances. |
| **This one only; judge the others one by one** | Only this instance is decided. Every other instance joins the queue on its own.                                                         |

The panel remembers your last choice for the next repeated problem.

**Spot-checks protect the group.** If a spot-check gets a different verdict than the group (Agree where the group was Disagree, or the other way), the group verdict is withdrawn from every instance you didn't see, and they all join the queue to be judged one by one. The panel tells you so. Skipping a spot-check changes nothing.

**What counts as the same problem.** Two findings are the same problem when they have the same rule and the same target signature: the source location when the scan knows it, else the element's HTML structure with text and ids removed, else its selector. The rules lean toward splitting: a split costs you one more question, a wrong merge would put your verdict on a different problem. See [the instance key decision](decisions/2026-12-20-instance-key.md).

**Rules that keep verdicts honest:**

- A verdict you gave on an instance itself (a spot-check, or one judged one by one) is never overwritten by a group verdict. Going back to the representative and choosing again replaces only the verdicts the group applied.
- **Skip** never spreads. Skipping the representative withdraws an earlier group verdict, and the other instances stay "not reviewed".
- A representative decided outside a group (an answer imported from the HTML report, or a session from before this feature) speaks only for itself: the other instances are queued one by one.
- A group answer can carry over to a later review of the same pages (see [group answers carry over](#group-answers-carry-over)).

Each instance still gets its own verdict, so the audit report, calibration data and counts stay per finding (ADR 0019 is unchanged). In the audit report, an instance that got the group's verdict without being shown says "Decided: for the group". The review time per item counts only the items you saw, so a group verdict shows up as time saved.

## Images of text: one gallery per page

[`at/image-of-text`](rules/at/image-of-text.md) asks about each image that may show words instead of real text (1.4.5 Images of Text). A page built from pictures of words (image navigation, image buttons, banners) would ask the same kind of question many times, so guided review asks it once per page, as a gallery: every candidate on the page (in the same state and viewport) in one list, each with a crop of the image taken on the live page and what the scan read about it (the words an SVG draws, the alt text, the link or button it sits in).

The question is: "Logos, brand names and text whose particular look is essential are allowed. Which of these images show words that could be real text styled with CSS?" ([Understanding 1.4.5](https://www.w3.org/WAI/WCAG22/Understanding/images-of-text.html)). For each image:

- tick **Image N could be real text** when it is a picture of words that could be real text styled with CSS;
- leave it unticked when it is a logo or brand name, has no words, or the particular look of the words is essential (a font sample, a signature, a historical document);
- press **Show image N on the page** to highlight it on the page and scroll to it. Use it when there is no crop: the crop is missing when screenshots are off (`output.screenshots`), when the image is hidden in this state, or when the page's security policy blocks images in the panel.

Then press **Save answers** (A in the panel, Alt+Shift+A anywhere). The button says how many images you ticked. **Skip** (S) skips the whole gallery. There is no Agree or Disagree in a gallery: the ticks are the answers.

**What is saved.** Each image still gets its own verdict, so the JSON, the audit report, calibration and counts stay one answer per finding, and the Finding schema doesn't change: a ticked image is **Agreed** (`confirmed`), an unticked one **Disagreed** (`rejected`). The note, if you write one, goes on every image of the gallery. The time the gallery was on screen is counted once.

**The same image on other pages.** A site banner or an image navigation bar appears on every page. When you save a gallery, the same image on other pages (same rule and the same [instance key](decisions/2026-12-20-instance-key.md)) that has no answer yet gets yours, as a group verdict does; a page whose images are all answered this way is not asked again. A later gallery that shows the image again starts with your answer ticked or not, says "Answered for the same image on /page", and saving it there replaces it.

**Rules that keep answers honest:**

- An answer copied to another page never replaces an answer that image already has.
- Saving a gallery again replaces the answers it gave and the ones it copied to other pages.
- **Skip** never spreads: it marks the gallery's own images skipped and withdraws what the gallery copied. Images answered in another page's gallery keep that answer.
- A gallery answer never changes a finding, its tier or its question (ADR 0019).

Galleries are on by default. For code that runs the review, `runLiveReview({ groups: false })` turns them off with the groups, so every image is asked on its own again; `runLiveReview({ galleries: false })` turns off only the galleries, and an image repeated across pages is then a group (above).

## Answered before: verdicts carried from an earlier review

After a fix, you scan or [retest](retest.md) the same pages and review them again. Questions you already answered, about things that have not changed, are not asked again. When a new session starts, Clear A11Y reads the earlier sessions of the same pages in `<out>/review/` (or the folders you pass with `--previous-session`) and fills in each earlier verdict whose question is still the same:

```sh
clear-a11y review .clear-a11y/report.json            # first review
clear-a11y retest .clear-a11y/report.json --out audit-2
clear-a11y review audit-2/report.json --out .clear-a11y
# Carried 14 verdict(s) from earlier review session(s) 20261204-101500-1a2b3c4d: nothing they depend
# on has changed, so they are not asked again. ... 2 question(s) are asked again because the evidence
# changed; the earlier verdict is shown with each.
```

**When a verdict is carried.** Only when all three still match:

- the finding's id (the same rule, element selector, page, state and viewport),
- its instance key (the same element structure, or source location: see [the same problem on many pages](#the-same-problem-on-many-pages)),
- the evidence the question depends on: the element's accessible name and role, its HTML, the finding's message and question, the measured values (a contrast ratio, a size), the announcement text, the accessibility tree snippet, the focus path where it bears on the finding (backward jumps and the element's own stop), and the screenshot crop when both scans took one.

When any of them changed (different text, a new class, a new ratio, another screenshot), the question is **asked again**, and the panel shows the earlier verdict and what changed: "Earlier verdict by Sam on 2026-12-04: Agreed. Asked again because the HTML and the accessible name or role changed."

**What you see.** The first item of the session says how many verdicts were carried. A carried item is skipped in the queue, but it is still there: go back with **Previous** and the panel says "Agreed, carried from the review by Sam on 2026-12-04 (session ...): nothing it depends on has changed. Choose again to change it." To answer every carried question again, re-open them:

```sh
clear-a11y review .clear-a11y/review/<session id> --reopen-carried
```

Each one is asked again, with the carried verdict shown as the earlier verdict. Use `--no-carry` when you start a session to ask everything from scratch.

The desktop app's **Review live** carries the same way when it starts the review of a new scan: it reads the earlier sessions in its data folder (`review/<scan id>/`) that share a page with the scan. The progress line and the summary say how many verdicts were carried; go back with **Previous** in the review window to see or change one.

**Rules that keep carried verdicts honest:**

- A carried verdict is a verdict like any other: it never changes a finding's tier, so it never makes a finding a `violation`, and it never changes a retest status ([ADR 0016](adr/0016-retest-status-model.md)). A finding that retest marks `resolved` is not in the new report, so it drops out of the review.
- Only the latest earlier verdict on a finding counts. **Skip** is not a decision: it is never carried, and a later skip stops an older verdict from being carried.
- A verdict already in the session (you resumed it, or imported answers) is never replaced. An answer you import from the HTML report does replace a carried verdict, because it is newer.
- An instance that got the group's verdict in the earlier review still says so: a new group decision for the same problem, or a spot-check that disagrees, replaces it; skipping the representative does not. Group answers themselves carry over as described [below](#group-answers-carry-over).
- Verdicts are carried only when a session starts, so resuming a session never brings back a verdict you re-opened.
- Everything stays on your machine: earlier sessions are read from your own folders.

In the audit report, a carried decision says where it came from ("Carried: ... carried from the review by Sam on 2026-12-04"), the summary counts them, and "Carried from" lists the earlier sessions. Carried verdicts are left out of the review time per item and out of `calibration.json`: they were counted in the session where they were given, and counting them again would weigh one decision twice.

### Group answers carry over

When you answered a repeated problem for all its instances (**All** or **All, then spot-check**), a later review of the same pages keeps that answer for the same problem: findings with the same instance key. Instances that are new since (the header on a page added to the site, a page the earlier scan didn't reach) get the answer without being asked, and the review starts with the questions that are left:

```sh
clear-a11y review audit-2/report.json --out .clear-a11y
# Carried 14 verdict(s) from earlier review session(s) 20261204-101500-1a2b3c4d: ... Carried 2 group
# answer(s) for problems repeated across pages; they filled in 5 more verdict(s). ...
```

Each verdict filled in this way is marked as carried: the panel and the audit report say "Agreed, carried from a group answer in the review by Sam on 2026-12-04 (session ...): it was given for every instance of this problem." Go back with **Previous** to the group's item (its representative) to see the answer, and then:

- choose **Agree** or **Disagree** again to give a new answer for the whole group, or
- press **Ask the group again** to undo the carried answer: every carried verdict of the group is re-opened (shown as the earlier verdict) and the group is asked from its representative, as if it were new. `--reopen-carried` does the same for every carried answer at once. A verdict carried on its own has **Ask again**.

**When a group answer is carried.** Only when what you judged still holds:

- The latest earlier decision for the problem answered for all instances. An answer given **one by one**, or withdrawn by a disagreeing spot-check, is not carried.
- The instance you judged (the representative) has the same evidence, when it is in the new scan, and no later verdict on it says otherwise (a later **Skip** included).
- No answer for the group is in the session already, and no verdict already in the session is replaced.
- An instance whose own evidence changed since an earlier verdict is not filled in. It is asked as a **spot-check** of the carried answer, with the earlier verdict and what changed. If you answer it differently, the carried answer is withdrawn from every instance you didn't see, and they are asked one by one, as with any spot-check.

Like every carried verdict, these are left out of the review time and `calibration.json`, and they never change a finding.

## Keyboard shortcuts

| Action                                           | Anywhere on the page | With focus in the panel |
| ------------------------------------------------ | -------------------- | ----------------------- |
| Agree (a real barrier)                           | Alt+Shift+A          | A                       |
| Disagree (not a barrier)                         | Alt+Shift+D          | D                       |
| Skip                                             | Alt+Shift+S          | S                       |
| Previous item                                    | Alt+Shift+B          |                         |
| Write a note                                     | Alt+Shift+N          |                         |
| New issue on the focused page element            | Alt+Shift+M          |                         |
| Move the panel to the next corner                | Alt+Shift+O          |                         |
| Hide or show the panel                           | Alt+Shift+H          |                         |
| Read the focused element (virtual screen reader) | Alt+Shift+R          |                         |

Single-letter keys only work while focus is in the panel and not in a text field, so they never clash with the page (WCAG 2.1.4). With focus on the page, Alt+Shift shortcuts leave focus where it is, so you can keep testing with the keyboard; the panel announces the next item in a live region.

## Walk a page sample (WCAG-EM)

A real audit tests a sample of pages, not every page. [`clear-a11y sample`](coverage-map.md#choose-a-sample-first-wcag-em) proposes one the way the W3C's WCAG-EM method does: the common pages, the pages of essential flows, one or two pages of each template (pages that share a layout) and a few random pages. Scan the sample, then review it with `--sample`:

```sh
clear-a11y sample https://example.com/ --essential /cart,/checkout
clear-a11y scan $(cat .clear-a11y/sample/sample.txt) --format json,html
clear-a11y review .clear-a11y/report.json --sample .clear-a11y/sample/sample.json
```

The review then walks the sampled pages in the sample's order, one page at a time. On each page you judge its findings first, as usual. Then the panel shows the **page stop**:

- **Sampled page 3 of 8**, the page's address, why it is in the sample ("the example of its template", "a common page (the contact page)", "a page of an essential flow", "a random pick"), its template and how many of the pages found share it, and how many of its findings you decided.
- **The sample**: every sampled page with its template and status, the page on screen marked "This page" (up to 30 rows; the audit report lists them all).
- A reminder to check what the scan can't judge on this page: read it, use it with the keyboard and zoom in. Log each barrier you find with **New issue**.
- **Page reviewed** (Alt+Shift+A, or A in the panel) when you are done with the page, or **Not now** (Alt+Shift+S, or S) to move on without reviewing it. An optional note is saved with the page.

Pages with no findings are in the walk too: you still open and check them. A sampled page the scan didn't load has no findings to judge, and its stop says so. **Previous** goes back from a page stop to the page's last finding; choosing again changes a page's mark.

The sample sets the pages of the session, so `--sample` and `--page` can't be combined. Findings on pages outside the sample stay in the session but aren't shown. The sample is read when a session starts; a resumed session keeps its own.

The audit report then has a **Page sample (WCAG-EM)** section: the site, the seed and the sample file, how many sampled pages you marked reviewed, how many templates have a reviewed page and how many of the pages found belong to those templates, then a table of the sampled pages (template, why each is in the sample, findings decided, issues you logged, status and note) and a table of the templates. A page counts as reviewed only when you marked it so. A reviewed template page stands for its layout, not for the content of the pages left out: their images, headings and link text still need their own check.

Marking a page never creates, changes or clears a finding.

## Order of the queue

1. Pages with `needs-review` findings first, then pages whose least certain finding is `likely`, then pages with only violations.
2. Within a page: the default state first, then each hidden state. Each page and state is loaded once.
3. Within a page state: `needs-review`, then `likely`, then `violation` (a quick confirm).
4. A problem repeated on several pages is shown once, on the first page in this order. Its spot-checks open right after you decide it; then the queue goes on where it was.

With `--sample`, pages come in the sample's order instead of point 1, each followed by its page stop (see [walk a page sample](#walk-a-page-sample-wcag-em)).

## Log an issue the scan missed

Press **New issue**, or focus the element on the page and press Alt+Shift+M. Choose the element (**Choose element on page** and click it, or **Use last focused element**), pick the WCAG success criterion, describe what is wrong and **Save issue**. It becomes a finding from engine `human`, rule `human/manual`, with the selector of the element you chose.

When you save the issue, Clear A11Y captures evidence for the developer who will fix it and stores it with the issue:

| Evidence           | What it is                                                                                                                                                                        | Where it is stored                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Screenshot         | The element with a 24 px margin around it (PNG; JPEG if the PNG is over 1 MB). The review panel is hidden while it is taken.                                                      | `evidence.screenshot`              |
| Visible page       | The part of the page that was on screen (JPEG).                                                                                                                                   | `evidence.data.viewportScreenshot` |
| Keyboard path      | The elements you moved focus through to reach the element, ending at it (at most 50). Only when you reached the element with the keyboard; a click on the page starts a new path. | `evidence.focusPath`               |
| Accessibility tree | The element's role, accessible name, states and children, as Playwright's ARIA snapshot (at most 40 lines).                                                                       | `evidence.axTree`                  |
| Screen reader      | What the virtual screen reader says for the element and the items just before and after it, one stop per line. See below.                                                         | `evidence.announcement`            |

Each part is captured on its own; one that fails is left out and never stops the issue from being saved. Turn screenshots off with `"output": { "screenshots": false }` in the config; the keyboard path, the accessibility tree and the screen reader text are still saved. The audit report shows all of it under each logged issue. The fields are the same ones scan findings use, and `clear-a11y issues` files logged issues as tickets with this evidence (see [issues the tester logged](tickets.md#verdicts-from-guided-review)).

The screen reader text comes from Clear A11Y's virtual screen reader (the same offline model engine-at uses, [ADR 0013](adr/0013-virtual-screen-reader.md)), not from VoiceOver, NVDA or JAWS: real screen readers word things differently. It reads the page from the top with "next item" until just past the element (at most 1,500 stops and 15 seconds), and keeps up to 3 stops before it, up to 10 inside it (the rest are counted) and up to 3 after it. Each line says where it is:

```text
Before: link, Shoes
Before: end of navigation, Main
This element: link, Trail Shop
After: heading, Trail shoes, level 1
```

It is read-only: nothing on the page is focused or clicked, and the review panel, which lives in a shadow root, is not read. When the element is hidden from screen readers, the reading never reaches it and nothing is stored. The audit report shows the lines in the issue's **Screen reader** block, with a note that they are from the virtual screen reader when the issue was logged; a ticket shows them under "Virtual screen reader".

Screenshots of the site you review are your data. They are stored as image data inside `session.json`, `audit.json` and `audit.html` in the session folder and go nowhere else: they are not in the fixture drafts below, and the session folder must not be committed.

The session also keeps a sanitized copy of the element and its nearest meaningful ancestor (a landmark, form, list, table or anything with a role), with computed styles inlined, so it can become a fixture draft later. The copy is sanitized before it is saved: see the next section.

## Export missed issues as fixture drafts

Every issue you log is something the scan missed, which is exactly what our fixtures and benchmark need. Export them as drafts:

```sh
clear-a11y review .clear-a11y/review/20261204-101500-1a2b3c4d --export-missed missed-drafts
```

For each logged issue it writes:

| File                                           | What it is                                                                                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `fixtures/site/wcag/<sc>-missed-<id>.html`     | A minimal fixture page: the element (id `missed-issue`) and its nearest meaningful ancestor, computed styles inlined. Never the full page. |
| `fixtures/expected/wcag/<sc>-missed-<id>.json` | The expected-findings entry: success criterion, selector `#missed-issue`, your description. `layer` is `TODO` for you to set.              |
| `issues/<sc>-missed-<id>.md`                   | A "Missed issue (false negative)" report with the fields of the issue form, to paste or file with `gh issue create --body-file`.           |
| `README.md`                                    | What was removed from each draft and what is left for you to check.                                                                        |

It opens no browser and needs a session folder, not a report.

**Nothing is filed or sent.** The export is local files only. Sanitizing is not optional, and it happens before the copy is even saved in the session:

- All text, and text in attributes (`alt`, `title`, `aria-label`, `placeholder`, `value`), is replaced by placeholder words of the same lengths, so the layout stays close. Empty `alt` stays empty. Numbers become zeros.
- URLs are removed: links point at `#`, images become a grey placeholder, `srcset`, form actions and CSS `url()` go.
- Scripts, inline event handlers, `class`, `style` and `data-*` attributes are removed. Computed styles are inlined instead; font families become `sans-serif`, `serif` or `monospace`.
- Ids are renamed (`id-1`, `id-2`, ...) and references to them (`for`, `aria-labelledby`, `aria-describedby`, ...) follow. Form field names become `field-1`, ... Custom element names become `custom-element-1`, ...
- Your note keeps its words, but URLs, emails and long numbers in it become `[url]`, `[email]` and `[number]`.
- No screenshots.

A person must still check every file before sharing it: a distinctive layout or a name in your own note can still identify a site. Hover and focus styles, scripts and shadow DOM are not copied, so barriers that depend on them need a little hand work; each draft's notes say what applies. Issues logged before this copy existed export as stubs with a `TODO` selector.

See "From a missed issue to a fixture" in [CONTRIBUTING.md](../CONTRIBUTING.md) for the rest of the way into the benchmark.

## Verdicts never change findings

Your verdict is stored next to the finding, not in it:

- `confirmed`: you agree it is a real barrier.
- `rejected`: you disagree. The finding stays in the session and in the audit report, listed as rejected. Rejections are false-positive feedback for the checks.
- `skipped`: you looked but did not decide.

A verdict never changes a finding's tier and never removes a finding. See [ADR 0019](adr/0019-human-verdict-layer.md).

## Answers from the HTML report

The HTML report has a yes/no queue for `needs-review` findings and a **Download answers (JSON)** button. Merge that file into a review session:

```sh
clear-a11y review .clear-a11y/report.json --import-answers clear-a11y-review-answers.json
```

Every needs-review question is phrased so that **Yes means the element meets the criterion**. So "No" becomes `confirmed` and "Yes" becomes `rejected`. Imported answers have no review time. A verdict you gave on the live page always wins over an imported answer. Use `--no-browser` to import and write the audit report without opening a window.

## Logged-in sites

The review browser uses the same storage state as scans: `auth.storageState` in the config file, or `--storage-state <file>`. Never commit that file.

## Safety

The page under review runs with the states engine's route guard on: every non-GET request (form posts, API writes) is blocked, and so is navigation away from the page. You can click around and open menus, but you cannot submit data or leave the page by accident.

The page is untrusted. The overlay only acts on real key presses and clicks, and its messages to the CLI carry a per-session token, so a page script can't record verdicts for you.

## Output

Everything goes to `<out>/review/<session id>/` (default `.clear-a11y/review/...`):

| File               | What it is                                                                                                                                                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session.json`     | The session: tester, source report, scope, findings snapshot, verdicts (and where carried ones came from, and the gallery or group they belong to), group decisions, time per item, new issues (with their evidence and sanitized page copy), and every page's title and main heading (`titles`). |
| `audit.html`       | The audit report to hand to a product team. Self-contained, no scripts, accessible.                                                                                                                                                                                                               |
| `audit.json`       | The same audit report as JSON (`format: "clear-a11y-audit"`).                                                                                                                                                                                                                                     |
| `calibration.json` | Every verdict in the desktop app's calibration format, for tuning tiers later.                                                                                                                                                                                                                    |

See [a sample review](review-demo/) on the fixture pages: overlay screenshots and an exported audit report.

`clear-a11y issues` reads the session too: findings you disagreed with are not filed as tickets, the tickets of findings you agreed with say a reviewer confirmed them, and the issues you logged are filed with their evidence. See [verdicts from guided review](tickets.md#verdicts-from-guided-review).

The audit report lists confirmed findings, issues you logged, rejected findings, and anything skipped or not reviewed yet, grouped by page. It has the success criteria covered (every criterion you decided at least one finding for), the tester, the dates and the total review time with the average per item. Its **Page titles** section has the same table as the panel, with every page: address, title, main heading and how many other pages share the title. A review of a page sample adds the **Page sample (WCAG-EM)** section with the sample and how much of it was reviewed.

## Calibration format

`calibration.json` uses the desktop app's export format (`format: "clear-a11y-calibration"`, version 1). Each answer has `answer` (`yes`, `no` or `skip`, following the question convention above: `no` means a barrier) and, from guided review, `verdict` (`confirmed`, `rejected` or `skipped`). An answer copied from a group verdict to an instance you didn't see also has `appliedFromGroup`, the group's instance key, so tuning can weigh it apart from answers given on the element itself. When a spot-check disagrees, the copied answers are withdrawn: they drop out of `calibration.json`, and the desktop app removes them from its calibration data too.

A verdict carried from an earlier session has `carried: { session, tester, carriedAt }` in `session.json`, naming the session and tester that gave it; `decidedAt` stays the time it was given. Earlier verdicts that were not carried (the evidence changed, or you re-opened them) are kept under `carry.earlier`, keyed by finding id, with what changed. Sessions without `carry` still load.

In `session.json`, a verdict copied from a group decision has `group: { key, applied: true }`; the representative and spot-checks have `applied: false`. The decision itself is in `groups`, keyed by the same instance key: the representative, the verdict, the choice (`all`, `spot-check` or `one-by-one`), the instances it covered, the spot-checks, and `overruledBy` when a spot-check disagreed. A decision carried from an earlier session also has `carried: { session, tester, carriedAt }`, and the verdicts it filled in have `carried.fromGroup: true`. Sessions without `groups` still load. A verdict given in an images-of-text gallery has `group: { key: "gallery:<rule>|<page>|<viewport>|<state>", applied: false }`, and one copied to the same image on another page has `applied: true`; a gallery has no entry in `groups`, because each image has its own answer.

## Options

| Option                      | What it does                                                                                                     |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `--tester <name>`           | Name on the audit report. Ignored when resuming someone else's session.                                          |
| `-o, --out <dir>`           | Folder for scans of URLs and review sessions (default `.clear-a11y`).                                            |
| `-c, --config <file>`       | Config file, for scanning URLs and loading pages.                                                                |
| `--storage-state <file>`    | Playwright storage state for logged-in sites.                                                                    |
| `--page <list>`             | Only review findings on these page URLs.                                                                         |
| `--sample <file>`           | Walk the pages of a `sample.json` from `clear-a11y sample` in order, and report the sample and its coverage.     |
| `--import-answers <file>`   | Merge the answers downloaded from the HTML report.                                                               |
| `--no-browser`              | Do not open a browser: only import answers and write the audit report.                                           |
| `--export-missed <dir>`     | Write fixture drafts for the issues logged in a session (local only).                                            |
| `--previous-session <list>` | Earlier session folders to carry verdicts from (default: every session in `<out>/review` with a page in common). |
| `--no-carry`                | Ask every question again: carry no verdicts from earlier sessions.                                               |
| `--reopen-carried`          | Ask again the questions whose verdicts were carried.                                                             |

`clear-a11y review --help` lists every option; the docs site has the generated CLI reference.
