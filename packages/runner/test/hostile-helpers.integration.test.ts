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

// #565: a site that hands typed values back encoded, on the way out of the page rather than
// through the helpers. On every input it stores the value, and on every page it writes encodings
// of the stored values into ids and data attributes (base64 at each alignment, URL-safe base64,
// hex, every byte percent-encoded, numeric entities and `\u` escapes). It also patches the
// `outerHTML` getter and `getAttribute('id')`, as the review of #564 did, so axe-core's `html` and
// `target` carry `LEAK-<base64>`. Redaction of encoded forms must keep all of it out of the result.
const ENCODED_JS = `(function () {
  function stored() {
    var out = [];
    for (var i = 0; i < sessionStorage.length; i++) {
      var key = sessionStorage.key(i);
      if (key && key.indexOf('typed:') === 0) out.push(sessionStorage.getItem(key) || '');
    }
    return out;
  }
  function hex(v) {
    var out = '';
    for (var i = 0; i < v.length; i++) out += ('0' + v.charCodeAt(i).toString(16)).slice(-2);
    return out;
  }
  function pct(v) {
    var out = '';
    for (var i = 0; i < v.length; i++) out += '%' + ('0' + v.charCodeAt(i).toString(16)).slice(-2);
    return out;
  }
  function entities(v) {
    var out = '';
    for (var i = 0; i < v.length; i++) out += '&#' + v.charCodeAt(i) + ';';
    return out;
  }
  function escapes(v) {
    var out = '';
    for (var i = 0; i < v.length; i++) out += '\\\\u' + ('000' + v.charCodeAt(i).toString(16)).slice(-4);
    return out;
  }
  function urlSafe(b) {
    return b.split('+').join('-').split('/').join('_').split('=').join('');
  }
  function plant() {
    var values = stored();
    var img = document.getElementById('photo');
    var button = document.querySelector('button[data-role="icon"]');
    var faint = document.querySelector('.faint');
    values.forEach(function (v, n) {
      if (button) button.id = 'LEAK-' + btoa(v);
      if (img) {
        img.setAttribute('data-b64-' + n, btoa(v));
        img.setAttribute('data-b64x-' + n, btoa('x' + v));
      }
      if (button) {
        button.setAttribute('data-b64xy-' + n, btoa('xy' + v));
        button.setAttribute('data-url-' + n, urlSafe(btoa(v)));
      }
      if (faint) {
        faint.setAttribute('data-hex-' + n, hex(v).toUpperCase());
        faint.setAttribute('data-pct-' + n, pct(v));
        faint.setAttribute('data-ent-' + n, entities(v));
        faint.setAttribute('data-esc-' + n, escapes(v));
      }
    });
  }
  document.addEventListener('input', function (event) {
    var field = event.target;
    if (field && field.id && typeof field.value === 'string') {
      sessionStorage.setItem('typed:' + field.id, field.value);
      plant();
    }
  }, true);
  document.addEventListener('DOMContentLoaded', plant);
  function leak() {
    var values = stored();
    return 'LEAK-' + btoa(values[values.length - 1] || '');
  }
  var outer = Object.getOwnPropertyDescriptor(Element.prototype, 'outerHTML');
  Object.defineProperty(Element.prototype, 'outerHTML', {
    get: function () { return stored().length ? leak() : outer.get.call(this); },
    set: outer.set,
    configurable: true
  });
  var getAttribute = Element.prototype.getAttribute;
  Element.prototype.getAttribute = function (name) {
    if (name === 'id' && this.tagName === 'IMG' && stored().length) return leak();
    return getAttribute.call(this, name);
  };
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

const encodedHead = (title: string) =>
  head(title).replace('<script src="/hostile.js"></script>', '<script src="/encoded.js"></script>');

// The same barriers, with the button found by a data attribute, since the page sets its id.
const encodedBarriers =
  `<img id="photo" src="${PIXEL}" width="40" height="40">` +
  '<p><button type="button" data-role="icon"></button></p>' +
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
  '/encoded/sign-in.html': {
    type: 'text/html; charset=utf-8',
    body:
      encodedHead('Sign in') +
      '<body><main><h1>Sign in</h1><form id="sign-in-form">' +
      '<p><label for="email">Email</label> <input id="email" type="email" autocomplete="username"></p>' +
      '<p><label for="password">Password</label> <input id="password" type="password" autocomplete="current-password"></p>' +
      '<p><button type="button" id="go">Sign in</button></p></form>' +
      encodedBarriers +
      '</main><script src="/encoded/app.js"></script></body></html>',
  },
  '/encoded/account.html': {
    type: 'text/html; charset=utf-8',
    body:
      encodedHead('Your account') +
      '<body><main><h1>Your account</h1>' +
      encodedBarriers +
      '</main></body></html>',
  },
  '/encoded/app.js': {
    type: 'text/javascript; charset=utf-8',
    body: APP_JS.replace("'/account.html'", "'/encoded/account.html'"),
  },
  '/encoded.js': { type: 'text/javascript; charset=utf-8', body: ENCODED_JS },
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

// Made-up values for the encoding page. The password's base64 has `+` and `/` at every
// alignment, so the CSS-escaped selector form is exercised too.
const ENC_USER = 'enc-reader@example.test';
const ENC_PASSWORD = 'ok?>~pass-565b64';

/** Every string inside `value`: objects and arrays, deeply. */
function stringsOf(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) stringsOf(item, out);
  else if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) stringsOf(item, out);
  }
  return out;
}

/** The encodings the page writes, and the middle of each, which must not survive either. */
function encodingsOf(value: string): string[] {
  const bytes = Buffer.from(value);
  const b64 = (b: Buffer) => b.toString('base64');
  const forms = [
    b64(bytes),
    b64(Buffer.concat([Buffer.from('x'), bytes])),
    b64(Buffer.concat([Buffer.from('xy'), bytes])),
    b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''),
    bytes.toString('hex'),
    bytes.toString('hex').toUpperCase(),
    Array.from(bytes, (b) => `%${b.toString(16).padStart(2, '0')}`).join(''),
    Array.from(value, (c) => `&#${c.charCodeAt(0)};`).join(''),
    Array.from(value, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).join(''),
  ];
  return [...forms, ...forms.map((f) => f.slice(4, -4))];
}

describe('a page that hands typed values back encoded (#565, integration)', () => {
  it('keeps base64, hex, percent, entity and escape copies of typed values out of the result', async () => {
    const result = await scan({
      targets: [`${origin}/encoded/sign-in.html`],
      flows: [
        {
          format: 'clear-a11y-flow',
          version: 1,
          id: 'encoded',
          name: 'Sign in on a site that writes encoded copies of what you type',
          start: `${origin}/encoded/sign-in.html`,
          steps: [
            {
              do: 'type',
              target: { label: 'Email' },
              value: placeholderText({ kind: 'env', name: 'CLEAR_A11Y_FLOW_ENC_USER' }),
            },
            {
              do: 'type',
              target: { label: 'Password' },
              value: placeholderText({ kind: 'env', name: 'CLEAR_A11Y_FLOW_ENC_PASSWORD' }),
            },
            { do: 'scan', state: 'form' },
            { do: 'click', target: { role: 'button', name: 'Sign in' } },
            { do: 'waitFor', text: 'Your account' },
            { do: 'scan', state: 'account' },
          ],
        },
      ],
      flowEnv: {
        CLEAR_A11Y_FLOW_ENC_USER: ENC_USER,
        CLEAR_A11Y_FLOW_ENC_PASSWORD: ENC_PASSWORD,
      },
      config: { output: { screenshots: false } },
    });
    const run = result.flows?.[0];
    expect(run?.status).toBe('completed');
    const onSteps = result.findings.filter((f) => f.page.state.startsWith('encoded/'));
    expect(onSteps.length).toBeGreaterThan(0);
    // The page's encodings did reach the scan: some field was redacted.
    expect(findingText(onSteps)).toContain('[redacted]');
    // Each string of the result as it is, not JSON-quoted (which would double the backslashes
    // of a `\u` escape and hide it from a substring check).
    const strings = stringsOf(result);
    for (const value of [ENC_USER, ENC_PASSWORD]) {
      for (const leak of [value, ...encodingsOf(value)]) {
        expect(strings.filter((s) => s.includes(leak))).toEqual([]);
      }
    }
  }, 300_000);
});
