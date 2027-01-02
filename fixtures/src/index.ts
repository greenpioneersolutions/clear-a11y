import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const siteDir = join(root, 'site');
export const expectedDir = join(root, 'expected');
export const expectedPdfDir = join(root, 'expected-pdf');
/** Expected findings for the opt-in flash check (`visual.flash`), scored in its own section (#176). */
export const expectedFlashDir = join(root, 'expected-flash');
/**
 * Expected findings of the opt-in OCR engine (#174, ADR 0037), in the seeded format. The seeded
 * benchmark scores them in their own section, with `engines.ocr` on (`runOcrBenchmark`).
 */
export const expectedOcrDir = join(root, 'expected-ocr');
export const reposDir = join(root, 'repos');
/** Vendored third-party test material, one folder per source (ADR 0024). */
export const externalDir = join(root, 'external');
/** Expected findings for the external sources: expected/external/<source>.json. */
export const externalExpectedDir = join(expectedDir, 'external');
/** Criterion suites: fixture pages scored on one success criterion, tool by tool (#194). */
export const suitesDir = join(root, 'suites');
