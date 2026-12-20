---
id: states/context-change-on-input
title: Changing a form control causes a change of context
engine: engine-states
wcag: [3.2.2]
tier: likely
---

# Changing a form control causes a change of context

**Rule:** `states/context-change-on-input` · **WCAG:** 3.2.2 · **Tier:** `likely` / `needs-review` · **Engine:** `engine-states`

## What it catches

Changing the value of a form control, without pressing any submit button, changes the context. This covers native controls and custom ones built with ARIA roles (a select-only or editable combobox, a listbox, a switch, an ARIA checkbox or radio button, a slider):

- the form is submitted;
- another page loads (also a reload, or a new URL through the history API);
- a new window opens;
- a modal dialog opens;
- focus jumps to another element (for example "auto-tab" when a short field is full);
- most of the page is replaced (`needs-review`: it can be a legitimate filter).

The classic example is a "jump menu": a country or language list that loads a page as soon as an option is chosen. Custom selects do the same thing when choosing an option in their popup, or moving through a listbox with the arrow keys, loads a page.

Opening a combobox's list, showing suggestions while someone types, or a tab panel that follows the arrow keys are changes of content, not of context, and are not reported. The [Understanding document](https://www.w3.org/WAI/WCAG22/Understanding/on-input.html) lists what counts as a change of context: a new window, moved focus, a page load, or content that changes so much it changes the meaning of the page.

## Who it affects

Keyboard users change a `<select>` or a listbox with the arrow keys, and every arrow press is a change, so they are sent to the first option they pass. Screen reader users and people with cognitive disabilities often change a value just to explore the options and don't expect to be taken somewhere else. Moved focus makes people lose their place.

## How it's measured

The state explorer collects visible, enabled form controls in DOM order (`states.maxInputs`, 10 by default): single selects, checkboxes and switches, one unchecked radio button per group, text-like inputs and text areas, range inputs, and custom controls by ARIA role (`combobox`, single-select `listbox`, `checkbox`, `switch`, `radio`, `slider`; `aria-disabled` and `aria-readonly` ones are skipped). For each, on a freshly loaded page, it:

1. focuses the control and changes it the way its [ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/patterns/) pattern expects:
   - a select: chooses another option;
   - a checkbox, switch or radio button (native or ARIA): clicks it;
   - a text field or text area: types a value (a field with a short `maxlength` is filled to its maximum, because auto-submit and auto-tab usually trigger there), then leaves it so `change` fires;
   - a slider or range input: presses Right Arrow once (Left Arrow at the maximum);
   - a single-select listbox: presses Down Arrow once (Up Arrow from the last option), or clicks the next option when nothing in the listbox takes focus;
   - a combobox whose popup is a listbox: presses Down Arrow twice (open the list, move to the next option), then Enter when an option is active, unless the arrow keys alone already changed the context (then that is the finding). An editable combobox that shows no option is typed into like a text field. A combobox whose popup is a dialog, grid, tree or menu (a date picker, for example) is not opened; when it is a text field, it is typed into like one;
2. records submit events and `form.submit()` calls, main-frame navigations, `window.open()` calls and popups, modal dialogs that appeared, where focus went, and how much of the page stopped being visible.

It never presses a submit button. The [route guard](../../../packages/engines/states/README.md#safety-model) stays installed: non-GET requests are aborted and navigations to another document are answered locally with `204 No Content`, so nothing reaches the server and the browser stays on the page. `window.open()` is answered with `null`, so no window opens. Controls and options whose name looks destructive (`delete`, `pay`, `sign out`, ...) are skipped, including the option a combobox or listbox would land on.

**Tier.** The change itself is observed, but SC 3.2.2 allows it when users were advised before using the control, and the engine can't be sure it saw every warning. So findings are `likely`, and `needs-review` (with a yes/no question) when text near the control (its label, hint, `aria-describedby` text, fieldset legend, or its form) may announce the behaviour, such as "updates automatically", "opens in a new window" or "the page reloads when you choose". Most of the page being replaced is always `needs-review`. A page load or form submission right after Enter accepted a suggestion in an editable combobox is `needs-review` too: Enter in a text field is also how people submit, so a site search that opens the chosen result may be what they expect. Focus that moves, or the page view that changes, after Enter on a suggestion is not reported when the combobox itself closed with it, as in a search or command palette that opens the chosen result in the page: Enter opened something, like following a link, and no setting stayed in a control that is gone (Understanding 3.2.2: activating a link is not changing a setting, and a changed setting persists after the user stops interacting with the control). Focus moved by the arrow keys, or after Enter in a combobox that stays on screen, is still reported, and a page load or form submission after it stays `needs-review`. The evidence lists the control kind (`aria: true` for ARIA controls), the option chosen and the keys pressed.

Changes made only to the URL fragment (`#section`) and content that changes in place (a filtered list, a revealed hint) are not reported.

## How to fix

Start the change of context with an explicit button, or tell people before the control what will happen.

```html
<!-- Before: choosing an option loads another page -->
<select id="country" onchange="location.href = '?country=' + this.value">
  ...
</select>

<!-- After: nothing happens until the user presses Go -->
<form action="/stores" method="get">
  <label for="country">Country</label>
  <select id="country" name="country">
    ...
  </select>
  <button type="submit">Go</button>
</form>
```

## WCAG

[SC 3.2.2 On Input](https://www.w3.org/WAI/WCAG22/Understanding/on-input.html) (A): "Changing the setting of any user interface component does not automatically cause a change of context unless the user has been advised of the behavior before using the component." Related failures: [F36](https://www.w3.org/WAI/WCAG22/Techniques/failures/F36) (submitting a form automatically when the last field gets a value) and [F37](https://www.w3.org/WAI/WCAG22/Techniques/failures/F37) (opening a new window when a radio button, checkbox or select changes). Sufficient techniques include [G80](https://www.w3.org/WAI/WCAG22/Techniques/general/G80) (a submit button starts the change) and [G13](https://www.w3.org/WAI/WCAG22/Techniques/general/G13) (describing what will happen before the change).

## Examples

- Barrier: [`fixtures/site/states/context-change-on-input.html`](../../../fixtures/site/states/context-change-on-input.html) (choosing a country loads its page)
- Correct pattern: [`fixtures/site/states/context-change-on-input-ok.html`](../../../fixtures/site/states/context-change-on-input-ok.html) (a Go button; filters change content in place)
- Barrier: [`fixtures/site/states/context-change-on-input-custom.html`](../../../fixtures/site/states/context-change-on-input-custom.html) (custom controls: a select-only combobox and a listbox that load a page, a switch that submits the form, a radio group that loads a page)
- Correct pattern: [`fixtures/site/states/context-change-on-input-custom-ok.html`](../../../fixtures/site/states/context-change-on-input-custom-ok.html) (custom combobox, editable combobox, listbox, switch, radio group, sliders and a text area that change content in place)
- Correct pattern: [`fixtures/site/states/context-change-on-input-search-ok.html`](../../../fixtures/site/states/context-change-on-input-search-ok.html) (a topic search, like a command palette: Enter on a suggestion closes the search and opens the topic, moving focus to its heading)
