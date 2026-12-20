## Requested core/browser changes

None. (`Route`/`Request` types are derived from `Page` in the engines because `@clear-a11y/browser` re-exports only `Page`, `BrowserContext`, `CDPSession`, `Locator` and `ElementHandle`; re-exporting `Route` and `Request` from browser would be a small nicety, not a need.)
