## Requested core/browser changes

- **browser:** `gotoAndSettle` (or a new `freshPage`/`reload` helper used by engine probes) should force a real reload when the target URL equals the current URL including its fragment, for example `page.goto('about:blank')` first or `page.reload()` when `page.url() === url`. See "Engine issues found while dogfooding", item 1.
- **browser:** `LaunchOptions.executablePath` (passed to `chromium.launch`), so the desktop app can use a browser the user located without restarting to set `PLAYWRIGHT_BROWSERS_PATH`.
