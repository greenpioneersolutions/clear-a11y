'use strict';
// The OCR worker thread (ADR 0037): tesseract.js's own Node worker script, started with every
// network path closed first. tesseract.js downloads its model with `fetch` when it isn't given a
// local `langPath`; engine-ocr always gives one, and this makes sure a download can never happen
// anyway: any `fetch` in this thread fails, so OCR stops with an error instead of reaching out.
const refuse = () =>
  Promise.reject(new Error('clear-a11y: the OCR worker never uses the network (ADR 0037)'));
globalThis.fetch = refuse;
require('tesseract.js/src/worker-script/node/index.js');
