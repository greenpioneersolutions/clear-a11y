import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  ensureFrameHelpers,
  ensureHelpers,
  gotoAndSettle,
  guardHelpers,
  launchBrowser,
  selectorFor,
  type BrowserSession,
  type ElementHandle,
  type Page,
} from '../src/index.js';

// #529: a page that defines its own `window.__clearA11y` and patches the built-ins the helpers
// use. Its fake returns this mark (built at run time, so the page's source never holds it).
const MARK = ['PAGE', 'HELPER', 'VALUE'].join('-');

/** The page's script: the fake helpers, locked with `lock`, and patched built-ins with `patch`. */
function hostileScript(options: { lock: boolean; patch: boolean }): string {
  return `(function () {
  var mark = ['PAGE', 'HELPER', 'VALUE'].join('-');
  var fake = {
    selector: function () { return mark; },
    deepSelector: function () { return mark; },
    query: function () { return null; },
    deepActive: function () { return null; },
    inUserAgentShadow: function () { return false; },
    isVisible: function () { return true; },
    isFocusable: function () { return true; },
    rect: function () { return { x: 0, y: 0, width: 0, height: 0 }; },
    snippet: function () { return mark; },
    labelPieces: function () { return []; },
    escape: function () { return mark; }
  };
  window.__pageFake = fake;
  ${
    options.lock
      ? "try { Object.defineProperty(window, '__clearA11y', { get: function () { return fake; }, configurable: false }); } catch (e) {}"
      : 'try { window.__clearA11y = fake; } catch (e) {}'
  }
  ${
    options.patch
      ? `CSS.escape = function () { return mark; };
  Object.defineProperty(Element.prototype, 'id', { get: function () { return mark; }, configurable: true });
  Object.defineProperty(Element.prototype, 'tagName', { get: function () { return mark; }, configurable: true });
  Object.defineProperty(Element.prototype, 'outerHTML', { get: function () { return mark; }, configurable: true });
  Document.prototype.querySelectorAll = function () { return document.createDocumentFragment().querySelectorAll('*'); };
  Document.prototype.querySelector = function () { return null; };
  Object.defineProperty(ShadowRoot, Symbol.hasInstance, { value: function () { return false; } });`
      : ''
  }
})();`;
}

const page = (script: string) =>
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sign in</title>' +
  `<script>${script}</script></head><body><main><h1>Sign in</h1>` +
  '<form><p><label for="email">Email</label> <input id="email" type="email"></p></form>' +
  '<div id="host"></div>' +
  "<script>document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<p><button type=\"button\" id=\"inner\">Go</button></p>';</script>" +
  '</main></body></html>';

const pages: Record<string, string> = {
  '/fake.html': page(hostileScript({ lock: false, patch: false })),
  '/locked.html': page(hostileScript({ lock: true, patch: false })),
  '/patched.html': page(hostileScript({ lock: false, patch: true })),
  '/locked-patched.html': page(hostileScript({ lock: true, patch: true })),
  // A same-origin document that takes over a window whose first document (about:blank) the
  // helpers were installed in: an iframe the parent touched before it loaded, and a popup.
  '/child.html':
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Child</title></head>' +
    '<body><p>First</p><p id="x">Second</p></body></html>',
  '/touched-frame.html':
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Frame</title></head>' +
    '<body><iframe id="f" title="Child" src="/child.html"></iframe>' +
    "<script>document.getElementById('f').contentWindow.name;</script></body></html>",
  // A popup that locks a fake whose `prove` is borrowed from its opener's helpers.
  '/borrow-opener.html':
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Opener</title></head>' +
    '<body><button type="button" id="open">Open</button>' +
    "<script>document.getElementById('open').addEventListener('click', function () { window.open('/borrow-popup.html'); });</script></body></html>",
  '/borrow-popup.html':
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Popup</title><script>' +
    "try { Object.defineProperty(window, '__clearA11y', { value: { selector: function () { return 'x'; }, prove: window.opener.__clearA11y.prove }, configurable: false }); } catch (e) {}" +
    '</script></head><body><p id="x">Second</p></body></html>',
  // A page that makes installing throw: defining the name does nothing, and Reflect.apply fails.
  '/install-breaker.html':
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Breaker</title><script>' +
    "var dp = Object.defineProperty; Object.defineProperty = function (o, k, d) { return k === '__clearA11y' ? o : dp(o, k, d); };" +
    "Reflect.apply = function () { throw new Error('no'); };" +
    '</script></head><body><p>First</p><p id="x">Second</p></body></html>',
  '/opener.html':
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Opener</title></head>' +
    '<body><button type="button" id="open">Open</button>' +
    "<script>document.getElementById('open').addEventListener('click', function () { window.open('/child.html'); });</script></body></html>",
};

let server: Server;
let origin: string;
let session: BrowserSession;

beforeAll(async () => {
  server = createServer((req, res) => {
    const body = pages[(req.url ?? '/').split('?')[0] ?? '/'];
    if (body === undefined) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  session = await launchBrowser();
});

afterAll(async () => {
  await session?.close();
  server?.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** The email field, found without the page's (patched) `querySelector`. */
async function emailHandle(p: Page): Promise<ElementHandle<Element>> {
  const handle = await p.evaluateHandle(() => document.getElementById('email'));
  return handle.asElement() as ElementHandle<Element>;
}

/** What the helpers say about the page's elements. */
function readHelpers(p: Page) {
  return p.evaluate(() => {
    const w = window as unknown as { __pageFake?: unknown };
    const h = window.__clearA11y!;
    const email = document.getElementById('email')!;
    const host = document.getElementById('host')!;
    const inner = host.shadowRoot!.getElementById('inner')!;
    return {
      fakeUsed: (h as unknown) === w.__pageFake,
      frozen: Object.isFrozen(h),
      email: h.selector(email),
      deep: h.deepSelector(inner),
      queryFindsEmail: h.query('#email') === email,
      queryFindsInner: h.query('#host >>> #inner') === inner,
      snippet: h.snippet(email),
      escape: h.escape('a b'),
    };
  });
}

const TRUE_READ = {
  fakeUsed: false,
  frozen: true,
  email: '#email',
  deep: '#host >>> #inner',
  queryFindsEmail: true,
  queryFindsInner: true,
  snippet: '<input id="email" type="email">',
  escape: 'a\\ b',
};

describe('page helpers the page tries to replace (#529, integration)', () => {
  it.each(['/fake.html', '/locked.html', '/patched.html', '/locked-patched.html'])(
    'keeps the scanner’s own helpers, built from the browser’s own built-ins, on a page the session opened (%s)',
    async (path) => {
      const { page: p, close } = await session.newPage({
        name: 'desktop',
        width: 1280,
        height: 800,
      });
      try {
        await gotoAndSettle(p, `${origin}${path}`);
        await ensureHelpers(p);
        expect(await readHelpers(p)).toEqual(TRUE_READ);
        // The handle-based helper goes through the same copy.
        expect(await selectorFor(await emailHandle(p))).toBe('#email');
        for (const frame of p.frames()) await ensureFrameHelpers(frame);
        // The page can't replace the helpers, or a helper on them, afterwards either.
        await p.evaluate(() => {
          const w = window as unknown as Record<string, unknown>;
          try {
            w.__clearA11y = w.__pageFake;
          } catch {
            // Non-writable: strict-mode code throws.
          }
          try {
            Object.defineProperty(window, '__clearA11y', { value: w.__pageFake });
          } catch {
            // Non-configurable.
          }
          try {
            (window.__clearA11y as unknown as Record<string, unknown>).selector = () => 'x';
          } catch {
            // Frozen.
          }
        });
        expect(await readHelpers(p)).toEqual(TRUE_READ);
      } finally {
        await close();
      }
    },
  );

  it('replaces a fake the page left replaceable on a page the session did not open', async () => {
    const context = await session.browser.newContext();
    try {
      const p = await context.newPage();
      await gotoAndSettle(p, `${origin}/fake.html`);
      await ensureHelpers(p);
      expect(await readHelpers(p)).toEqual(TRUE_READ);
    } finally {
      await context.close();
    }
  });

  it('refuses a fake the page locked on a page the session did not open', async () => {
    const context = await session.browser.newContext();
    try {
      const p = await context.newPage();
      await gotoAndSettle(p, `${origin}/locked.html`);
      await expect(ensureHelpers(p)).rejects.toThrow(/defines window\.__clearA11y itself/);
      await expect(selectorFor(await emailHandle(p))).rejects.toThrow(
        /defines window\.__clearA11y itself/,
      );
    } finally {
      await context.close();
    }
  });

  it('refuses a fake the page locked when the page is guarded only after it loaded', async () => {
    const context = await session.browser.newContext();
    try {
      const p = await context.newPage();
      await gotoAndSettle(p, `${origin}/locked.html`);
      // Too late for this document: the lock is the page's, and it can't answer the challenge.
      await guardHelpers(p);
      await expect(ensureHelpers(p)).rejects.toThrow(/defines window\.__clearA11y itself/);
    } finally {
      await context.close();
    }
  });

  /** What the helpers say about `#x` in a child document. */
  const readChild = (target: Pick<Page, 'evaluate'>) =>
    target.evaluate(() => {
      const h = window.__clearA11y!;
      const x = document.getElementById('x')!;
      return { selector: h.selector(x), found: h.query('#x') === x, snippet: h.snippet(x) };
    });
  const CHILD_READ = { selector: '#x', found: true, snippet: '<p id="x">Second</p>' };

  it('reads the current document in an iframe whose window the parent touched before it loaded', async () => {
    const { page: p, close } = await session.newPage({ name: 'desktop', width: 1280, height: 800 });
    try {
      await gotoAndSettle(p, `${origin}/touched-frame.html`);
      const frame = p.frames().find((f) => f !== p.mainFrame())!;
      await frame.waitForLoadState();
      await ensureFrameHelpers(frame);
      expect(await readChild(frame)).toEqual(CHILD_READ);
    } finally {
      await close();
    }
  });

  it('reads the current document in a same-origin popup', async () => {
    const {
      page: p,
      context,
      close,
    } = await session.newPage({
      name: 'desktop',
      width: 1280,
      height: 800,
    });
    try {
      await gotoAndSettle(p, `${origin}/opener.html`);
      const [popup] = await Promise.all([context.waitForEvent('page'), p.click('#open')]);
      await popup.waitForLoadState();
      await ensureHelpers(popup);
      expect(await readChild(popup)).toEqual(CHILD_READ);
    } finally {
      await close();
    }
  });

  it('gives a popup of a page guarded on its own no answer to borrow from its opener', async () => {
    // Like the live session's tabs: the page is guarded, its context isn't, so popups aren't.
    const context = await session.browser.newContext();
    try {
      const p = await context.newPage();
      await guardHelpers(p);
      await gotoAndSettle(p, `${origin}/borrow-opener.html`);
      const [popup] = await Promise.all([p.waitForEvent('popup'), p.click('#open')]);
      await popup.waitForLoadState();
      await expect(ensureHelpers(popup)).rejects.toThrow(/defines window\.__clearA11y itself/);
    } finally {
      await context.close();
    }
  });

  it('keeps a guarded page’s helpers when the page breaks what installing uses', async () => {
    const { page: p, close } = await session.newPage({ name: 'desktop', width: 1280, height: 800 });
    try {
      await gotoAndSettle(p, `${origin}/install-breaker.html`);
      await ensureHelpers(p);
      for (const frame of p.frames()) await ensureFrameHelpers(frame);
      expect(await readChild(p)).toEqual(CHILD_READ);
    } finally {
      await close();
    }
  });

  it('never returns the mark the fake gives', async () => {
    const { page: p, close } = await session.newPage({ name: 'desktop', width: 1280, height: 800 });
    try {
      await gotoAndSettle(p, `${origin}/locked-patched.html`);
      await ensureHelpers(p);
      expect(JSON.stringify(await readHelpers(p))).not.toContain(MARK);
    } finally {
      await close();
    }
  });
});
