---
id: states/redundant-entry
title: A step asks again for information an earlier step collected
engine: runner
wcag: [3.3.7]
tier: needs-review
---

# A step asks again for information an earlier step collected

**Rule:** `states/redundant-entry` · **WCAG:** 3.3.7 · **Tier:** `needs-review` · **Engine:** `runner` (the site pass and the flow pass, which see several pages; they run when engine-states runs)

## What it catches

A form on a later step of a journey asks, with empty fields, for information a form on an earlier step already asked for, and gives no way to reuse it. For example, a checkout that asks for the delivery address and then asks for the billing address from scratch:

```html
<!-- shipping.html: step 1 submits to billing.html -->
<form action="billing.html">
  <label for="ship-line1">Address line 1</label>
  <input id="ship-line1" autocomplete="shipping address-line1" />
  <label for="ship-postcode">Postcode</label>
  <input id="ship-postcode" autocomplete="shipping postal-code" />
  <button type="submit">Continue to payment</button>
</form>

<!-- billing.html: the same address again, empty, with no "same as" option -->
<form>
  <label for="bill-line1">Address line 1</label>
  <input id="bill-line1" autocomplete="billing address-line1" />
  <label for="bill-postcode">Postcode</label>
  <input id="bill-postcode" autocomplete="billing postal-code" />
  <button type="submit">Pay now</button>
</form>
```

The runner reads every page's forms once (default state, first viewport), and each `scan` step of a recorded flow on the live page. It reads only whether a field holds a value, never the value. Then it joins the steps of a journey:

1. **Which steps make a journey.** In a scan of pages, a page follows another when a form on the earlier page submits to it (its `action`) or has a link to it inside the form. Pages no form leads to are never joined. In a [recorded flow](../../flows.md#checks-across-the-steps-of-a-flow), every `scan` step follows the steps before it, in the flow's order.
2. **Same information.** A field on the later step asks for the same thing as a field on the earlier step when both have the same `autocomplete` field, ignoring `shipping`, `billing`, `home`, `work` and `section-*` (`shipping postal-code` and `billing postal-code` are both `postal-code`), or, when either has none, the same label words ("Address line 1"; "Address line 2" is a different field).
3. **Asked again.** The later field is shown, editable and empty, and has no suggestion list (`list` pointing at a `<datalist>`).
4. **Nothing to reuse.** The later page has no checkbox, radio button, select or button named like "Same as the delivery address", "Use a saved address", "Use my details" or "Copy from delivery", and no select option like that.

Fields that are never compared: passwords, `one-time-code` and card fields (`cc-*`, "Card number", "Security code"), which 3.3.7 lets a site ask again for security; hidden, checkbox, radio, file and button inputs; search fields and search forms; and a form repeated on both pages with the same `action` and field names (a newsletter form in every footer).

The question goes on the later page, on its first field that is asked again, with every repeated field listed.

## Who it affects

People with memory or cognitive disabilities have to recall what they entered a step ago, and people who type slowly, with a switch or by voice have to enter it again. Each extra field is another chance of a mistake that stops them finishing.

## Tier

`needs-review`. [Understanding 3.3.7 Redundant Entry](https://www.w3.org/WAI/WCAG22/Understanding/redundant-entry.html) allows asking again when re-entering is essential (a memory game), when it is needed for security (a password), or when the earlier answer is no longer valid, and none of those can be told from the page. Two fields with the same label can also ask about different people (your email, then a gift recipient's). The question is: "The form at /shipping.html asked for "Address line 1", "Town or city" and "Postcode", and this step asks for them again, empty, with no "same as" choice and no earlier answer to pick. Asking again is allowed when it is essential, needed for security, or the earlier answer is no longer valid. Does this step make people type again information they already gave, with no way to reuse it?" Answer no when the earlier answer is shown on the page to copy, when the fields ask about someone or something else, or when one of the exceptions applies.

## Evidence

`evidence.data` holds the `earlierPage` (and, in a flow, the `earlierState`), the `earlierForm` and `laterForm` selectors, the repeated `fields` (label, `autocomplete` field, and the earlier and later selectors; at most 50), and what the check `lookedFor` on the later page.

## How to fix

Fill the fields in from the earlier step, or offer the earlier answer to pick. A "same as" checkbox, checked by default, is the usual pattern:

```html
<form>
  <label>
    <input type="checkbox" id="same-address" checked />
    Billing address is the same as the delivery address (12 Mill Lane, Ghent, 9000)
  </label>
  <fieldset id="billing-fields" hidden>
    <legend>Billing address</legend>
    <!-- the address fields, shown only when the box is unchecked -->
  </fieldset>
  <button type="submit">Pay now</button>
</form>
```

A list of saved addresses, or the fields filled in from the earlier step, work too. Browser autofill alone doesn't count: the site has to offer the earlier answer.

## Examples

- Barrier (a two-page set; the question is on the billing page): [`fixtures/site/wcag/3-3-7-redundant-entry/shipping.html`](../../../fixtures/site/wcag/3-3-7-redundant-entry/shipping.html) and [`billing.html`](../../../fixtures/site/wcag/3-3-7-redundant-entry/billing.html)
- Correct pattern: [`fixtures/site/wcag/3-3-7-redundant-entry-ok/billing.html`](../../../fixtures/site/wcag/3-3-7-redundant-entry-ok/billing.html), a "same as the delivery address" checkbox with the billing fields hidden
