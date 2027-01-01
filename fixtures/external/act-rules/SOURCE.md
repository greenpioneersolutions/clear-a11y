# W3C ACT Rules test cases

- **Source:** <https://github.com/w3c/wcag-act-rules> commit `1255390731136befaf5935642af5e53d778739df`, published at <https://www.w3.org/WAI/standards-guidelines/act/rules/>
- **Published issue list:** [`testcases.json`](testcases.json), the same file as <https://www.w3.org/WAI/content-assets/wcag-act-rules/testcases.json>: 1,211 examples, each with its rule, its expected outcome (passed, failed, inapplicable) and the rule's accessibility requirements.
- **License:** W3C Software and Document License, as `testcases.json` declares. See [LICENSE.md](LICENSE.md).
- **Retrieved:** 2026-12-05

## What is here

`site/WAI/content-assets/wcag-act-rules/` mirrors the w3.org paths, so the absolute links inside the examples (`/WAI/content-assets/wcag-act-rules/test-assets/...`) work offline:

- `testcases/<rule>/<id>.html`: the 608 passed and failed examples of the 58 rules that map to WCAG 2.2 A/AA criteria;
- `testcases/{3e12e1,ye5d6e,047fe0,b40fd1}/<id>.html`: the 38 passed and failed examples of the four atomic rules behind the 2.4.1 composite rule `cf77f2` (a collapsible block, an instrument to move focus, a heading, a landmark). They map to no WCAG criterion on their own, so they are not scored; the benchmark runs them as an unscored diagnostic, one row per bypass mechanism (`bench-results/external/bypass-diagnostic.md`, #206);
- `test-assets/`: the images, media, frames and scripts those examples load.

## Changes

- **Subset.** Only the examples that are scored (passed and failed examples of rules with an A/AA conformance requirement) are included, plus the 2.4.1 diagnostic examples above and the three files they load from `test-assets/bypass-blocks-cf77f2/` (`click-on-enter.js`, `styles.css` and `peach-garden-oath.jpg`). Rules that map to no WCAG criterion, or only to AAA, and inapplicable examples are listed as excluded in `fixtures/expected/external/act-rules.json`. Eight links inside the examples point at files that do not exist upstream either; they stay dangling.
- **Re-encoded media (2026-12-05).** The source's media totals about 92 MB. These 12 files were re-encoded with ffmpeg to 320 px wide video and low-bitrate mono audio (the image was resized to 900 px). Duration, sound or silence and burned-in captions are kept; only resolution and bitrate change. Clear A11Y does not analyze video frames or audio, so this cannot help it find anything.

| File | Original | Vendored |
|---|---|---|
| `test-assets/0va7u6/ivanhoe.png` | 0.9 MB | 373 KB |
| `test-assets/bypass-blocks-cf77f2/peach-garden-oath.jpg` (2026-12-20, resized to 600 px) | 1.4 MB | 120 KB |
| `test-assets/moon-audio/moon-speech.mp3` | 0.7 MB | 109 KB |
| `test-assets/perspective-video/perspective-video-with-captions-silent.mp4` | 34.6 MB | 92 KB |
| `test-assets/perspective-video/perspective-video.mp4` | 2.0 MB | 134 KB |
| `test-assets/rabbit-video/silent.mp4` | 1.6 MB | 70 KB |
| `test-assets/rabbit-video/silent.webm` | 1.5 MB | 93 KB |
| `test-assets/rabbit-video/video-with-incorrect-voiceover.mp4` | 1.1 MB | 95 KB |
| `test-assets/rabbit-video/video-with-incorrect-voiceover.webm` | 3.0 MB | 85 KB |
| `test-assets/rabbit-video/video-with-voiceover.mp4` | 1.1 MB | 96 KB |
| `test-assets/rabbit-video/video-with-voiceover.webm` | 3.0 MB | 85 KB |
| `test-assets/rabbit-video/video.mp4` | 1.1 MB | 100 KB |
| `test-assets/rabbit-video/video.webm` | 1.1 MB | 93 KB |

## How it becomes expected findings

Each **failed** example is one expected issue with the rule's A/AA conformance criteria (an ACT failed outcome means "not satisfied" for them). Each **passed** example is a passing page: findings on it are noise. An example is a fragment built to test one rule; it often has no `<title>` or landmarks. So each page's `scope` is the rule's criteria, and findings on other criteria are counted as "outside the source's scope", not as false positives or noise. The selector is `*`: the examples are small and the rule names the target.

An example is built to test one rule, and a few passed examples have a second, real barrier on the same criteria. When a person has checked such a finding, it is recorded in [`scoring.json`](scoring.json), keyed by the example's path, in the same shape as the GDS `wcag-map.json`: `unlisted` (criteria, selector and a note saying who checked it and why) or `outOfScope` (a reason). An unlisted barrier takes its criteria out of the example's scope. When that leaves no criterion, as it does for the three examples recorded so far (all 4.1.2), the example is listed under "excluded" with the note instead of being scored. The generator fails if an entry names the wrong rule or example, or matches no scored example.

A failed example can also carry a `layer` with a `layerReason`, when its failure shows only in what the media says or shows, so no deterministic check can tell it from its passed twin. Its expected issue then gets that layer instead of the one the criterion table gives. Only `ai` is allowed, and only on failed examples. e7aa44 Failed Example 1 and c5a4ea Failed Example 3 are labelled this way (#400).

Every page also gets a `group`, `objective` or `subjective`, from [`rule-groups.json`](rule-groups.json), so the report can give recall and precision for rules a tool can decide and for rules whose outcome needs human judgment (#187). A rule is subjective when its input aspects (for a composite rule, those of its input rules) include Language, Audio output or Visual output; an `override` gives the reason for each exception. The input aspects were read from the rule files of [act-rules/act-rules.github.io](https://github.com/act-rules/act-rules.github.io/tree/main/_rules) at the commit in the file's `version`. The generator fails when a scored rule has no entry, an entry names no scored rule, or a group doesn't follow from its input aspects without an override. See "Objective and subjective ACT rules" in `docs/benchmark-external.md`.

Regenerate with `node fixtures/scripts/external-expected.mjs`.
