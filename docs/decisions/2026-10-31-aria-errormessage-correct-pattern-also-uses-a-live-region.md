## 2026-10-31: `aria-errormessage` correct pattern also uses a live region

- **Decision:** `fixtures/site/states/error-not-associated-ok.html` keeps `aria-errormessage` on the email field and makes its message element `aria-live="polite"`.
- **Why:** axe-core (`aria-valid-attr-value`) reports `aria-errormessage` whose target is not announced by another technique; without the live region the correct-pattern page produced two `violation`s once static scanned the form-error states.
- **Alternatives:** Use only `aria-describedby`; rejected so the fixture still exercises the `aria-errormessage` association path.
