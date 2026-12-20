## Requested core/browser changes

- **`@clear-a11y/browser`: optional request filter on sessions.** e.g. `launchBrowser({ requestFilter?: (url: URL) => boolean | Promise<boolean> })` installed with `context.route('**/*', ...)`, plus the runner passing it through from `ScannerOptions`. The server would pass its SSRF check, closing the redirect / DNS-rebinding gap during scans (navigation, redirects and subresources would all be checked against the resolved IP). Not needed for correctness of S12; it hardens the exposed-server case.
- No `packages/core` changes needed.
