import baseConfig from '../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    files: ['**/*.json'],
    rules: {
      '@nx/dependency-checks': [
        'error',
        {
          // Imported from CSS (src/styles/brand/index.css), which the check doesn't read.
          ignoredDependencies: ['@fontsource-variable/figtree'],
          ignoredFiles: [
            '{projectRoot}/eslint.config.{js,cjs,mjs,ts,cts,mts}',
            '{projectRoot}/vitest*.config.{js,ts,mjs,mts}',
            '{projectRoot}/test/**/*',
            '{projectRoot}/scripts/**/*.test.ts',
            '{projectRoot}/src/**/*.test.ts',
          ],
        },
      ],
    },
    languageOptions: {
      parser: await import('jsonc-eslint-parser'),
    },
  },
  {
    ignores: ['**/out-tsc', '.astro/**', 'src/content/docs/**'],
  },
];
