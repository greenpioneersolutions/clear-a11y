// Serves fixtures/site on http://127.0.0.1:<port> (default 4173). Local only.
// Usage: pnpm nx run fixtures:serve [-- --port=5000]
// --root=<folder under fixtures/> serves another folder (the Playwright example's site).
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const fixturesDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const rootArg = process.argv.find((a) => a.startsWith('--root='))?.split('=')[1] ?? 'site';
const root = resolve(fixturesDir, rootArg);
if (!root.startsWith(fixturesDir + sep)) throw new Error(`--root must be a folder under fixtures/`);
const portArg = process.argv.find((a) => a.startsWith('--port='));
const port = Number(portArg?.split('=')[1] ?? process.env.PORT ?? 4173);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

// Extra response headers for a page from `<page>.headers.json` (as startStaticServer's headerFiles).
const headersOf = (file) => {
  try {
    const json = JSON.parse(readFileSync(`${file}.headers.json`, 'utf-8'));
    return Object.fromEntries(
      Object.entries(json && typeof json === 'object' ? json : {}).filter(
        ([name, value]) =>
          typeof value === 'string' && /^[\w-]+$/.test(name) && !/[\r\n]/.test(value),
      ),
    );
  } catch {
    return {};
  }
};

createServer((req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = resolve(root, '.' + normalize('/' + path));
  if (file !== root && !file.startsWith(root + sep)) return res.writeHead(403).end('Forbidden');
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    statSync(file);
    res.writeHead(200, {
      'content-type': types[extname(file)] ?? 'application/octet-stream',
      ...headersOf(file),
    });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`Fixtures at http://127.0.0.1:${port}/`));
