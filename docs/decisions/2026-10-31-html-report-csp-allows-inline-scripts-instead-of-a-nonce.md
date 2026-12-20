## 2026-10-31: HTML report CSP allows inline scripts instead of a nonce

- **Decision:** The report's CSP is `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`.
- **Why:** A nonce-only `script-src` blocks Playwright's `page.addScriptTag`, which engine-static uses to inject axe-core, so Clear A11Y could not scan its own report (and cannot scan any real site with a strict CSP today). Escaping is the primary XSS defense (tested with a hostile-payload corpus); the CSP still blocks every network fetch, so nothing can be loaded or exfiltrated by request.
- **Alternatives:** Nonce-based CSP plus `bypassCSP: true` in the browser context (see requested changes below); once that lands, the report can switch to `script-src 'nonce-...'`.
