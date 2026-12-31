---
engine: engine-static
---

# Static rules (axe-core)

The static layer runs [axe-core](https://github.com/dequelabs/axe-core) on every page and state, limited to rules tagged with a WCAG 2.0, 2.1 or 2.2 success criterion at level A or AA. Best-practice rules without a success criterion are not run.

| axe result                  | Clear A11Y tier                        | Confidence |
| --------------------------- | -------------------------------------- | ---------- |
| violation                   | `violation`                            | 0.95       |
| incomplete ("needs review") | `needs-review`, with a yes/no question | 0.5        |

axe-core also runs inside every same-origin frame, nested frames included, so an image without alt text in an embedded page is found like one in the page itself. A finding inside a frame names the frame first, then the element: `#gallery-frame >>> #side-view`. Frames from another origin (a video player, a map or an advert served from another site) and sandboxed frames are not scanned. Two axe results are left out for frames: `bypass` on a frame's own document, because a way past repeated blocks belongs to the page, and axe's `frame-focusable-content` rule, because it also reports frames nobody can see or reach; [`keyboard/iframe-excluded-from-tab-order`](../keyboard/iframe-excluded-from-tab-order.md) checks that failure.

Rule ids are `static/<axe rule id>`, for example `static/image-alt` or `static/color-contrast`. Each finding links to the Deque University page for the rule in its `fix` text.

## Questions the engine settles

axe asks (`needs-review`) whenever it can't decide. For some questions the engine reads the page and answers them itself, so a person isn't asked about a pattern that is fine. Each rule page says how; in short:

- [`aria-conditional-attr`](aria-conditional-attr.md): ARIA attribute used where its role doesn't allow it.
- [`aria-deprecated-role`](aria-deprecated-role.md): deprecated ARIA role.
- [`aria-hidden-focus`](aria-hidden-focus.md): focus-trap sentinels inside `aria-hidden` that send focus straight on to visible content.
- [`color-contrast`](color-contrast.md): SVG text, list-box selects, text under a state's own popup, and text that starts out of view in a box that scrolls, measured from what the page draws.
- [`frame-title-unique`](frame-title-unique.md): frames that share a name and show the same page, or advert slots that show adverts.
- [`no-autoplay-audio`](no-autoplay-audio.md): media the page gives a pause, stop or mute control for.
- [`th-has-data-cells`](th-has-data-cells.md): a table with header cells and no data cell at all, such as an orders table with only its header rows before there are any orders. With no data anywhere, no data can lose its link to a header (1.3.1), so the question is dropped. A table with any data cell keeps it.

These checks only settle questions. They don't change axe's `violation` results.

## Our own pages for axe rules

For the axe rules that fire most, we write our own page: what the rule catches, who it affects, how to fix it with code, a correct pattern that a fixture proves produces no finding, and how to retest. The pages are in our own words and link to Deque University and the W3C Understanding documents for more. Pages so far:

- [`area-alt`](area-alt.md): image map area without a text alternative.
- [`aria-allowed-attr`](aria-allowed-attr.md): ARIA attribute the element's role doesn't support.
- [`aria-braille-equivalent`](aria-braille-equivalent.md): braille-only label or role description with no spoken version.
- [`aria-command-name`](aria-command-name.md): custom button, link or menu item without a name.
- [`aria-hidden-body`](aria-hidden-body.md): whole page hidden from screen readers.
- [`aria-hidden-focus`](aria-hidden-focus.md): hidden content that keyboard focus can still reach.
- [`aria-input-field-name`](aria-input-field-name.md): custom input without a name.
- [`aria-meter-name`](aria-meter-name.md): meter without a name.
- [`aria-progressbar-name`](aria-progressbar-name.md): progress bar without a name.
- [`aria-prohibited-attr`](aria-prohibited-attr.md): name given to an element that can't have one.
- [`aria-required-attr`](aria-required-attr.md): role without the state it needs.
- [`aria-required-children`](aria-required-children.md): role without the child roles it needs.
- [`aria-required-parent`](aria-required-parent.md): role outside the parent role it needs.
- [`aria-roles`](aria-roles.md): role that isn't a real ARIA role.
- [`aria-tab-name`](aria-tab-name.md): tab without a name.
- [`aria-toggle-field-name`](aria-toggle-field-name.md): custom checkbox, radio or switch without a name.
- [`aria-tooltip-name`](aria-tooltip-name.md): tooltip without text.
- [`aria-valid-attr`](aria-valid-attr.md): ARIA attribute name that doesn't exist.
- [`aria-valid-attr-value`](aria-valid-attr-value.md): ARIA attribute with an invalid value.
- [`autocomplete-valid`](autocomplete-valid.md): autocomplete value that browsers don't recognize.
- [`avoid-inline-spacing`](avoid-inline-spacing.md): text spacing locked in a style attribute.
- [`blink`](blink.md): text in a blink element.
- [`button-name`](button-name.md): button without a name.
- [`bypass`](bypass.md): no way to skip the repeated header and menu.
- [`color-contrast`](color-contrast.md): text with too little contrast against its background.
- [`definition-list`](definition-list.md): description list with other content inside.
- [`dlitem`](dlitem.md): term or definition outside a description list.
- [`document-title`](document-title.md): page without a title.
- [`duplicate-id-aria`](duplicate-id-aria.md): id used twice where a label or ARIA points at it.
- [`form-field-multiple-labels`](form-field-multiple-labels.md): form field with more than one label.
- [`frame-title`](frame-title.md): frame without a title.
- [`frame-title-unique`](frame-title-unique.md): frames that share a title.
- [`html-has-lang`](html-has-lang.md): page without a language.
- [`html-lang-valid`](html-lang-valid.md): page language is not a valid language code.
- [`html-xml-lang-mismatch`](html-xml-lang-mismatch.md): page `lang` and `xml:lang` name different languages.
- [`image-alt`](image-alt.md): image without a text alternative.
- [`input-button-name`](input-button-name.md): input button without a name.
- [`input-image-alt`](input-image-alt.md): image button without alt text.
- [`label`](label.md): form field without a label.
- [`label-content-name-mismatch`](label-content-name-mismatch.md): control whose name leaves out its visible text.
- [`link-in-text-block`](link-in-text-block.md): link in text told apart by color alone.
- [`link-name`](link-name.md): link without a name.
- [`list`](list.md): list with children that aren't list items.
- [`listitem`](listitem.md): list item outside a list.
- [`marquee`](marquee.md): scrolling text in a marquee element.
- [`meta-refresh`](meta-refresh.md): page that reloads or redirects on a timer.
- [`meta-viewport`](meta-viewport.md): viewport tag that turns off or limits zoom.
- [`nested-interactive`](nested-interactive.md): control inside another control.
- [`no-autoplay-audio`](no-autoplay-audio.md): sound that plays on its own.
- [`object-alt`](object-alt.md): embedded object without a text alternative.
- [`role-img-alt`](role-img-alt.md): element with `role="img"` without a text alternative.
- [`scrollable-region-focusable`](scrollable-region-focusable.md): scrolling area that the keyboard can't reach.
- [`select-name`](select-name.md): dropdown without a label.
- [`server-side-image-map`](server-side-image-map.md): image map that only works with a mouse.
- [`summary-name`](summary-name.md): details summary without a name.
- [`svg-img-alt`](svg-img-alt.md): SVG image without a text alternative.
- [`target-size`](target-size.md): small target too close to its neighbors.
- [`td-headers-attr`](td-headers-attr.md): table cell headers that point at the wrong cells.
- [`th-has-data-cells`](th-has-data-cells.md): table header with no data cells.
- [`valid-lang`](valid-lang.md): invalid language code on part of a page.
- [`video-caption`](video-caption.md): video without a captions track.

With these, every WCAG A and AA rule the static layer runs in axe-core 4.14.0 has a page. axe's experimental and deprecated rules, which axe leaves off, and `frame-focusable-content`, which the static layer turns off (see above), have none.

When a rule has a page, `fix_guidance`, `fix_context`, `clear-a11y explain`, `clear-a11y fix` and the HTML report use it: its guidance, code and correct pattern, with the Deque University link kept under further reading. Rules without a page of their own link to Deque University. A finding that merged an axe rule with one of our rules ([ADR 0005](../../adr/0005-overlapping-rules.md)) shows our rule's page first.

[CONTRIBUTING.md](../../../CONTRIBUTING.md#writing-a-page-for-an-axe-core-rule) explains the page format. When an axe-core upgrade removes a rule, changes its WCAG criteria or moves its Deque University page, the knowledge build and `docs:build` fail and name the page to update.

## Which axe rules fire most

The table below ranks the axe rules the static layer runs by how often they fire on the pages we benchmark: the seeded fixtures, the three external sources (GDS, W3C BAD and the W3C ACT test cases) and the Playwright example's demo site. Rules are ordered by the number of sources they fire in, then by the number of pages, then by the number of findings. A rule that one source tests on purpose (the ACT test cases have many pages per rule) doesn't outrank a rule that shows up everywhere. The first 20 get a page first.

This is test material, not real sites, and it shows: many ACT test-case pages have no `lang` or `<title>`, which lifts `html-has-lang` and `document-title`. The Playwright example's demo site had no axe findings. A team that runs the analytics server can check the ranking against its own top rules (`GET /runs/summary`).

Only rules the static layer runs can have a page. axe's best-practice rules without a WCAG success criterion, such as `region`, `landmark-one-main`, `landmark-unique` and `heading-order`, are not run, so they are not in the table.

<!-- axe-ranking:start -->

_Produced by `pnpm nx run knowledge:rank-axe-rules -- --write` with axe-core 4.14.0. Pages scanned per source in parentheses._

| #   | axe rule                      | WCAG         | Sources | Pages | Findings | Seeded (279) | ACT (608) | GDS (79) | BAD (8) | Playwright example (3) | First 20 |
| --- | ----------------------------- | ------------ | ------- | ----- | -------- | ------------ | --------- | -------- | ------- | ---------------------- | -------- |
| 1   | `html-has-lang`               | 3.1.1        | 4       | 61    | 61       | 1            | 54        | 2        | 4       | 0                      | yes      |
| 2   | `color-contrast`              | 1.4.3        | 4       | 40    | 181      | 5            | 22        | 5        | 8       | 0                      | yes      |
| 3   | `target-size`                 | 2.5.8        | 4       | 20    | 71       | 1            | 9         | 2        | 8       | 0                      | yes      |
| 4   | `label`                       | 4.1.2        | 4       | 20    | 34       | 1            | 13        | 5        | 1       | 0                      | yes      |
| 5   | `image-alt`                   | 1.1.1        | 4       | 15    | 133      | 2            | 8         | 1        | 4       | 0                      | yes      |
| 6   | `document-title`              | 2.4.2        | 3       | 142   | 142      | 1            | 139       | 2        | 0       | 0                      | yes      |
| 7   | `video-caption`               | 1.2.2        | 3       | 28    | 28       | 2            | 25        | 1        | 0       | 0                      | yes      |
| 8   | `link-name`                   | 2.4.4, 4.1.2 | 3       | 16    | 31       | 0            | 10        | 2        | 4       | 0                      | yes      |
| 9   | `button-name`                 | 4.1.2        | 3       | 9     | 9        | 2            | 6         | 1        | 0       | 0                      | yes      |
| 10  | `label-content-name-mismatch` | 2.5.3        | 2       | 23    | 24       | 2            | 21        | 0        | 0       | 0                      | yes      |
| 11  | `frame-title`                 | 4.1.2        | 2       | 13    | 13       | 0            | 12        | 1        | 0       | 0                      | yes      |
| 12  | `valid-lang`                  | 3.1.2        | 2       | 10    | 10       | 0            | 9         | 1        | 0       | 0                      | yes      |
| 13  | `aria-valid-attr-value`       | 4.1.2        | 2       | 6     | 7        | 2            | 4         | 0        | 0       | 0                      | yes      |
| 14  | `select-name`                 | 4.1.2        | 2       | 6     | 7        | 0            | 2         | 0        | 4       | 0                      | yes      |
| 15  | `html-lang-valid`             | 3.1.1        | 2       | 6     | 6        | 0            | 5         | 1        | 0       | 0                      | yes      |
| 16  | `input-image-alt`             | 1.1.1, 4.1.2 | 2       | 5     | 5        | 0            | 3         | 2        | 0       | 0                      | yes      |
| 17  | `meta-refresh`                | 2.2.1        | 2       | 5     | 5        | 1            | 4         | 0        | 0       | 0                      | yes      |
| 18  | `no-autoplay-audio`           | 1.4.2        | 2       | 4     | 4        | 1            | 3         | 0        | 0       | 0                      | yes      |
| 19  | `scrollable-region-focusable` | 2.1.1, 2.1.3 | 2       | 3     | 3        | 0            | 2         | 1        | 0       | 0                      | yes      |
| 20  | `list`                        | 1.3.1        | 2       | 2     | 2        | 0            | 1         | 1        | 0       | 0                      | yes      |
| 21  | `bypass`                      | 2.4.1        | 1       | 95    | 95       | 0            | 95        | 0        | 0       | 0                      |          |
| 22  | `avoid-inline-spacing`        | 1.4.12       | 1       | 13    | 13       | 0            | 13        | 0        | 0       | 0                      |          |
| 23  | `aria-required-children`      | 1.3.1        | 1       | 12    | 13       | 0            | 12        | 0        | 0       | 0                      |          |
| 24  | `autocomplete-valid`          | 1.3.5        | 1       | 10    | 10       | 0            | 10        | 0        | 0       | 0                      |          |
| 25  | `frame-title-unique`          | 4.1.2        | 1       | 8     | 16       | 0            | 8         | 0        | 0       | 0                      |          |
| 26  | `aria-required-parent`        | 1.3.1        | 1       | 8     | 14       | 0            | 8         | 0        | 0       | 0                      |          |
| 27  | `aria-hidden-focus`           | 4.1.2        | 1       | 7     | 7        | 0            | 7         | 0        | 0       | 0                      |          |
| 28  | `object-alt`                  | 1.1.1        | 1       | 6     | 6        | 0            | 6         | 0        | 0       | 0                      |          |
| 29  | `meta-viewport`               | 1.4.4        | 1       | 5     | 5        | 0            | 5         | 0        | 0       | 0                      |          |
| 30  | `nested-interactive`          | 4.1.2        | 1       | 5     | 5        | 0            | 5         | 0        | 0       | 0                      |          |
| 31  | `th-has-data-cells`           | 1.3.1        | 1       | 5     | 5        | 0            | 5         | 0        | 0       | 0                      |          |
| 32  | `svg-img-alt`                 | 1.1.1        | 1       | 4     | 4        | 0            | 4         | 0        | 0       | 0                      |          |
| 33  | `td-headers-attr`             | 1.3.1        | 1       | 4     | 4        | 0            | 4         | 0        | 0       | 0                      |          |
| 34  | `aria-input-field-name`       | 4.1.2        | 1       | 3     | 3        | 0            | 3         | 0        | 0       | 0                      |          |
| 35  | `summary-name`                | 4.1.2        | 1       | 3     | 3        | 0            | 3         | 0        | 0       | 0                      |          |
| 36  | `aria-required-attr`          | 4.1.2        | 1       | 2     | 2        | 0            | 2         | 0        | 0       | 0                      |          |
| 37  | `dlitem`                      | 1.3.1        | 1       | 1     | 2        | 0            | 0         | 1        | 0       | 0                      |          |
| 38  | `area-alt`                    | 2.4.4, 4.1.2 | 1       | 1     | 1        | 0            | 1         | 0        | 0       | 0                      |          |
| 39  | `aria-command-name`           | 4.1.2        | 1       | 1     | 1        | 0            | 1         | 0        | 0       | 0                      |          |
| 40  | `blink`                       | 2.2.2        | 1       | 1     | 1        | 0            | 0         | 1        | 0       | 0                      |          |
| 41  | `link-in-text-block`          | 1.4.1        | 1       | 1     | 1        | 1            | 0         | 0        | 0       | 0                      |          |
| 42  | `listitem`                    | 1.3.1        | 1       | 1     | 1        | 0            | 0         | 1        | 0       | 0                      |          |
| 43  | `marquee`                     | 2.2.2        | 1       | 1     | 1        | 0            | 0         | 1        | 0       | 0                      |          |
| 44  | `role-img-alt`                | 1.1.1        | 1       | 1     | 1        | 0            | 1         | 0        | 0       | 0                      |          |

<!-- axe-ranking:end -->

## Why axe isn't enough on its own

axe checks what can be decided from the DOM and computed styles. It can't tell whether focus moves in a sensible order, whether a modal traps focus, whether content reflows at 320px or whether an error message is announced. Those are covered by the keyboard, states, visual, accessibility-tree and widget engines. The benchmark's "found by" table shows which layer caught each issue.

## What axe catches on the WCAG 2.2 fixtures

The `fixtures/site/wcag/` area has one barrier per WCAG 2.2 A/AA criterion. axe-core finds these on its own:

| Criterion               | Fixture                                      | axe rule                               | Tier           |
| ----------------------- | -------------------------------------------- | -------------------------------------- | -------------- |
| 2.4.2 Page Titled       | `wcag/2-4-2-page-titled.html` (no `<title>`) | `document-title`                       | `violation`    |
| 2.2.1 Timing Adjustable | `wcag/2-2-1-timing-adjustable.html`          | `meta-refresh`                         | `violation`    |
| 1.4.1 Use of Color      | `wcag/1-4-1-use-of-color.html`               | `link-in-text-block`                   | `violation`    |
| 1.2.2 Captions          | `wcag/1-2-2-captions.html`                   | `video-caption` (incomplete)           | `needs-review` |
| 1.2.4 Captions (Live)   | `wcag/1-2-4-live-captions.html`              | `video-caption` (incomplete, as 1.2.2) | `needs-review` |
| 1.4.2 Audio Control     | `wcag/1-4-2-audio-control.html`              | `no-autoplay-audio` (incomplete)       | `needs-review` |

axe does **not** catch the 1.3.1 fixture (`wcag/1-3-1-info-relationships.html`, a data table whose header row is bold `<td>` cells): its data-table heuristics treat the table as a layout table, so `td-has-header` never runs. `autocomplete-valid` only reports invalid tokens, not missing ones (`at/autocomplete-missing` covers those), and axe has no rule for 3.1.2 Language of Parts beyond checking that `lang` values are valid.

## Our own checks in the static layer

Where axe misses a form of a barrier that can still be decided from the DOM alone, the static layer adds its own rule, with its own page:

- [`static/meta-viewport-zoom-blocked`](meta-viewport-zoom-blocked.md) (1.4.4): a viewport meta tag that blocks zoom with a value axe's `meta-viewport` doesn't read, such as `user-scalable=invalid` or `maximum-scale=no`. It only reports tags axe didn't already report.
- [`static/frame-same-name-different-content`](frame-same-name-different-content.md) (4.1.2): frames that share an accessible name (from `title`, `aria-label` or `aria-labelledby`) but load different pages (ACT 4b1c6c). The engine opens the frames it can read; when they load the same page, axe's `frame-title-unique` question is dropped instead.
- [`static/frame-name-mismatch`](frame-name-mismatch.md) (4.1.2, `needs-review`): a frame whose name shares no word with the page loaded in it (its title, first heading or the start of its text), such as a map titled "Newsletter sign-up". The engine opens the frames it can read and asks a person.
- [`static/color-without-background`](color-without-background.md) (1.4.3, 1.4.8, `needs-review`): colors set with HTML attributes (`<font color>`, `<body text>`, `bgcolor`, `background`) where an element with text gets only half of a pair, such as `<body bgcolor>` with no text color (W3C failure F24). At most one question per page; colors set only in CSS are not read.

## Fixtures

- Barriers: `fixtures/site/static/*.html`
- Correct pattern: `fixtures/site/static/ok.html`
