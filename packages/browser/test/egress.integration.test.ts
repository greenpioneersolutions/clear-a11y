import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { launchBrowser, parseAllowlist, VIEWPORTS, type BrowserSession } from '../src/index.js';

/**
 * The egress guard with a real Chromium: a page on an allowed origin tries to reach an "internal"
 * server (another port on 127.0.0.1, not allowlisted) through a redirect, an image, a frame, a
 * fetch and a WebSocket. With the guard the internal server must see nothing; without it, it does.
 */
describe('egress guard (real browser)', () => {
  let site: Server;
  let internal: Server;
  let siteOrigin: string;
  let internalOrigin: string;
  const internalHits: string[] = [];

  const listen = async (s: Server) => {
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  };

  beforeAll(async () => {
    internal = createServer((req, res) => {
      internalHits.push(req.url ?? '');
      res.writeHead(200, { 'content-type': 'text/html', 'access-control-allow-origin': '*' });
      res.end('<h1>internal admin</h1>');
    });
    internal.on('upgrade', (req, socket) => {
      internalHits.push(`ws ${req.url}`);
      socket.destroy();
    });
    internalOrigin = await listen(internal);
    site = createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { location: `${internalOrigin}/secret` }).end();
        return;
      }
      if (req.url === '/redirect-by-name') {
        res
          .writeHead(302, {
            location: internalOrigin.replace('127.0.0.1', 'localhost') + '/by-name',
          })
          .end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(`<!doctype html><html lang="en"><title>Shop</title><main><h1>Shop</h1>
        <img alt="" src="${internalOrigin}/pixel.png">
        <iframe title="admin" src="${internalOrigin}/frame"></iframe>
        <script>
          fetch('${internalOrigin}/api').catch(() => {});
          try { new WebSocket('${internalOrigin.replace('http', 'ws')}/socket'); } catch {}
        </script></main></html>`);
    });
    siteOrigin = await listen(site);
  });
  afterAll(async () => {
    await new Promise((r) => site.close(r));
    await new Promise((r) => internal.close(r));
  });

  async function visit(session: BrowserSession, path: string) {
    const { page, close } = await session.newPage(VIEWPORTS.desktop);
    try {
      const response = await page.goto(`${siteOrigin}${path}`).catch((err: Error) => err);
      await page.waitForTimeout(500);
      return {
        response,
        finalUrl: page.url(),
        text: await page.textContent('body').catch(() => ''),
      };
    } finally {
      await close();
    }
  }

  it('blocks redirects, images, frames, fetches and sockets to unlisted private addresses', async () => {
    const blocked: string[] = [];
    const session = await launchBrowser({
      egress: { allowlist: parseAllowlist(siteOrigin), onBlock: (b) => blocked.push(b.target) },
    });
    try {
      const page = await visit(session, '/');
      expect(page.text).toContain('Shop');
      const redirect = await visit(session, '/redirect');
      expect(redirect.text ?? '').not.toContain('internal admin');
      const byName = await visit(session, '/redirect-by-name');
      expect(byName.text ?? '').not.toContain('internal admin');
    } finally {
      await session.close();
    }
    expect(internalHits).toEqual([]);
    const port = new URL(internalOrigin).port;
    expect(blocked).toEqual(
      expect.arrayContaining([
        `${internalOrigin}/pixel.png`,
        `${internalOrigin}/frame`,
        `${internalOrigin}/api`,
        `${internalOrigin}/secret`,
        `http://localhost:${port}/by-name`,
      ]),
    );
    expect(
      blocked.some(
        (b) => b.includes(`:${port}`) && (b.includes('socket') || /^127\.0\.0\.1:/.test(b)),
      ),
    ).toBe(true);
  }, 60_000);

  it('reaches them without the guard (the test is sensitive)', async () => {
    const session = await launchBrowser();
    try {
      await visit(session, '/');
      await visit(session, '/redirect');
    } finally {
      await session.close();
    }
    expect(internalHits).toEqual(expect.arrayContaining(['/pixel.png', '/secret']));
    internalHits.length = 0;
  }, 60_000);
});
