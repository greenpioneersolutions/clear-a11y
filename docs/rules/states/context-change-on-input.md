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

Changing the value of a form control, without pressing any submit button, changes the context. This covers native controls (including multi-select lists and date and time fields) and custom ones built with ARIA roles (a select-only or editable combobox, a single- or multi-select listbox, a switch, an ARIA checkbox or radio button, a slider):

- the form is submitted;
- another page loads (also a reload, or a new URL through the history API);
- a new window opens;
- a modal dialog opens;
- focus jumps to another element (for example "auto-tab" when a short field is full);
- most of the page is replaced (`needs-review`: it can be a legitimate filter).

The classic example is a "jump menu": a country or language list that loads a page as soon as an option is chosen. Custom selects do the same thing when choosing an option in their popup, or moving through a listbox with the arrow keys, loads a page. App frameworks make it easy to write: a React `onChange` or Vue `@change` handler that calls the router's `navigate()` or `push()`, submits the form, or sets `location.search`. Other common cases are a date field that loads that day's results as soon as the date changes, a multi-select filter that submits on every choice, and a one-time code split into boxes that move focus to the next box and submit the form after the last digit.

Opening a combobox's list, showing suggestions while someone types, or a tab panel that follows the arrow keys are changes of content, not of context, and are not reported. The [Understanding document](https://www.w3.org/WAI/WCAG22/Understanding/on-input.html) lists what counts as a change of context: a new window, moved focus, a page load, or content that changes so much it changes the meaning of the page.

## Who it affects

Keyboard users change a `<select>` or a listbox with the arrow keys, and every arrow press is a change, so they are sent to the first option they pass. Screen reader users and people with cognitive disabilities often change a value just to explore the options and don't expect to be taken somewhere else. Moved focus makes people lose their place.

## How it's measured

The state explorer collects visible, enabled form controls in DOM order: single and multiple selects, checkboxes and switches, one unchecked radio button per group, text-like inputs and text areas, date and time fields (`date`, `month`, `week`, `time`, `datetime-local`), range inputs, and custom controls by ARIA role (`combobox`, single- and multi-select `listbox`, `checkbox`, `switch`, `radio`, `slider`; `aria-disabled` and `aria-readonly` ones are skipped). When the page also has form controls inside hidden content (a closed dialog, a collapsed panel, another tab), it opens the states that show them, the way the state explorer does: first the controls whose `aria-controls`, `popovertarget` or `<details>` holds a hidden control, then other toggles, summaries, tabs and buttons (a button that opens a dialog by script names nothing), at most six. The controls each state shows are changed in that state, which is re-opened on a fresh page before each one, and the finding names the state (for example `dialog:open#store-dialog`).

For each control, on a freshly loaded page (in its state, when it has one), it:

1. focuses the control and changes it the way its [ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/patterns/) pattern expects:
   - a select: presses Down Arrow once while the list is closed, when the option it lands on doesn't look destructive. That is what keyboard users press first, and in Chrome and Firefox on Windows and Linux it already changes the value. When that one press changes the context, it is the finding (`keys: ["ArrowDown"]`, `arrowDown: true`). Otherwise (nothing happened, or the browser opened the list instead, as Safari and Chrome on macOS do), it chooses another option;
   - a multi-select list (`<select multiple>`): chooses one more option, keeping the options already chosen (`multiple: true` in the evidence);
   - a checkbox, switch or radio button (native or ARIA): clicks it;
   - a text field or text area: types a value (a field with a short `maxlength` is filled to its maximum, because auto-submit and auto-tab usually trigger there), then leaves it so `change` fires;
   - a date or time field: changes it with the keyboard, the way keyboard users do. The browser draws the field as parts (month, day and year, for example), and Up Arrow steps the part that has focus. A field with a value gets one Up Arrow. An empty field gets a value only once every part has one, so each part gets Up Arrow (its first value, or this year) and Right Arrow moves to the next part; this works whatever order the locale puts the parts in. Then it leaves the field, as for a text field. The evidence holds the keys and the value they left (`value`);
   - a slider or range input: presses Right Arrow once (Left Arrow at the maximum);
   - a single-select listbox: presses Down Arrow once (Up Arrow from the last option), or clicks the next option when nothing in the listbox takes focus;
   - a multi-select listbox (`aria-multiselectable="true"`): presses the same arrow key, which moves without selecting in the APG pattern, then Space to toggle the option it lands on (or clicks the option when nothing takes focus);
   - a combobox whose popup is a listbox: presses Down Arrow twice (open the list, move to the next option), then Enter when an option is active, unless the arrow keys alone already changed the context (then that is the finding). An editable combobox that shows no option is typed into like a text field. A combobox whose popup is a dialog, grid, tree or menu (a date picker, for example) is not opened; when it is a text field, it is typed into like one;
2. records submit events and `form.submit()` calls, main-frame navigations, `window.open()` calls and popups, modal dialogs that appeared, where focus went, and how much of the page stopped being visible.

**Focus first, then the change.** Between focusing the control and changing it, the probe waits a moment and checks what focusing alone did. A change of context on focus is [SC 3.2.1 On Focus](https://www.w3.org/WAI/WCAG22/Understanding/on-focus.html), which engine-keyboard reports during its Tab walk ([`keyboard/context-change-on-focus`](../keyboard/context-change-on-focus.md) and [`keyboard/focus-removed`](../keyboard/focus-removed.md)), so this rule doesn't report it again as 3.2.2:

- A control that loses focus as soon as it gets it is skipped: its focus handler moves focus to another element (for example a size list that hands focus straight on to the quantity field), takes focus away (`blur()`, failure [F55](https://www.w3.org/WAI/WCAG22/Techniques/failures/F55)), or loads the page. The keys a user would press then go somewhere else, the control's value never really changes, and whatever happens next can't be blamed on input. Focus that moves into the control's own popup, a child of the control, or another radio button of its group doesn't count as lost.
- A submit, page load, window or modal that focusing started, while focus stays in the control, is cleared before the change: only what happens after the value changes is recorded.
- A custom control that doesn't take focus at all (changed with a click) is probed as before.
- **A focus handler on a timer.** The first look comes 50 ms after focus, so a handler that moves focus later (`setTimeout(() => next.focus(), 150)`) can still seem to be the change's doing. So whenever a change seems to move focus, the probe runs a focus-only pass before it reports anything: it reloads the page (and re-opens the control's state), focuses the control, changes nothing, and checks where focus is every 50 ms, stopping at the first move or after 500 ms. When focusing alone moves focus to the same element, the jump belongs to the focus handler (SC 3.2.1) and no 3.2.2 finding is reported. When focusing alone keeps focus, or sends it somewhere else, the finding stays. The pass runs only for moved focus, at most once per control, and costs one page load plus up to half a second. A handler slower than 500 ms is not told apart and is still reported here.

**Budget.** The page as loaded and the states opened for it share one time budget (`states.inputBudgetMs`, 20 seconds by default, per page and viewport) and one cap on the number of controls changed (`states.maxInputs`, 25 by default; `0` turns the check off). Controls left over when either runs out are logged, and the page view is reported as not checked for this rule (`time-budget` or `cap` in `incompletePages`), so a later run that reaches them doesn't make earlier findings look fixed.

It never presses a submit button. The [route guard](../../../packages/engines/states/README.md#safety-model) stays installed: non-GET requests are aborted and navigations to another document are answered locally with `204 No Content`, so nothing reaches the server and the browser stays on the page. `window.open()` is answered with `null`, so no window opens. Controls and options whose name looks destructive (`delete`, `pay`, `sign out`, ...) are skipped, including the option a combobox or listbox would land on.

**Tier.** The change itself is observed, but SC 3.2.2 allows it when users were advised before using the control, and the engine can't be sure it saw every warning. So findings are `likely`, and `needs-review` (with a yes/no question that quotes the text) when text people meet before the control may announce the behaviour, such as "results update automatically", "opens in a new window" or "the page reloads when you choose". Advance notice ([G13](https://www.w3.org/WAI/WCAG22/Techniques/general/G13)) is text in the control's label, `aria-describedby` or `aria-details` text, title, fieldset legend or group label, wherever it sits, or text that comes before the control in reading order in its form or container (and the paragraph just before a form). Visually hidden text and icon names (an image's `alt`, an ARIA image's label, such as "opens in a new window") count, because screen readers read them; text hidden from everyone doesn't. Text that warns but comes only after the control is not advance notice: people reading or tabbing in order meet it once the change has happened, so the finding stays `likely` and says so. The evidence holds the warning sentence found (`warningText`, or `none found`) and where it was (`warningSource`), any warning after the control (`warningAfter`), and a screenshot crop of the control with its label and the text around it, as it was before the change.

**What counts as a warning.** One warning word is not a warning: "Exchange rates update automatically every hour" uses one about something else. The text is read one sentence at a time, and a sentence counts only when:

- it names a change of context ("reloads", "loads", "submits", "opens a new window", "takes you to", "moves focus") or says the control acts right away ("automatically", "immediately", "as soon as", "on change");
- and, for text that only sits before the control, it also names someone changing a control ("when you choose", "the store you pick", "choosing a country", "ticking"). Text tied to the control (its label, with the names of icons inside it, its `aria-describedby` or `aria-details` text, title, legend or group label) is about the control already, so it doesn't need those words, unless its timing is on a clock ("every hour", "daily"), which is not about input;
- and it doesn't say the change does not happen ("doesn't reload the page", "nothing happens until you press Go").

Text before the control counts only when it is near it: sentences that end within the last 300 characters before the control. A warning further up a long form is usually about another control. The engine still can't be sure what a sentence means: a match only lowers the finding to `needs-review`, it never hides it, and words it doesn't know keep the finding `likely`. Most of the page being replaced is always `needs-review`. A page load or form submission right after Enter accepted a suggestion in an editable combobox is `needs-review` too: Enter in a text field is also how people submit, so a site search that opens the chosen result may be what they expect. Focus that moves, or the page view that changes, after Enter on a suggestion is not reported when the combobox itself closed with it, as in a search or command palette that opens the chosen result in the page: Enter opened something, like following a link, and no setting stayed in a control that is gone (Understanding 3.2.2: activating a link is not changing a setting, and a changed setting persists after the user stops interacting with the control). Focus moved by the arrow keys, or after Enter in a combobox that stays on screen, is still reported, and a page load or form submission after it stays `needs-review`. The evidence lists the control kind (`aria: true` for ARIA controls), the option chosen and the keys pressed.

Changes made only to the URL fragment (`#section`) and content that changes in place (a filtered list, a revealed hint) are not reported. A hint that appears below a field when it gets focus, even a moment later, is a change of content, not of context: focus stays in the field.

**Repo scans: the handler's line.** When a repo scan boots the app or scans its Storybook, and the repo rule [`repo/context-change/on-input`](../repo/context-change.md) found the change handler of the same control in source, this finding's `source` is the line of the code that changes the context (for example the `router.push()` call in the function `onChange` names), not just the control's. The repo question is folded into this finding (`evidence.data.alsoReportedBy`, `evidence.data.handler`), and the tier stays this rule's. See [Repo scanning](../../repo-scanning.md#changes-of-context-the-handler-line).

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

In an app, keep the value in component state when it changes, and navigate or submit when the user presses the button. The same rule holds whichever router you use: navigate on the button, not on change.

```jsx
// React with React Router (Next.js: const router = useRouter(); router.push(...))
// Before: <select value={sort} onChange={(e) => navigate(`?sort=${e.target.value}`)}>
function SortForm() {
  const navigate = useNavigate();
  const [sort, setSort] = useState('popular');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        navigate(`?sort=${sort}`);
      }}
    >
      <label htmlFor="sort">Sort by</label>
      <select id="sort" value={sort} onChange={(e) => setSort(e.target.value)}>
        ...
      </select>
      <button type="submit">Apply</button>
    </form>
  );
}
```

```vue
<!-- Vue with Vue Router. Before: <select v-model="sort" @change="router.push({ query: { sort } })"> -->
<form @submit.prevent="router.push({ query: { sort } })">
  <label for="sort">Sort by</label>
  <select id="sort" v-model="sort">...</select>
  <button type="submit">Apply</button>
</form>
```

```html
<!-- Angular. Before: <select [(ngModel)]="sort" (ngModelChange)="router.navigate([], { queryParams: { sort: $event } })"> -->
<form (ngSubmit)="router.navigate([], { queryParams: { sort } })">
  <label for="sort">Sort by</label>
  <select id="sort" name="sort" [(ngModel)]="sort">
    ...
  </select>
  <button type="submit">Apply</button>
</form>
```

Changing content in place is fine: sorting or filtering a list on the page, or showing a hint, is a change of content, not of context.

For other controls:

- **Date fields.** Keyboard users change a date one part at a time, so every arrow press is a new date. Load results when the user presses a button, not on `change` or `input`.
- **Multi-select lists.** People usually choose several options in a row. Apply the filter with a button once they have chosen.
- **One-time codes.** Use one field with `autocomplete="one-time-code"` and `inputmode="numeric"`, and a Verify button. If the design needs separate boxes, don't move focus or submit by script, or say before the boxes that focus moves on by itself and the code is sent after the last digit.
- **Checkboxes and radio buttons** that open more information: show it in the page, or use a link that says it opens a new window.

## WCAG

[SC 3.2.2 On Input](https://www.w3.org/WAI/WCAG22/Understanding/on-input.html) (A): "Changing the setting of any user interface component does not automatically cause a change of context unless the user has been advised of the behavior before using the component." Related failures: [F36](https://www.w3.org/WAI/WCAG22/Techniques/failures/F36) (submitting a form automatically when the last field gets a value) and [F37](https://www.w3.org/WAI/WCAG22/Techniques/failures/F37) (opening a new window when a radio button, checkbox or select changes). Sufficient techniques include [G80](https://www.w3.org/WAI/WCAG22/Techniques/general/G80) (a submit button starts the change) and [G13](https://www.w3.org/WAI/WCAG22/Techniques/general/G13) (describing what will happen before the change).

## Limitations

- engine-keyboard reads focus one moment after each Tab press, and its settle-window confirmation after the walk looks for page loads, new windows and route changes, not for moved focus. So a focus handler that moves focus on a timer, like the size list on the delayed-focus example page, is not reported yet as [`keyboard/context-change-on-focus`](../keyboard/context-change-on-focus.md). This rule leaves it alone, so the benchmark counts it as a missed 3.2.1 issue until the keyboard engine watches for it.
- The "was there a warning?" word lists are English and read one sentence at a time. A label such as "Automatically renew my plan" still reads as a warning (it is tied to the control and says it acts automatically), and a warning in another language, or in words the lists don't have, keeps the finding `likely`. Telling a real warning from a coincidence in general needs a judge that reads the meaning (#458, planned as an AI judge capped at `likely`).

## Examples

- Barrier: [`fixtures/site/states/context-change-on-input.html`](../../../fixtures/site/states/context-change-on-input.html) (choosing a country loads its page)
- Correct pattern: [`fixtures/site/states/context-change-on-input-ok.html`](../../../fixtures/site/states/context-change-on-input-ok.html) (a Go button; filters change content in place)
- Barrier: [`fixtures/site/states/context-change-on-input-custom.html`](../../../fixtures/site/states/context-change-on-input-custom.html) (custom controls: a select-only combobox and a listbox that load a page, a switch that submits the form, a radio group that loads a page)
- Correct pattern: [`fixtures/site/states/context-change-on-input-custom-ok.html`](../../../fixtures/site/states/context-change-on-input-custom-ok.html) (custom combobox, editable combobox, listbox, switch, radio group, sliders and a text area that change content in place)
- Correct pattern: [`fixtures/site/states/context-change-on-input-search-ok.html`](../../../fixtures/site/states/context-change-on-input-search-ok.html) (a topic search, like a command palette: Enter on a suggestion closes the search and opens the topic, moving focus to its heading)
- Barrier: [`fixtures/site/states/context-change-on-input-dialog.html`](../../../fixtures/site/states/context-change-on-input-dialog.html) (a store list inside a dialog that loads a page on Down Arrow, and a checkbox inside a collapsed panel that submits the form)
- Correct pattern: [`fixtures/site/states/context-change-on-input-dialog-ok.html`](../../../fixtures/site/states/context-change-on-input-dialog-ok.html) (the dialog's store list waits for "Use this store"; the panel's checkbox shows a note in place)
- Barrier: [`fixtures/site/states/context-change-on-input-warned-after.html`](../../../fixtures/site/states/context-change-on-input-warned-after.html) (a sort list that reloads the page, warned about only in text after the list)
- Barrier: [`fixtures/site/states/context-change-on-input-coincidental.html`](../../../fixtures/site/states/context-change-on-input-coincidental.html) (a currency list that reloads the page after a note that rates "update automatically every hour", and a gift wrap box that submits the form after a note saying the page doesn't reload: both stay `likely`)
- Correct pattern: [`fixtures/site/states/context-change-on-input-coincidental-ok.html`](../../../fixtures/site/states/context-change-on-input-coincidental-ok.html) (the same notes, with Apply and Save buttons)
- Barrier: [`fixtures/site/states/context-change-on-input-warned-before.html`](../../../fixtures/site/states/context-change-on-input-warned-before.html) (a country list right after "Choosing a country reloads the page.", and a checkbox whose label icon is named "opens in a new window": both `needs-review`)
- Barrier: [`fixtures/site/states/context-change-on-input-frameworks.html`](../../../fixtures/site/states/context-change-on-input-frameworks.html) (controls wired the way app frameworks wire them: a sort list whose `onChange` calls the router, a checkbox whose `@change` submits the form, and a list that reloads the page with a new query string)
- Correct pattern: [`fixtures/site/states/context-change-on-input-frameworks-ok.html`](../../../fixtures/site/states/context-change-on-input-frameworks-ok.html) (sorting and filtering change the list in place; an Apply button sends the rest)
- Barrier: [`fixtures/site/states/context-change-on-input-otp.html`](../../../fixtures/site/states/context-change-on-input-otp.html) (a one-time code in four boxes that move focus on by themselves and submit after the last digit, F36)
- Correct pattern: [`fixtures/site/states/context-change-on-input-otp-ok.html`](../../../fixtures/site/states/context-change-on-input-otp-ok.html) (one code field and a Verify button)
- Barrier: [`fixtures/site/states/context-change-on-input-date.html`](../../../fixtures/site/states/context-change-on-input-date.html) (a date field that loads that day's bookings on one Up Arrow, and an empty date field that submits its form once it is complete)
- Correct pattern: [`fixtures/site/states/context-change-on-input-date-ok.html`](../../../fixtures/site/states/context-change-on-input-date-ok.html) (the same date fields with Show and Book buttons)
- Barrier: [`fixtures/site/states/context-change-on-input-multiselect.html`](../../../fixtures/site/states/context-change-on-input-multiselect.html) (a `<select multiple>` that submits its form and a multi-select ARIA listbox that loads a page on every choice)
- Correct pattern: [`fixtures/site/states/context-change-on-input-multiselect-ok.html`](../../../fixtures/site/states/context-change-on-input-multiselect-ok.html) (the same lists with an Apply button)
- Barrier: [`fixtures/site/states/context-change-on-input-windows.html`](../../../fixtures/site/states/context-change-on-input-windows.html) (a checkbox and radio buttons that open a new window, F37; and a store list that reloads the page, with a hint before it that says so, reported as `needs-review`)
- Correct pattern: [`fixtures/site/states/context-change-on-input-windows-ok.html`](../../../fixtures/site/states/context-change-on-input-windows-ok.html) (the checkbox and radio buttons show content in place; a button changes the store)
- Barrier: [`fixtures/site/states/context-change-on-input-focus-jump.html`](../../../fixtures/site/states/context-change-on-input-focus-jump.html) (a sort list that reloads the page, reported here; and a size list whose focus handler moves focus on to the quantity field, which is 3.2.1 and reported by engine-keyboard, not by this rule)
- Correct pattern: [`fixtures/site/states/context-change-on-input-focus-jump-ok.html`](../../../fixtures/site/states/context-change-on-input-focus-jump-ok.html) (the only size is plain text, the quantity field selects its text on focus but keeps focus, and a Sort button applies the order)
- Barrier: [`fixtures/site/states/context-change-on-input-delayed-focus.html`](../../../fixtures/site/states/context-change-on-input-delayed-focus.html) (a country list that moves focus to the postcode field when it changes, reported here; and a size list whose focus handler moves focus on to the quantity field 150 ms later, which the focus-only pass leaves to SC 3.2.1)
- Correct pattern: [`fixtures/site/states/context-change-on-input-delayed-focus-ok.html`](../../../fixtures/site/states/context-change-on-input-delayed-focus-ok.html) (hints that show below a field when it gets focus, one of them a moment later, while focus stays in the field)
