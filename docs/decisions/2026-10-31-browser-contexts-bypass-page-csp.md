## 2026-10-31: Browser contexts bypass page CSP

- **Decision:** `launchBrowser().newPage()` creates contexts with `bypassCSP: true`. Regression fixture `fixtures/site/static/strict-csp.html` (strict meta CSP + missing alt) proves engine-static still runs; the test fails without the flag.
- **Why:** Engines inject axe-core and in-page helpers; sites with a strict Content-Security-Policy would silently block them and hide real barriers. Requested by S06.
- **Alternatives:** Loading axe via `addInitScript` only; still blocked by some CSPs and doesn't cover the helpers.
