/**
 * Browser-safe entry: the in-page helpers only. Unlike the package index, importing this does not
 * pull in Playwright, so it can be bundled into a Chrome extension content script.
 */
export { installHelpers } from './helpers.js';
