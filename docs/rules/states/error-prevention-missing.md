---
id: states/error-prevention-missing
title: A payment or legal commitment has no review, confirmation or undo
engine: runner
wcag: [3.3.4]
tier: needs-review
---

# A payment or legal commitment has no review, confirmation or undo

**Rule:** `states/error-prevention-missing` · **WCAG:** 3.3.4 · **Tier:** `needs-review` · **Engine:** `runner` (the site pass and the flow pass, which see several pages; they run when engine-states runs)

## What it catches

A form that pays, buys or signs an agreement in one press, where neither its page nor the page after it lets people review and correct the details, confirm them, or cancel afterwards. For example, a checkout whose only button charges the card, followed by a page that says the order can't be changed:

```html
<!-- checkout.html -->
<main>
  <h1>Checkout</h1>
  <p>Paying with the saved card ending 4242. Delivering to 12 Mill Lane, Ghent.</p>
  <form action="placed.html">
    <button type="submit" id="pay-now">Pay £184.00 now</button>
  </form>
</main>

<!-- placed.html -->
<main>
  <h1>Thank you, your order is placed</h1>
  <p>Orders can't be changed or cancelled once placed.</p>
</main>
```

The runner reads every page's forms once (default state, first viewport), and each `scan` step of a recorded flow on the live page. It never presses, types or submits anything. Then:

1. **A commitment.** A form has a submit control whose name is commit-like, matched as whole words: "Pay", "Buy", "Purchase", "Order", "Submit", "Confirm", "Book", "Transfer", "Donate" and the other words engine-states never presses on a flow page. It also needs a financial or legal signal: an amount in the control's name ("Pay £184.00 now", "Pay 20 EUR"), a payment field (`autocomplete="cc-*"` or `transaction-amount`, or a field named or labelled card, IBAN, sort code, account number, amount or payment), an agreement field ("I agree to the terms and conditions", "contract", "signature"), or a paying name ("Pay now") with an amount in the form's text. Search forms are never judged.
2. **The next step.** In a scan of pages, the page the form submits to (its `action`, or a link inside the form) must be one of the scanned pages. In a [recorded flow](../../flows.md#checks-across-the-steps-of-a-flow), it is the next `scan` step. With no next step in the scan, nothing is judged.
3. **No safeguard.** It asks only when none of these is there:
   - the page is a review step: a title or main heading with "Review", "Confirm", "Summary" or "Check your answers", or a link or button named "Change", "Edit" or "Amend" (Understanding technique G98);
   - a checkbox in the form that confirms the submission, such as "I have checked these details" or "I confirm the details are correct" (G155);
   - the next page is a review step, or shows a link or button named "Cancel", "Undo", "Change", "Edit", "Amend", "Modify", "Revert" or "Withdraw" (G164, G99).

The question goes on the page with the commitment, on its submit control.

## Who it affects

People who mistype, misread or press the wrong control, often people with reading, motor or cognitive disabilities, can be charged or bound by a mistake they had no chance to catch. A review step or a way to cancel turns a costly mistake into one they can fix.

## Tier

`needs-review`, never `violation`. [Understanding 3.3.4 Error Prevention (Legal, Financial, Data)](https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data.html) is met when a submission is reversible, checked for input errors with a chance to correct them, or confirmed, and the page alone can't prove any of those absent: an order may be cancellable by phone or from an account page, entered data may be checked on the server, and a confirmation dialog may open only when the button is pressed, which the check never does. The question is: "Pressing "Pay £184.00 now" commits a payment or agreement from this page, and the next page (/placed.html) shows no cancel, undo or change control. Can people review and correct the details before the submission is final, confirm it, or reverse it afterwards?" Answer no when one press commits and nothing lets people catch or undo a mistake.

## Evidence

`evidence.data` holds the `form` selector, the `submit` control's name, the `signal` that marks it as a commitment, the `nextPage` (and, in a flow, the `nextState`), and the safeguards the check `lookedFor`.

## How to fix

Do at least one of these:

- Add a review step before the commitment: show the details, with links to change them, and a final button.

  ```html
  <main>
    <h1>Review your order</h1>
    <p>Paying with the saved card ending 4242. Delivering to 12 Mill Lane, Ghent.</p>
    <p><a href="checkout.html">Change delivery or payment details</a></p>
    <form action="placed.html">
      <button type="submit">Place order and pay £184.00</button>
    </form>
  </main>
  ```

- Add a checkbox beside the submit button that people tick to confirm the details are right.
- Let people cancel or change the submission for a stated time afterwards, with a control on the confirmation page: "Changed your mind? Cancel this order within 30 minutes."

## Examples

- Barrier (a two-page set; the question is on the checkout): [`fixtures/site/wcag/3-3-4-error-prevention/checkout.html`](../../../fixtures/site/wcag/3-3-4-error-prevention/checkout.html) and [`placed.html`](../../../fixtures/site/wcag/3-3-4-error-prevention/placed.html)
- Correct pattern: [`fixtures/site/wcag/3-3-4-error-prevention-ok/`](../../../fixtures/site/wcag/3-3-4-error-prevention-ok/review.html), a review page with a change link, and a cancellation window on the confirmation page
