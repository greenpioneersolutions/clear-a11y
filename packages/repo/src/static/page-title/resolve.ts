import { posix } from 'node:path';

/** Extensions tried, in order, for an import written without one. */
const EXTENSIONS = [
  '.tsx',
  '.ts',
  '.jsx',
  '.js',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
  '.vue',
  '.svelte',
];

/** `./x.js` in TypeScript ESM source means `./x.ts`: drop a JavaScript extension before trying. */
function withoutJsExtension(p: string): string {
  for (const ext of ['.js', '.jsx', '.mjs', '.cjs'])
    if (p.endsWith(ext)) return p.slice(0, -ext.length);
  return p;
}

/**
 * Resolves an import specifier to a source file of the repo, by file name only (no package.json
 * `exports`, no tsconfig): relative paths, the `@/` and `~/` aliases most app templates set up
 * (tried as `<package>/src/…`, then `<package>/…`, then Nuxt 4's `<package>/app/…`), and
 * SvelteKit's `$lib/` (`<package>/src/lib/…`). Packages and anything outside `files` resolve to
 * undefined. Never touches the disk.
 */
export function resolveImport(
  from: string,
  specifier: string,
  files: ReadonlySet<string>,
  packageDir: string,
): string | undefined {
  const spec = specifier.split('?')[0] ?? '';
  let bases: string[];
  if (spec === '.' || spec === '..' || spec.startsWith('./') || spec.startsWith('../'))
    bases = [posix.join(posix.dirname(from), spec)];
  else if (spec.startsWith('@/') || spec.startsWith('~/')) {
    const rest = spec.slice(2);
    bases = [
      posix.join(packageDir, 'src', rest),
      posix.join(packageDir, rest),
      posix.join(packageDir, 'app', rest),
    ];
  } else if (spec === '$lib' || spec.startsWith('$lib/'))
    bases = [posix.join(packageDir, 'src/lib', spec.slice('$lib'.length))];
  else return undefined;
  for (const base of bases) {
    if (base.startsWith('..')) continue;
    if (files.has(base)) return base;
    const stem = withoutJsExtension(base);
    for (const ext of EXTENSIONS) if (files.has(stem + ext)) return stem + ext;
    for (const ext of EXTENSIONS)
      if (files.has(`${base}/index${ext}`)) return `${base}/index${ext}`;
  }
  return undefined;
}
