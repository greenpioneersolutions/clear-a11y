# ADR 0037: Offline OCR in an opt-in engine

- Status: Accepted (2027-01-01; the maintainer delegated the choice of OCR library and asked for it to be recorded here, open to veto on the pull request)
- Date: 2027-01-01

## Context

Issue #174 proposes reading the text in rendered images with OCR. Bundling an OCR engine is a dependency decision (install size, model files, licences, no network at runtime), so the issue asks for an ADR before any code.

Since the issue was written, a deterministic pixel score brought 1.4.5 Images of Text to 9 of 9 on the external benchmark (#478, #488; `at/image-of-text`). OCR's remaining value is narrower:

- **1.1.1:** an image whose readable text is missing from its alt text. GDS logs `sale.jpg` this way, and we miss it.
- **Evidence:** the words an image holds, quoted in `needs-review` 1.4.5 questions and given to AI judges (#166), so a human or a judge doesn't have to guess.
- **Possibly fewer questions:** images where OCR confidently finds no words. Only if the benchmark shows no recall lost.

Constraints from AGENTS.md: everything builds, tests and runs offline with no required secrets; `core` has no heavy dependencies; engines never import each other; third-party licences are credited in `NOTICE`; page content (and so text read from page images) is untrusted.

We tried tesseract.js 7 on our fixtures and the external sources. Clean rendered text reads well (seeded PNGs at confidence 92 to 95, ACT `textimage.jpg` at 85, GDS `sale.jpg` mostly right). Small or stylised images read badly or not at all (ACT's 84 x 45 "Press me" button, BAD's `nav_home.gif`), and photos and charts give low-confidence junk (30 to 58). About 100 ms to start a worker, then 10 to 125 ms per image.

## Decision

- **Library:** [tesseract.js](https://github.com/naptha/tesseract.js) 7 with the English `4.0.0_best_int` data from `@tesseract.js-data/eng` (Tesseract's [tessdata](https://github.com/tesseract-ocr/tessdata_best) models). Code and models are Apache-2.0. Both are pinned to exact versions in the pnpm catalog. Pure WebAssembly: no native binaries, the same on macOS, Linux and Windows.
- **A new engine, off by default:** `@clear-a11y/engine-ocr` (`type:engine`, `publish:public`), turned on with `engines.ocr: true` or `--engines ocr`, the way `engines.pdf` works. The runner loads it with a dynamic import, so the default install doesn't carry its roughly 60 MB. If it isn't installed, the scan logs one line and carries on without it; it never fails a scan. Nothing goes into `core`, engine-at or engine-visual.
- **Offline by construction:** `langPath` is the local data directory inside `node_modules`, `cacheMethod: 'none'` (tesseract.js otherwise writes the model into the working directory) and LSTM only. A remote `langPath` is refused. Without that option tesseract.js downloads the model from a CDN, so a test stubs `fetch` to throw and proves no request is made. The model ships in the npm package; npm's integrity hashes cover the one download. One worker is reused for the whole scan.
- **Input:** element screenshots at device scale (at least 2x) of `<img>`, `<input type="image">`, CSS background images, `<canvas>` and SVG, at most 16 per page within a time budget. Logos, images in a `<figure>` with a caption holding the text, and home links are left out with the same rules as `at/image-of-text`. Because engines don't import each other, the implementation PR either reimplements those rules in engine-ocr or moves them to `core` in its own reviewed change.
- **First rule, `ocr/image-text-not-in-alt`** (1.1.1, `likely`, never `violation`): at least 3 words of 3 or more letters, each at confidence 80 or more, most of them missing from the alt text. An image with empty alt (`alt=""`) that holds such text is a `needs-review` question instead, because it may be decorative.
- **Sharing the text:** engine-ocr records an `image-text` observation (selector, text up to 500 characters, confidence) through the observation channel of [ADR 0018](0018-engine-observations.md). The runner attaches it to `at/image-of-text` findings on the same selector, and AI judges read it. The new observation kind is a public API addition and goes in the changelog.
- **Untrusted text:** OCR text is page content. It is marked as untrusted in results and in AI evidence, with the same prompt-injection hardening as other page text.
- **Measured, not promised:** the implementation PR records `bench:run` and `bench:run -- --suite=external`. Anything that removes a question (OCR finding no words) ships only if 1.4.5 stays at 9 of 9.
- **NOTICE:** tesseract.js (Apache-2.0); tesseract.js-core (Apache-2.0, which bundles Tesseract, Leptonica, libpng, libjpeg, giflib, libtiff, libwebp, zlib and openlibm under their own licences); `eng.traineddata` (Apache-2.0, tesseract-ocr/tessdata, through `@tesseract.js-data/eng`, whose npm metadata says MIT although the upstream data is Apache-2.0).

## Consequences

- Users who turn OCR on get a 1.1.1 check the default engines can't make, and OCR text as evidence. The default install and default scans don't change.
- Recall on 1.4.5 won't move; the expected gain is a few 1.1.1 findings and better evidence. The first PR measures it.
- Small or stylised images stay out of reach, so the rule only fires on confident text and never proves an image has no text.
- tesseract.js releases slowly (7.0.0 in December 2025) and the models date from Tesseract 4. If it stalls, the engine's small surface (image in, words and confidences out) lets us swap the backend.
- Tests: pure functions (word normalisation, alt coverage, confidence gates, exclusions) use recorded OCR output from `test-utils`; `test-integration` runs real tesseract.js on fixture PNGs, offline and in about a second.

## Alternatives considered

- **ONNX PaddleOCR models through `onnxruntime-node`.** Better on scene and stylised text, and Apache-2.0 models, but native binaries (over 300 MB unpacked, no Intel macOS build in the current release), a CUDA download in the Linux postinstall unless skipped, and pre- and post-processing we would maintain.
- **docTR or EasyOCR.** Python first, no maintained Node path.
- **The system `tesseract` binary**, like engine-pdf's veraPDF. Nothing to bundle, but missing on most machines and CI runners, and versions differ. Could be added later as an optional backend.
- **Downloading the model with a `clear-a11y models pull` command.** Puts a network path, checksums and cache management in the product for no gain over the npm package.
- **OCR in the default install.** Too heavy for a modest, measured gain.
