## 2026-10-31: Tier policy for static lint

- **Decision:** Default `likely` (confidence 0.7). `violation` (0.95) only for `alt-text` (literal `<img>`/`<area>`/`<input>`, no spread props, the "must have an alt" message, not the "prefer alt=''" advice), `html-has-lang` (literal `<html>`, no spread), `aria-role` (DOM element, string-literal invalid role) and `aria-props` (DOM element, nonexistent aria-* attribute). `needs-review` (0.5, with a question) for `no-autofocus` and `img-redundant-alt`. Documented with reasons in `docs/repo-scanning.md`.
- **Why:** Lint can't see runtime props, CSS or rendered output; only these cases are unambiguous in source. `iframe-has-title` stays `likely` because jsx-a11y flags an iframe named by `aria-label`.
- **Alternatives:** Mapping every lint error to `violation` (would break the 0.95 violation-precision bar on real repos).
