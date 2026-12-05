import baseConfig from '../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    // The example site is plain browser JavaScript served as fixture content.
    ignores: ['site/**', 'clear-a11y-report/**', 'test-results/**'],
  },
];
