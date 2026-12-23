import { createServer, type Server } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCssSourceResolver } from '../src/index.js';

// A real HTTP server on 127.0.0.1 and the global fetch: no browser, no network beyond this machine.

describe('CSS rule -> repo stylesheet over a local server (integration)', () => {
  let root: string;
  let server: Server;
  let origin: string;
  const requests: string[] = [];

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'clear-a11y-css-int-'));
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(
      join(root, 'src/app.scss'),
      '// buttons\n.buy {\n  &:focus {\n    outline: none;\n  }\n}\n',
    );
    // Generated line 1 (`.buy:focus {`) comes from line 3 of src/app.scss.
    const map = JSON.stringify({ version: 3, sources: ['../src/app.scss'], mappings: 'AAEE' });
    const routes: Record<
      string,
      { type: string; body: string; status?: number; location?: string }
    > = {
      '/assets/app.css': {
        type: 'text/css',
        body: '.buy:focus {\n  outline: none;\n}\n/*# sourceMappingURL=app.css.map */\n',
      },
      '/assets/app.css.map': { type: 'application/json', body: map },
      '/assets/moved.css': {
        type: 'text/css',
        body: '',
        status: 302,
        location: '/assets/app.css',
      },
    };
    server = createServer((req, res) => {
      requests.push(req.url ?? '');
      const route = routes[req.url ?? ''];
      if (!route) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(route.status ?? 200, {
        'content-type': route.type,
        ...(route.location ? { location: route.location } : {}),
      });
      res.end(route.body);
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((done) => server.close(() => done()));
    await rm(root, { recursive: true, force: true });
  });

  it('follows the served source map to the original line', async () => {
    const resolve = createCssSourceResolver(root);
    expect(await resolve({ url: `${origin}/assets/app.css`, line: 1 }, `${origin}/`)).toEqual({
      file: 'src/app.scss',
      line: 3,
      via: 'source-map',
    });
  });

  it('does not follow a redirect', async () => {
    requests.length = 0;
    const resolve = createCssSourceResolver(root);
    expect(
      await resolve({ url: `${origin}/assets/moved.css`, line: 1 }, `${origin}/`),
    ).toBeUndefined();
    expect(requests).toEqual(['/assets/moved.css']);
  });
});
