import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const common = {
  bundle: true,
  platform: 'browser',
  target: 'chrome125',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  conditions: ['@clear-a11y/source'],
  sourcemap: 'linked',
  minify: false,
  metafile: true,
  logLevel: 'warning',
};

// esm for the service worker and panel; iife for scripts injected with chrome.scripting.executeScript.
const entries = [
  { in: 'src/background/index.ts', out: 'background', format: 'esm' },
  { in: 'src/panel/main.tsx', out: 'panel', format: 'esm' },
  { in: 'src/solo/inject.ts', out: 'solo', format: 'iife' },
  { in: 'src/overlay/overlay.ts', out: 'overlay', format: 'iife' },
];

for (const entry of entries) {
  const result = await build({
    ...common,
    format: entry.format,
    entryPoints: [join(root, entry.in)],
    outfile: join(dist, `${entry.out}.js`),
  });
  const nodeImports = Object.entries(result.metafile.inputs).flatMap(([file, info]) =>
    info.imports
      .filter((i) => i.path.startsWith('node:') || i.external)
      .map((i) => `${file} -> ${i.path}`),
  );
  if (nodeImports.length > 0) {
    throw new Error(
      `${entry.out}.js imports Node built-ins or externals:\n${nodeImports.join('\n')}`,
    );
  }
}

cpSync(join(root, 'manifest.json'), join(dist, 'manifest.json'));
cpSync(join(root, 'src/panel/panel.html'), join(dist, 'panel.html'));
cpSync(join(root, 'src/panel/panel.css'), join(dist, 'panel.css'));
cpSync(join(root, 'public/icons'), join(dist, 'icons'), { recursive: true });

console.log(`Built the extension into ${dist}`);
