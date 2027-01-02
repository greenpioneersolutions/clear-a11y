## 2027-01-01: redaction also replaces base64, hex, percent, entity and escape copies of typed values, found by decoding

- **Decision:** #565, first item. The runner wraps the run's redaction set so it also replaces encoded copies of every value resolved from a placeholder (`withEncodedForms` in `packages/runner/src/encoded-redaction.ts`).
  - **Where it applies.** `prepareFlows` returns the wrapped set, so the log, the screenshot masks and the result all use it. `redactScanResult`, `redactFinding` and `redactingLogger` also wrap any set they are given (cached per set), so a caller holding a plain core set gets the same cover.
  - **What it covers.** Every string in the result:
    - findings: selectors, evidence markup, accessibility-tree text, announcements, messages, names, page URLs and `data` values;
    - errors, pages, resolved findings and flow records.

    Finding ids are still computed after redaction, as before.

  - **Values covered:** every value of 4 characters or more, the core minimum.
  - **Base64, by decoding.**
    - The text is read as runs of base64 symbols. A symbol is a character of either alphabet or `=`; `%2B`, `%2F` or `%3D` in either case; or a CSS escape with one backslash or two (`\+`, `\/`, `\=`, or a hex escape such as `\30 `, the leading digit `CSS.escape` escapes).
    - Each stretch between `=` is decoded at its four symbol shifts. The bytes are searched with KMP (linear) for each value's UTF-8 bytes, and its Latin-1 bytes when they differ (what `btoa` encodes).
    - A match replaces the source characters of every symbol holding a bit of the value, plus at most 3 symbols on each side (an escape counts as one symbol). So `https://ex.com/api/v1/users-list/<b64>/profile/edit-page?x=1` keeps its path around the copy instead of collapsing to `https://ex.[redacted]?x=1`, and distinct findings keep distinct ids.
    - This closes the gap the first version had: base64 needles of 8 characters or more missed values of 4 to 6 bytes, or at some alignments 7.
  - **Escapes, by decoding.** These are decoded with literal characters kept:
    - numeric HTML entities `&#N;` and `&#xH;` (also `&amp;#…;`, any case, any leading zeros);
    - `\uXXXX`, `\u{X}` (any leading zeros), `\xXX` and CSS hex escapes (`\48 `), with one backslash or two;
    - `%XX`.

    The decoded text is searched, ignoring case, for the value, and for its UTF-8 bytes as characters (for percent-encoding). A match replaces the source characters it came from. Mixed forms (some characters escaped, some not) are found.

  - **Hex** of the value's bytes, in either case, searched as it is. A hex needle is at least 8 digits: the hex of a 4-character value. It is replaced exactly, with no widening.
  - **Cut snippets.** A text cut at a length cap (ending in an ellipsis) whose end is the start of an encoded value has that end replaced. This needs at least 4 bytes of the value in base64 or escapes, or 8 hex digits.
  - **Speed.** What to search for is built once per run. Each string gets:
    - one pass that reads base64 symbols into typed arrays (no object per symbol);
    - four decoding passes per stretch, with one KMP state per value form;
    - at most one escape-decoding pass, only when the string holds `&`, `\` or `%`;
    - one `indexOf` loop per hex needle.

    No regex is built from a value. On the reviewer's benchmark (2,000 findings of about 4 KB of text each, 5 values), the encoded pass adds about 320 ms to the core set's 160 ms. A 2.7 MB `data:` URL takes about 230 ms.

  - **Not matched (limits, in `docs/flows.md`):**
    - base64 of base64, or any encoding applied twice;
    - base64 of UTF-16 text;
    - base64 with line breaks (MIME);
    - HTML entities without their `;`;
    - hex with separators (`48:75`, `0x48,0x75`);
    - the value reversed, encrypted, compressed or split over attributes;
    - a cut-off copy shorter than the minimum above.

    The value reversed isn't matched because the existing code has no pattern for it, and a page can always choose a transform we don't list.

  - **Low-entropy values.** A value made of one repeated byte can match a run of the same base64 symbol (eight `ÿ` in Latin-1 are `/` repeated), so that run is replaced. That is redaction going too far, not a leak, and only for values nobody should use as a secret.
- **Why:** the security review of #564 showed a hostile page can still return an encoded copy of a typed value after the helpers were locked. A patched `outerHTML` getter or `getAttribute('id')` makes axe-core report `#LEAK-<base64>` as a selector and in evidence markup, and a patched `Object.keys` rewrites `page.evaluate` results. Those paths run in the page's world. Redaction on the way out catches the encodings a page would use. The review of this PR (#586) showed that base64 needles leave short values whole and that whole-run widening swallowed URL paths and selectors. Decoding makes the check a guarantee for every value length, and it finds the exact span to replace.
- **Where:** in the runner, wrapping the core set, not in `createRedactionSet` in `@clear-a11y/core`. The core set matches the forms a page shows a value in without trying; these are forms a hostile page has to choose. Moving them into core later is a small change if the maintainer prefers one set.
- **Alternatives:**
  - **Base64 needles only** (the stable middle of the value's encoding at each alignment, at least 8 characters). This was the first version of this PR. It is fast, but it leaves values of 4 to 6 bytes whole, and it misses a CSS-escaped leading digit and lowercase `%2b`. Replaced by decoding.
  - **Widen a base64 match to its whole run.** Safe, but `/`, `-`, `_` and `%` are base64 characters, so a whole URL path or a kebab-case selector went with it. Replaced by the decoded span plus 3 symbols.
  - **Drop any finding that holds an encoding.** That hides a real barrier on a hostile page. Replacing the text keeps the finding.
