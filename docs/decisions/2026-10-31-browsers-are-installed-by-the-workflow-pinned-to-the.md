## 2026-10-31: Browsers are installed by the workflow, pinned to the bundled Playwright

- **Decision:** The action does not download browsers. Users add `npx --yes playwright@1.61.1 install --with-deps chromium` before it. When Chromium can't be launched, the action fails with that exact command, with the version read from the bundled playwright-core.
- **Why:** Browser downloads are large and cacheable in the workflow; `--with-deps` needs `sudo`, which belongs in the workflow, not inside an action. The browser build must match the bundled Playwright, hence the pinned version. Runs that only lint source files need no browser.
- **Alternatives:** Installing browsers inside the action via the bundled Playwright CLI (≈150 MB per run unless the user configures caching, and OS packages still need a separate step).
