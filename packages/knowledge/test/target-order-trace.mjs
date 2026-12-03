import fs from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { KNOWLEDGE_ORDER_ROOT: root, KNOWLEDGE_ORDER_TRACE: trace } = process.env;
const cwd = relative(root, process.cwd());
const asset = resolve(root, 'packages/knowledge/index.json');
const generator =
  process.argv[1]?.endsWith('/.generator/scripts/generate.js') ||
  process.argv[1]?.endsWith('.generator/scripts/generate.js');

function record(event, details = {}) {
  fs.appendFileSync(
    trace,
    `${JSON.stringify({ event, time: Date.now(), pid: process.pid, cwd, ...details })}\n`,
  );
}

if (generator) {
  record('generator-start');
  process.on('exit', (code) => {
    if (code === 0) record('generator-end');
  });
}

const read = fs.readFileSync;
fs.readFileSync = function (path, ...args) {
  if (!generator && typeof path === 'string' && resolve(path) === asset) record('consumer-read');
  return read.call(this, path, ...args);
};
syncBuiltinESMExports();

registerHooks({
  resolve(specifier, context, next) {
    const result = next(specifier, context);
    if (generator && ['@clear-a11y/runner', '@clear-a11y/engine-widgets'].includes(specifier)) {
      const path = relative(root, fileURLToPath(result.url));
      if (!path.endsWith('/dist/index.js')) throw new Error(`Unexpected generator import: ${path}`);
      record('generator-dependency', { packageName: specifier, path });
    }
    return result;
  },
  load(url, context, next) {
    if (!generator && url.startsWith('file:') && fileURLToPath(url) === asset)
      record('consumer-read');
    return next(url, context);
  },
});
