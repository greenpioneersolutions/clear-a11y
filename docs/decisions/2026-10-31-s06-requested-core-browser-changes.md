## Requested core/browser changes

- **browser: `bypassCSP: true` in `launchBrowser().newPage()`'s `browser.newContext(...)`.** engine-static injects axe-core with `page.addScriptTag`, which a page's Content-Security-Policy can block; on such sites the static engine would fail with an engine error. Playwright's `bypassCSP` option exists for this. Once applied, the HTML report can move to a nonce-based `script-src`.
