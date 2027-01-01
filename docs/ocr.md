# OCR checks

Banners, buttons and notices are often pictures of words. When the picture's alt text says "Sale banner" instead of the offer it shows, screen reader users and everyone whose browser can't load the image miss the offer. Clear A11Y can read the words in images with OCR (optical character recognition) and compare them with the alt text, offline, on your machine.

OCR checks are **off by default**: they need the optional `@clear-a11y/engine-ocr` package, which brings about 60 MB of OCR engine and English model. Install it next to Clear A11Y, then turn it on with `"engines": { "ocr": true }` in the config file, or run only it with `--engines ocr`.

```sh
npm install --save-dev @clear-a11y/engine-ocr
clear-a11y scan https://example.org --config clear-a11y.json   # with "engines": { "ocr": true }
clear-a11y scan https://example.org --engines ocr              # OCR checks only
```

```json
{ "engines": { "ocr": true } }
```

If OCR is on but the package isn't installed, the scan prints one line and carries on without it:

```text
OCR is on (engines.ocr) but @clear-a11y/engine-ocr is not installed; OCR checks are skipped. Install it next to Clear A11Y (npm install --save-dev @clear-a11y/engine-ocr) to run them.
```

Those page views are then marked as not fully checked, so OCR findings from an earlier run are never counted as fixed by a run that couldn't look for them.

## Offline, always

The OCR engine is [tesseract.js](https://github.com/naptha/tesseract.js) 7 (WebAssembly, the same on macOS, Linux and Windows) with Tesseract's English `4.0.0_best_int` model from `@tesseract.js-data/eng`. Both are pinned versions, installed once by npm with its integrity checks.

- The model is read from the package folder in `node_modules`. Clear A11Y refuses any other source, and the OCR worker thread has no network access at all, so nothing is ever downloaded at scan time.
- Nothing is written to your working folder (tesseract.js would otherwise cache the model there).
- The image pixels never leave the machine. They go to the OCR engine and nowhere else; screenshots are saved as evidence only when `output.screenshots` is on, as for every other check.

## What gets checked

On every page, state and viewport, engine-ocr reads the visible `<img>` and `<input type="image">` elements, inline SVG pictures, `<canvas>` elements and elements shown only as a CSS background image, in page order, at most 16 per page view within a time budget. It captures each one at two or three times its size and reads it with OCR.

It leaves out the same images the [images of text check](rules/at/image-of-text.md) does, because their look is the point or their text belongs to a larger picture:

- logos and brand marks (by alt text, title, file name, id or class, a link to the home page, the first image in the header, or an alt text that is the site's name);
- charts, graphs, diagrams, maps, photos and screenshots (by the same words);
- images under 32 × 12 CSS pixels;
- images in a `<figure>` whose caption already says the words OCR read.

A word counts only when it has at least three letters and OCR is at least 80% confident of it.

| Rule                                                              | WCAG  | Tier                                                                  |
| ----------------------------------------------------------------- | ----- | --------------------------------------------------------------------- |
| [`ocr/image-text-not-in-alt`](rules/ocr/image-text-not-in-alt.md) | 1.1.1 | `likely` (`needs-review` for an image marked as decoration, `alt=""`) |

The words OCR read also go with other findings about the same image: an [`at/image-of-text`](rules/at/image-of-text.md) question (1.4.5) carries them in `evidence.data.ocr`, so the reviewer sees what the image says without opening it. OCR text is page content: reports mark it as untrusted, and it is never followed as an instruction.

## Limits

OCR finds words it is confident of; it never proves an image has no text, and no OCR finding is ever a `violation`.

- Small, stylised, curved or low-contrast lettering often reads badly or not at all, so those images get no finding.
- Photos and charts read as low-confidence noise, which is dropped.
- Only English is read. Words in other languages may be misread or dropped.
- A page view with more than 16 candidate images, or whose OCR runs out of time, is marked as not fully checked.
- On a recorded flow's step where screenshots are masked ([flows](flows.md)), OCR doesn't run: its pixels couldn't be masked first.

## In CI, the GitHub Action and Playwright tests

- CLI and CI: install `@clear-a11y/engine-ocr` in the same project as `clear-a11y` and turn `engines.ocr` on.
- The [GitHub Action](github-action.md) is a single bundled file and doesn't include the OCR engine; with `engines.ocr` on it prints the line above and skips OCR.
- The [Playwright fixture](playwright.md) runs OCR in place, on the test's page, when `config: { engines: { ocr: true } }` is set and the package is installed, because OCR only reads the page.

## How it is measured

The seeded benchmark scores OCR in its own section (`OCR layer` in `bench-results/latest.md`): the pages listed in `fixtures/expected-ocr/`, scanned with `engines.ocr` on and only the OCR engine running. The site numbers leave the OCR barrier pages out, since a default scan can't find them. The external benchmark runs with the default config, so OCR doesn't change it.

How this was decided, and the alternatives: [ADR 0037](adr/0037-offline-ocr-engine.md).
