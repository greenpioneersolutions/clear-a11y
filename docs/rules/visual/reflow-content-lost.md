---
id: visual/reflow-content-lost
title: Content or functions lost at 320 CSS px
engine: engine-visual
wcag: [1.4.10]
tier: needs-review
---

# Content or functions lost at 320 CSS px

**Rule:** `visual/reflow-content-lost` · **WCAG:** 1.4.10 · **Tier:** `likely` (navigation or form fields gone, nothing replaces them; or the menu at 320 px doesn't show them) / `needs-review` (other cases) · **Engine:** `engine-visual`

## What it catches

Links, buttons or form fields that the page shows at full width disappear at 320 CSS px wide, and nothing on the narrow page leads to them. Typical cases are WCAG failure [F102](https://www.w3.org/WAI/WCAG22/Techniques/failures/F102): navigation hidden with `display: none` in a small-screen media query with no menu button to replace it, and a menu button that doesn't open.

## Who it affects

People with low vision who zoom to 400%, and people on small screens. The functions are simply not there for them: they can't reach the pages the hidden links lead to or use the hidden controls.

## How it's measured

The check runs when the scan viewport is at least 1024px wide (so there is a wide layout to compare with), in the page's own state.

1. In the page's own layout, the engine lists the links, buttons and form fields people can see: rendered, not visually hidden, not moved off the page, not inside `aria-hidden="true"`. Open shadow roots are included.
2. It lays the page out at 320 × 256 CSS px and lists them again. An item is **lost** when it isn't shown and nothing shown offers the same function: a link to the same address, or a link, button or field with the same name (a desktop search field and a search field in the mobile menu with the same label are the same function).
3. Controls that only appear at 320 px and show other content (`aria-expanded="false"`, `popovertarget`, `commandfor`, or the summary of a closed `<details>`) are opened one at a time, up to four. Items that appear are no longer lost. Each control is closed again afterwards (clicked again, or Escape).
4. What is still lost is reported, grouped by the region it sits in (`nav`, `header`, `footer`, `form`...):
   - **Nothing new appears at 320 px**: `likely` when the lost items include a navigation link or a form field, `needs-review` otherwise.
   - **The new controls were opened and don't show the items**: `needs-review`, because they may still be reachable on another page.
   - **A new control appears that the engine didn't open** (a "Back to the list" button, a link): nothing is reported. It may lead to the content, which can't be told without following it.

5. When state discovery is on (the `states` engine), the runner then checks each `needs-review` finding against the menus people get at 320 px (#197). It loads the page fresh at 320 × 256 CSS px, lets engine-states find what opens there (menus, dialogs, disclosures and popovers, clicked as a person would, including menu buttons shown at every width and buttons without `aria-expanded`), and opens up to four of them, one per fresh load. An item counts as back when it shows, or a link to the same address or an item with the same name shows:
   - **Every listed item comes back**: they are reachable at 320 px, so the question is dropped and listed with the scan's resolved findings, with the states that showed them (`mechanism: "menu-replay"`).
   - **Items are still missing and a menu was opened** (a state engine-states classes as a menu, or a dialog, disclosure or popover whose button is named "Menu", "Navigation", "More" or similar): the menu doesn't lead to them, so the finding becomes `likely`. The evidence lists the menus opened and the items still missing (`menuReplay`).
   - Anything else (nothing opens at 320 px, only states that aren't menus, more than four to open, the time runs out, or a list of 20 items that may be cut) keeps the question.

The question asks: "At 320 CSS px wide, can people still reach X some other way?" The evidence lists the missing items (selector, kind, name, link target) and the controls that were opened. The screenshot shows the region at full width, after the viewport is restored, so you can see what disappears.

**Limits.** Text and headings that disappear aren't compared, only links, buttons and form fields: layouts often drop a label or a heading that only makes sense in the wide layout. Menu buttons without `aria-expanded` (or `popovertarget`) aren't opened, so their pages are not reported. Only the page's own state is compared; the runner opens the narrow layout's menus (step 5) only to settle or raise a question, not to report content the engine didn't. Same-origin frames are not compared.

## How to fix

Keep every function reachable at narrow widths. Move navigation behind a button that really opens it, and say whether it's open:

```html
<button type="button" aria-expanded="false" aria-controls="main-nav">Menu</button>
<nav id="main-nav" aria-label="Main">...</nav>
<script>
  button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('open', open);
  });
</script>
```

Move secondary links into the footer or the menu instead of hiding them, and keep form fields such as search available in the menu with the same label.

## WCAG

[SC 1.4.10 Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) (AA): content can be presented without loss of information or functionality at a width equivalent to 320 CSS px. Failure [F102](https://www.w3.org/WAI/WCAG22/Techniques/failures/F102): content disappearing and not being available when content has reflowed.

## Examples

- Barrier (`likely`): [`fixtures/site/visual/reflow-content-lost.html`](../../../fixtures/site/visual/reflow-content-lost.html) (navigation hidden, no menu button)
- Barrier (`needs-review`): [`fixtures/site/visual/reflow-content-lost-menu.html`](../../../fixtures/site/visual/reflow-content-lost-menu.html) (a menu button that doesn't open)
- Barrier (`likely` after the runner opens the menu): [`fixtures/site/visual/reflow-menu-replay.html`](../../../fixtures/site/visual/reflow-menu-replay.html) (a menu button shown at every width whose menu leaves out the header's quick links)
- Correct pattern: [`fixtures/site/visual/reflow-content-lost-ok.html`](../../../fixtures/site/visual/reflow-content-lost-ok.html) (a working menu button; the search field moves into the menu)
- Correct pattern: [`fixtures/site/visual/reflow-menu-replay-ok.html`](../../../fixtures/site/visual/reflow-menu-replay-ok.html) (the header's quick links move into the menu; the engine asks, and the runner settles the question when the menu shows them)
