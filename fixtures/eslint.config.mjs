import baseConfig from '../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    // Sample repos and vendored third-party pages are scanned as untrusted input, never linted
    // as workspace code (external/ stays byte-for-byte as published).
    ignores: ['**/out-tsc', 'repos/**', 'external/**'],
  },
];
