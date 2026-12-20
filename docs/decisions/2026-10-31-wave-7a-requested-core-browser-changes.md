## Requested core/browser changes

None outstanding (this wave owned core and browser). Possible follow-ups:

- `PageHelpers.isVisible` (browser) could treat closed `<details>` content and `content-visibility: hidden` subtrees as hidden for every engine, like engine-visual now does.
- S14's fragment-URL reload issue is already handled by `gotoAndSettle` (`isSameDocument`); the SSRF request filter for redirects (S12) is still open.
