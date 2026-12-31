---
id: states/error-prevention-missing
title: A payment, legal commitment or data deletion has no review, confirmation or undo
engine: runner
wcag: [3.3.4]
tier: needs-review
---

# A payment, legal commitment or data deletion has no review, confirmation or undo

**Rule:** `states/error-prevention-missing` · **WCAG:** 3.3.4 · **Tier:** `needs-review` · **Engine:** `runner` (the site pass and the flow pass, which see several pages; they run when engine-states runs)

## What it catches

A form that pays, buys or signs an agreement in one press, or deletes data people stored, where neither its page nor the page after it lets people review and correct the details, confirm them, or cancel, undo or restore afterwards. 3.3.4 covers three cases: legal commitments, financial transactions, and data (pages "that modify or delete user-controllable data in data storage systems"). This rule checks all three, with one rule id. For example, a checkout whose only button charges the card, followed by a page that says the order can't be changed:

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

### Deleting data

The same rule asks about a form that deletes stored data in one press. For example, an account page whose button deletes the account, followed by a page that says it can't be undone:

```html
<!-- account.html -->
<main>
  <h1>Account settings</h1>
  <form action="deleted.html">
    <p>Deleting your account removes your profile, your messages and your saved addresses.</p>
    <button type="submit" id="delete-now">Delete my account</button>
  </form>
</main>

<!-- deleted.html -->
<main>
  <h1>Your account has been deleted</h1>
  <p>Your profile, messages and saved addresses are gone. This can't be undone.</p>
</main>
```

1. **A deletion.** A submit control whose name, matched as whole words, deletes: "Delete", "Remove", "Erase", "Wipe", "Destroy", "Deactivate", "Close account", "Close my account", "Cancel subscription", "Cancel membership" or "Cancel account". The name must also say what data it deletes (account, profile, messages, conversations, history, saved items, cards, payment methods, addresses, files, photos, documents, contacts, posts, notes, projects, data and the like), or the form's text must, as in "Delete" in a form that says "Deleting your account removes...". Every one of these words is also on the list engine-states never presses on a flow page, so no check ever deletes anything.
2. **The next step.** In a scan of pages, it is the page the form submits to, as for a payment. In a [recorded flow](../../flows.md#checks-across-the-steps-of-a-flow), it is the next `scan` step, but only when the recording pressed that deleting control between the two steps (a `click`, or Enter or Space on its target, matched by the name the flow gives or the live run read, or by its CSS selector). Otherwise the next step isn't the deletion's result: a settings page with a "Delete account" button, followed by a step the flow reached through another link, is never asked about.
3. **No safeguard.** It asks only when none of these is there:
   - this page is a confirmation step: a title or main heading with "Confirm", "Review" or "Are you sure" (G168);
   - the form asks people to confirm: a checkbox such as "I understand this deletes everything" (G155), a field to type a word or a password ("Type DELETE to confirm"), or a confirm prompt written in the markup (`data-confirm`, `data-turbo-confirm`, `hx-confirm`, or `confirm(` in an `onclick` or `onsubmit` attribute);
   - the next page is a confirmation step: a "Confirm" or "Are you sure" heading or title, "Are you sure" in its text, a confirmation checkbox, or a deleting form that asks to confirm (G168);
   - the next page offers the data back: a link or button named "Undo", "Restore", "Recover", "Reactivate", "Cancel" or "Keep my account", or text that gives a grace period, such as "You can restore your account within 30 days", "Changed your mind?" or "moved to the trash" (G99). Text that says the opposite ("You can't restore it", "no way to recover your data") doesn't count.

Where the line is drawn:

- **Basket lines are left out.** Understanding 3.3.4 says the data case is meant "to prevent mass loss of data such as deleting a file or record", not to ask for a confirmation on every change. A "Remove" next to one basket item is low stakes and easily added again, so a deleting name or form that mentions a basket, cart, bag, trolley or quantity is never judged.
- **Search and filter controls are left out.** Search forms never count, and nor do names with "filter", "search", "selection" or "sort" ("Clear all filters").
- **"Clear" needs the data in its own name.** "Clear history" counts; "Clear" and "Clear all" don't, even in a form about saved items, because they so often reset a form or a filter.
- **Only submit controls count.** A `type="button"` control runs a script, which often opens a confirmation dialog first, and doesn't submit the form to a next page.
- **An edit link doesn't settle a deletion.** For a payment, a "Change" or "Edit" link on the page is a review step. For a deletion it isn't: an "Edit profile" link next to "Delete my account" doesn't let people take a deletion back.
- **List rows are left out.** A deleting control repeated in two or more forms of the same page ("Delete message" beside each message, or forms whose addresses differ only by a number, such as `/messages/12/delete`) is never judged in a scan. In a flow it is judged only when the recording pressed one of them.
- **A list page isn't a confirmation step.** A deletion often returns to a list with more delete buttons ("Saved cards"). That page counts only when it asks to confirm.

## Who it affects

People who mistype, misread or press the wrong control, often people with reading, motor or cognitive disabilities, can be charged, bound or lose their data by a mistake they had no chance to catch. A review step, a confirmation step or a way to cancel or restore turns a costly mistake into one they can fix.

## Tier

`needs-review`, never `violation`. [Understanding 3.3.4 Error Prevention (Legal, Financial, Data)](https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data.html) is met when a submission is reversible, checked for input errors with a chance to correct them, or confirmed, and the page alone can't prove any of those absent: an order may be cancellable by phone or from an account page, entered data may be checked on the server, and a confirmation dialog may open only when the button is pressed, which the check never does. The question is: "Pressing "Pay £184.00 now" commits a payment or agreement from this page, and the next page (/placed.html) shows no cancel, undo or change control. Can people review and correct the details before the submission is final, confirm it, or reverse it afterwards?" Answer no when one press commits and nothing lets people catch or undo a mistake.

For a deletion the question is: "Pressing "Delete my account" looks like it deletes stored data from this page, and the next page (/deleted.html) shows no confirmation step, no undo, restore or cancel control and no time to restore it. A confirmation dialog that opens on press counts. Can people confirm the deletion before it happens, or reverse it afterwards?" The most common safeguard for a deletion is a dialog that opens when the button is pressed, and the check never presses: answer yes when one opens and asks people to confirm.

## Evidence

`evidence.data` holds the `kind` (`commitment` or `deletion`), the `form` selector, the `submit` control's name, the `signal` that marks it as a commitment or a deletion, the `nextPage` (and, in a flow, the `nextState`), and the safeguards the check `lookedFor`. The next page's text is read only to look for a grace period; it is never put in the finding.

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

For a deletion, do at least one of these:

- Ask people to confirm on a separate step before deleting anything:

  ```html
  <main>
    <h1>Are you sure you want to delete your account?</h1>
    <p>Your profile, messages and saved addresses will be deleted.</p>
    <form action="deleted.html">
      <label for="confirm-word">Type DELETE to confirm</label>
      <input id="confirm-word" name="confirm-word" type="text" />
      <button type="submit">Yes, delete my account</button>
    </form>
    <p><a href="account.html">No, keep my account</a></p>
  </main>
  ```

- Keep the data for a stated time, and say so on the next page with a control to bring it back: "Changed your mind? You can restore the card within 30 days." and an "Undo" button.

## Examples

- Barrier (a two-page set; the question is on the checkout): [`fixtures/site/wcag/3-3-4-error-prevention/checkout.html`](../../../fixtures/site/wcag/3-3-4-error-prevention/checkout.html) and [`placed.html`](../../../fixtures/site/wcag/3-3-4-error-prevention/placed.html)
- Correct pattern: [`fixtures/site/wcag/3-3-4-error-prevention-ok/`](../../../fixtures/site/wcag/3-3-4-error-prevention-ok/review.html), a review page with a change link, and a cancellation window on the confirmation page
- Barrier, deleting data (the question is on the account page): [`fixtures/site/wcag/3-3-4-data-deletion/account.html`](../../../fixtures/site/wcag/3-3-4-data-deletion/account.html) and [`deleted.html`](../../../fixtures/site/wcag/3-3-4-data-deletion/deleted.html)
- Correct pattern, deleting data: [`fixtures/site/wcag/3-3-4-data-deletion-ok/`](../../../fixtures/site/wcag/3-3-4-data-deletion-ok/confirm.html), a "Delete my account" button that leads to a confirmation step ("Type DELETE to confirm"), and a "Remove saved card" button whose next page has an "Undo" button and a 30-day restore window
