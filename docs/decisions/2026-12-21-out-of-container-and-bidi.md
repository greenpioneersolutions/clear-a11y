## 2026-12-21: Text drawn in another box, and mixed-direction text, are two engine-at rules read from the DOM (#199)

- **Decision:** Two new engine-at rules for 1.3.2, both run in the sequence checks (`src/lib/placement-checks.ts`), so `"virtualScreenReader": false` leaves them on.
  - `at/content-out-of-container` (`needs-review`; `likely` when the text is the `<label for>`, or the `aria-labelledby`, `aria-describedby` or `aria-errormessage` target, of a field inside the box it is drawn in). It reports text moved by `position: absolute`, a relative offset, a translation or a negative margin when all of these hold:
    - the smallest box with visible edges (a border on three sides, its own background or a shadow) that holds 90% of it is at least three times its size and has text of its own;
    - that box is not its ancestor or descendant in the DOM;
    - at least 60 visible characters are read between the text and the box.

    Text moved over another part of its own box doesn't count, unless the code ties it to a field there.

  - `at/mixed-direction-text` (`needs-review`). It runs a subset of the Unicode bidirectional algorithm (`src/lib/bidi.ts`) over right-to-left passages in left-to-right blocks: the whole block when it starts right to left, inline elements, and quoted text. Each passage is laid out by the block's direction and again right to left, and the rule reports it when the two draw different text. Passages with `dir`, `<bdi>` or isolating `unicode-bidi`, and blocks with explicit bidi controls, are left alone.
- **Why:** These are #199 leads 1 and 3. `at/reading-order` compares siblings only, so a badge or hint rendered in a portal and drawn onto a card never shared a parent with what it sits on. Mixed-direction text is a sufficient technique pair (H34, H56) that no tool checked. Visible edges stand for "a group users see": without them, being inside a box on screen means nothing to a sighted reader. The 60-character gap keeps out badges that sit next to their box in the DOM. `likely` needs proof in the code of where the text belongs, because only then is "it belongs to that box" not a guess. For bidi, the layout is deterministic, but whether a moved product code or full stop changes the meaning is a judgment, so the rule asks. Comparing drawn glyphs, with brackets mirrored, keeps out passages that only differ in index order.
- **Alternatives:**
  - Reporting through `at/reading-order`. Its sibling-order evidence and question don't fit, and one rule id makes the benchmark unable to tell the layers apart.
  - Counting semantic containers (`section`, `li`) without visible edges as boxes. Too many layouts would match.
  - Using `likely` for every bidi break. The issue sets `needs-review`.
  - Taking a full bidi library. It adds a dependency for a page-level check, and it would still need our passage rules.
  - Lead 2 (a 320 px engine-at pass in the runner) and lead 4 (an AI judge) are separate PRs.
