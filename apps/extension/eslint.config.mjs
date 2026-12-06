import baseConfig from '../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    files: ['**/*.json'],
    rules: {
      '@nx/dependency-checks': [
        'error',
        {
          ignoredFiles: [
            '{projectRoot}/eslint.config.{js,cjs,mjs,ts,cts,mts}',
            '{projectRoot}/vitest*.config.{js,ts,mjs,mts}',
            '{projectRoot}/scripts/**/*',
            '{projectRoot}/test/**/*',
          ],
          // esbuild only runs at build time; @types/chrome is types only.
          ignoredDependencies: ['esbuild', '@types/chrome'],
        },
      ],
    },
    languageOptions: {
      parser: await import('jsonc-eslint-parser'),
    },
  },
  {
    ignores: ['**/out-tsc', '**/dist'],
  },
];
