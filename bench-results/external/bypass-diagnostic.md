# 2.4.1 Bypass Blocks: per-mechanism diagnostic

_Generated 2026-12-22T06:59:26.285Z. Unscored: these W3C ACT atomic rules map to no WCAG criterion on their own, so they are not part of recall or precision._

Passed examples have a working way past the block: the hope is **verified** (an engine operated it and recorded a pass) or silent, and every **asked** is a question a person answers for nothing. Failed examples have none: the hope is **flagged** or **asked**.

| ACT rule | Mechanism | Passed: verified | Passed: silent | Passed: asked | Passed: flagged | Failed: flagged | Failed: asked | Failed: missed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [3e12e1](https://www.w3.org/WAI/standards-guidelines/act/rules/3e12e1/) | A control that hides the block (collapsible block) | 1/4 | 0 | 3 | 0 | 0/3 | 3 | 0 |
| [ye5d6e](https://www.w3.org/WAI/standards-guidelines/act/rules/ye5d6e/) | An instrument to move focus (skip link) | 6/8 | 1 | 1 | 0 | 1/3 | 1 | 1 |
| [047fe0](https://www.w3.org/WAI/standards-guidelines/act/rules/047fe0/) | A heading at the start of the content | 0/9 | 9 | 0 | 0 | 0/4 | 2 | 2 |
| [b40fd1](https://www.w3.org/WAI/standards-guidelines/act/rules/b40fd1/) | A landmark around the content | 0/4 | 4 | 0 | 0 | 0/3 | 3 | 0 |

## Examples

| ACT rule | Example | Expected | Outcome | 2.4.1 rules | Passes recorded |
| --- | --- | --- | --- | --- | --- |
| 3e12e1 | Passed Example 1 | passed | verified | – | toggle |
| 3e12e1 | Passed Example 2 | passed | asked | `static/bypass` | – |
| 3e12e1 | Passed Example 3 | passed | asked | `static/bypass` | – |
| 3e12e1 | Passed Example 4 | passed | asked | `static/bypass` | – |
| 3e12e1 | Failed Example 1 | failed | asked | `static/bypass` | – |
| 3e12e1 | Failed Example 2 | failed | asked | `static/bypass` | – |
| 3e12e1 | Failed Example 3 | failed | asked | `static/bypass` | – |
| 047fe0 | Passed Example 1 | passed | silent | – | – |
| 047fe0 | Passed Example 2 | passed | silent | – | – |
| 047fe0 | Passed Example 3 | passed | silent | – | – |
| 047fe0 | Passed Example 4 | passed | silent | – | – |
| 047fe0 | Passed Example 5 | passed | silent | – | – |
| 047fe0 | Passed Example 6 | passed | silent | – | – |
| 047fe0 | Passed Example 7 | passed | silent | – | – |
| 047fe0 | Passed Example 8 | passed | silent | – | – |
| 047fe0 | Passed Example 9 | passed | silent | – | – |
| 047fe0 | Failed Example 1 | failed | asked | `static/bypass` | – |
| 047fe0 | Failed Example 2 | failed | silent | – | – |
| 047fe0 | Failed Example 3 | failed | asked | `static/bypass` | – |
| 047fe0 | Failed Example 4 | failed | silent | – | – |
| ye5d6e | Passed Example 1 | passed | silent | – | – |
| ye5d6e | Passed Example 2 | passed | verified | – | skip-link |
| ye5d6e | Passed Example 3 | passed | verified | – | skip-link |
| ye5d6e | Passed Example 4 | passed | verified | – | skip-link |
| ye5d6e | Passed Example 5 | passed | asked | `static/bypass` | – |
| ye5d6e | Passed Example 6 | passed | verified | – | skip-link |
| ye5d6e | Passed Example 7 | passed | verified | – | skip-link |
| ye5d6e | Passed Example 8 | passed | verified | – | skip-link |
| ye5d6e | Failed Example 1 | failed | asked | `static/bypass` | – |
| ye5d6e | Failed Example 2 | failed | flagged | `keyboard/skip-link-broken` | – |
| ye5d6e | Failed Example 3 | failed | silent | – | – |
| b40fd1 | Passed Example 1 | passed | silent | – | – |
| b40fd1 | Passed Example 2 | passed | silent | – | – |
| b40fd1 | Passed Example 3 | passed | silent | – | – |
| b40fd1 | Passed Example 4 | passed | silent | – | – |
| b40fd1 | Failed Example 1 | failed | asked | `static/bypass` | – |
| b40fd1 | Failed Example 2 | failed | asked | `static/bypass` | – |
| b40fd1 | Failed Example 3 | failed | asked | `static/bypass` | – |
