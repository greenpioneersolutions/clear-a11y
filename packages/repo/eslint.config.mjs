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
            '{projectRoot}/test/**/*',
          ],
          // svelte is an optional peer, imported at run time with a non-literal specifier
          // (src/static/svelte/lint.ts) that the dependency graph can't see.
          ignoredDependencies: ['svelte'],
        },
      ],
    },
    languageOptions: {
      parser: await import('jsonc-eslint-parser'),
    },
  },
  {
    ignores: ['**/out-tsc'],
  },
];
