# @clear-a11y/engine-ocr

Reads the words in rendered images with offline OCR, for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). Opt-in: install it next to Clear A11Y and turn on `engines.ocr`. The default install doesn't include it, because it brings about 60 MB of OCR engine and model.

- **OCR:** [tesseract.js](https://github.com/naptha/tesseract.js) 7 (WebAssembly) with Tesseract's English `4.0.0_best_int` model from `@tesseract.js-data/eng`, both pinned ([ADR 0037](https://github.com/greenpioneersolutions/clear-a11y/blob/main/docs/adr/0037-offline-ocr-engine.md)).
- **Offline by construction:** the model is read from `node_modules`, a remote model path is refused, nothing is cached in the working folder, and the OCR worker thread can't use the network (`worker/offline-worker.cjs`).
- **Rule:** [`ocr/image-text-not-in-alt`](https://github.com/greenpioneersolutions/clear-a11y/blob/main/docs/rules/ocr/image-text-not-in-alt.md) (1.1.1, `likely`; `needs-review` for an image marked as decoration). Never a `violation`.
- **Shared text:** the words it reads are recorded as an `image-text` observation ([ADR 0018](https://github.com/greenpioneersolutions/clear-a11y/blob/main/docs/adr/0018-engine-observations.md)); the runner adds them to `at/image-of-text` findings on the same image as `evidence.data.ocr`, marked untrusted.

## Install

```sh
npm install --save-dev clear-a11y @clear-a11y/engine-ocr
```

```json
{ "engines": { "ocr": true } }
```

Or run only OCR: `clear-a11y scan <url> --engines ocr`. Without this package, a scan with OCR on prints one line and carries on without it.

## Use it directly

The runner loads this package for you. To run the engine on a Playwright page yourself:

```ts
import { createPageContext } from '@clear-a11y/browser';
import { resolveConfig } from '@clear-a11y/core';
import { createOcrEngine } from '@clear-a11y/engine-ocr';

const engine = createOcrEngine();
try {
  const findings = await engine.run(
    createPageContext({ page, url: page.url(), viewport, config: resolveConfig({}) }),
  );
} finally {
  await engine.close(); // ends the OCR worker thread
}
```

What it reads on each page view: up to 16 visible images in page order (`<img>`, `<input type="image">`, inline SVG pictures, `<canvas>`, CSS background images), captured at two or three times their size, within a 20-second budget. Logos, charts, photos, home links and the header's first image are left out, as `at/image-of-text` leaves them out (`src/lib/exclusions.ts` repeats those rules, since engines never import each other). The analysis is pure functions (`judgeImageText`, `confidentWords`, `leftOutBeforeOcr`), tested on recorded OCR output in `test/recorded/`.

Docs: [OCR checks](https://greenpioneersolutions.github.io/clear-a11y/guides/ocr/).
