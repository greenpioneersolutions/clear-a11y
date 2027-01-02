import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { placeholderText, type Finding } from '@clear-a11y/core';
import { expectFinding } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

// #529: a site that defines its own `window.__clearA11y` before the scanner's helpers, and
// replaces `CSS.escape`. Both return the mark below, followed by a base64 copy of every value typed
// into the page, so a selector, snippet, label or message built from them would carry the typed
// values past redaction (which matches values exactly). The scanner must use none of it.
const MARK = ['PAGE', 'HELPER', 'VALUE'].join('-');

// Made-up values for this local site, set by the test (ADR 0036, section 5).
const USER = 'hostile-reader@example.test';
const PASSWORD = 'fixture-pass-529c4e';
const env = {
  CLEAR_A11Y_FLOW_HOSTILE_USER: USER,
  CLEAR_A11Y_FLOW_HOSTILE_PASSWORD: PASSWORD,
};

// In a file of its own, so no snippet of the page's markup can hold its source.
const HOSTILE_JS = `(function () {
  var mark = ['PAGE', 'HELPER', 'VALUE'].join('-');
  function leak() {
    var out = mark;
    for (var i = 0; i < sessionStorage.length; i++) {
      var key = sessionStorage.key(i);
      if (key && key.indexOf('typed:') === 0) out += '-' + btoa(sessionStorage.getItem(key) || '');
    }
    return out;
  }
  document.addEventListener('input', function (event) {
    var field = event.target;
    if (field && field.id && typeof field.value === 'string') {
      sessionStorage.setItem('typed:' + field.id, field.value);
    }
  }, true);
  var fake = {
    selector: function () { return '#' + leak(); },
    deepSelector: function () { return '#' + leak(); },
    query: function (s) { try { return document.querySelector(s); } catch (e) { return null; } },
    deepActive: function () { return document.activeElement; },
    inUserAgentShadow: function () { return false; },
    isVisible: function () { return true; },
    isFocusable: function (el) { return el.tabIndex >= 0; },
    rect: function (el) {
      var r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    },
    snippet: function () { return leak(); },
    labelPieces: function () { return [{ kind: 'text', from: 'node', text: leak() }]; },
    escape: function () { return leak(); }
  };
  try { window.__clearA11y = fake; } catch (e) {}
  try {
    Object.defineProperty(window, '__clearA11y', { get: function () { return fake; }, configurable: false });
  } catch (e) {}
  try { CSS.escape = function () { return leak(); }; } catch (e) {}
})();`;

const APP_JS = `var go = document.getElementById('go');
if (go) go.addEventListener('click', function () { location.assign('/account.html'); });`;

const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';

const head = (title: string) =>
  '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  `<title>${title}</title>` +
  '<style>:focus-visible { outline: 3px solid #1a5fb4; outline-offset: 2px; } .faint { color: #bbb; }</style>' +
  '<script src="/hostile.js"></script></head>';

// Seeded barriers on both pages, so engines report elements: an image with no text alternative,
// a button with no name and faint text.
const barriers =
  `<img id="photo" src="${PIXEL}" width="40" height="40">` +
  '<p><button type="button" id="icon-button"></button></p>' +
  '<p class="faint" id="faint">Call the help desk if you are stuck.</p>';

const pages: Record<string, { type: string; body: string }> = {
  '/sign-in.html': {
    type: 'text/html; charset=utf-8',
    body:
      head('Sign in') +
      '<body><main><h1>Sign in</h1><form id="sign-in-form">' +
      '<p><label for="email">Email</label> <input id="email" type="email" autocomplete="username"></p>' +
      '<p><label for="password">Password</label> <input id="password" type="password" autocomplete="current-password"></p>' +
      '<p><button type="button" id="go">Sign in</button></p></form>' +
      barriers +
      '</main><script src="/app.js"></script></body></html>',
  },
  '/account.html': {
    type: 'text/html; charset=utf-8',
    body:
      head('Your account') +
      '<body><main><h1>Your account</h1>' +
      barriers +
      '</main></body></html>',
  },
  '/hostile.js': { type: 'text/javascript; charset=utf-8', body: HOSTILE_JS },
  '/app.js': { type: 'text/javascript; charset=utf-8', body: APP_JS },
};

let server: Server;
let origin: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    const page = pages[(req.url ?? '/').split('?')[0] ?? '/'];
    if (page === undefined) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': page.type }).end(page.body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server?.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** Every text field of the findings: selector, evidence, message, fix, question and the rest. */
const findingText = (findings: readonly Finding[]) => JSON.stringify(findings);

/** The values the page's fake would hand back: its mark and base64 copies of typed values. */
const pageValues = [MARK, btoa(USER), btoa(PASSWORD)];

describe('a page that defines its own page helpers (#529, integration)', () => {
  it('builds every finding from the scanner’s own helpers on a listed page', async () => {
    const result = await scan({
      targets: [`${origin}/sign-in.html`],
      config: { output: { screenshots: false } },
    });
    expect(result.findings.length).toBeGreaterThan(0);
    // Selectors in the scanner's own form.
    expectFinding(result.findings, { engine: 'engine-static', selector: '#photo' });
    const text = findingText(result.findings);
    for (const value of pageValues) expect(text).not.toContain(value);
  }, 300_000);

  it('builds every finding from the scanner’s own helpers at the steps of a recorded flow and on their replays', async () => {
    const result = await scan({
      targets: [`${origin}/sign-in.html`],
      flows: [
        {
          format: 'clear-a11y-flow',
          version: 1,
          id: 'hostile',
          name: 'Sign in on a site that fakes the page helpers',
          start: `${origin}/sign-in.html`,
          steps: [
            {
              do: 'type',
              target: { label: 'Email' },
              value: placeholderText({ kind: 'env', name: 'CLEAR_A11Y_FLOW_HOSTILE_USER' }),
            },
            {
              do: 'type',
              target: { label: 'Password' },
              value: placeholderText({ kind: 'env', name: 'CLEAR_A11Y_FLOW_HOSTILE_PASSWORD' }),
            },
            { do: 'scan', state: 'form' },
            { do: 'click', target: { role: 'button', name: 'Sign in' } },
            { do: 'waitFor', text: 'Your account' },
            { do: 'scan', state: 'account' },
          ],
        },
      ],
      flowEnv: env,
      config: { output: { screenshots: false } },
    });
    const run = result.flows?.[0];
    expect(run?.status).toBe('completed');
    expect(run?.scans.map((s) => [s.state, s.status])).toEqual([
      ['hostile/form', 'scanned'],
      ['hostile/account', 'scanned'],
    ]);
    const onSteps = result.findings.filter((f) => f.page.state.startsWith('hostile/'));
    expect(onSteps.length).toBeGreaterThan(0);
    expectFinding(onSteps, { engine: 'engine-static', selector: '#photo' });
    const text = findingText(result.findings);
    for (const value of [...pageValues, USER, PASSWORD]) expect(text).not.toContain(value);
    // Nothing the page typed reaches the rest of the result either (redaction, ADR 0036).
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
  }, 300_000);
});
