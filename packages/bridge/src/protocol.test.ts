import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from './constants.js';
import {
  parseClientMessage,
  parseServerMessage,
  type ClientMessage,
  type ServerMessage,
} from './protocol.js';

const scanResult = {
  schemaVersion: 1,
  tool: { name: 'clear-a11y', version: '0.1.0' },
  startedAt: 'a',
  finishedAt: 'b',
  targets: [],
  pages: [],
  findings: [],
  errors: [],
  summary: { total: 0, byTier: {}, byEngine: {}, bySc: {} },
};

const clientMessages: ClientMessage[] = [
  {
    type: 'hello',
    protocol: PROTOCOL_VERSION,
    extensionVersion: '0.1.0',
    auth: {
      keyId: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      nonce: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    },
  },
  { type: 'hello', protocol: PROTOCOL_VERSION, extensionVersion: '0.1.0' },
  { type: 'auth', proof: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
  { type: 'pair', code: 'ABCD2345' },
  {
    type: 'scan',
    id: 's1',
    tabId: 7,
    url: 'https://example.com/',
    title: 'Example',
    interactive: true,
    interactiveOrigin: 'https://example.com',
  },
  { type: 'cdp-response', reqId: 1, result: { ok: true } },
  { type: 'cdp-response', reqId: 2, error: 'No tab' },
  { type: 'cdp-event', tabId: 7, sessionId: 'x', method: 'Page.loadEventFired', params: { t: 1 } },
  { type: 'cdp-detached', tabId: 7, reason: 'target_closed' },
  { type: 'pong' },
];

const serverMessages: ServerMessage[] = [
  {
    type: 'ready',
    protocol: PROTOCOL_VERSION,
    bridgeVersion: '0.1.0',
    engines: ['static'],
    aiProvider: 'none',
  },
  {
    type: 'challenge',
    nonce: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    proof: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  },
  { type: 'pair-required' },
  { type: 'paired', token: 'tok' },
  { type: 'pair-failed', reason: 'wrong-code', message: 'Wrong code' },
  { type: 'pair-failed', reason: 'expired', message: 'Expired' },
  { type: 'pair-failed', reason: 'locked', message: 'Locked' },
  { type: 'protocol-mismatch', expected: PROTOCOL_VERSION, message: 'Update' },
  { type: 'scan-progress', id: 's1', message: 'Running' },
  {
    type: 'scan-result',
    id: 's1',
    result: scanResult as unknown as Extract<ServerMessage, { type: 'scan-result' }>['result'],
    html: '<html></html>',
    savedTo: '/tmp/r.html',
  },
  { type: 'scan-error', id: 's1', message: 'Boom' },
  { type: 'cdp-attach', reqId: 1, tabId: 7 },
  {
    type: 'cdp-command',
    reqId: 2,
    tabId: 7,
    sessionId: 's',
    method: 'DOM.getDocument',
    params: {},
  },
  { type: 'cdp-detach', reqId: 3, tabId: 7 },
  { type: 'ping' },
];

describe('protocol 2: the session token never travels after pairing', () => {
  it('drops a token field from hello', () => {
    const raw = JSON.stringify({
      type: 'hello',
      protocol: PROTOCOL_VERSION,
      extensionVersion: '0.1.0',
      token: 'secret',
    });
    expect(parseClientMessage(raw)).toEqual({
      type: 'hello',
      protocol: PROTOCOL_VERSION,
      extensionVersion: '0.1.0',
    });
  });

  it('rejects auth values that are not 32 bytes of base64url', () => {
    const bad = ['', 'short', '+'.repeat(43), 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'];
    for (const value of bad) {
      expect(parseClientMessage(JSON.stringify({ type: 'auth', proof: value }))).toBeUndefined();
      expect(
        parseServerMessage(
          JSON.stringify({
            type: 'challenge',
            nonce: value,
            proof: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
          }),
        ),
      ).toBeUndefined();
    }
  });

  it('is protocol version 2', () => {
    expect(PROTOCOL_VERSION).toBe(2);
  });
});

describe('hello: the browser the extension runs in', () => {
  const hello = (browser?: unknown) =>
    JSON.stringify({
      type: 'hello',
      protocol: PROTOCOL_VERSION,
      extensionVersion: '0.1.0',
      ...(browser === undefined ? {} : { browser }),
    });
  const userAgent = 'Mozilla/5.0 (Macintosh) Chrome/131.0.0.0 Safari/537.36';

  it('accepts a product and user agent, and works without them (older extensions)', () => {
    const browser = { product: 'Chrome/131.0.6778.86', userAgent };
    expect(parseClientMessage(hello(browser))).toMatchObject({ browser });
    expect(parseClientMessage(hello())).not.toHaveProperty('browser');
  });

  it('rejects a product that is not a name and a dotted version, or an over-long user agent', () => {
    for (const product of ['', 'Chrome', 'Chrome/', 'Chrome/131.x', '<b>/1', 'Chrome/1 evil']) {
      expect(parseClientMessage(hello({ product, userAgent })), product).toBeUndefined();
    }
    expect(
      parseClientMessage(hello({ product: 'Chrome/131', userAgent: 'x'.repeat(513) })),
    ).toBeUndefined();
  });
});

describe('client messages', () => {
  it.each(clientMessages)('round-trips $type', (message) => {
    expect(parseClientMessage(JSON.stringify(message))).toEqual(message);
  });

  it('returns undefined for bad JSON', () => {
    expect(parseClientMessage('{not json')).toBeUndefined();
  });

  it('returns undefined for an unknown type', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'nope' }))).toBeUndefined();
  });

  it('returns undefined for an over-long code', () => {
    expect(
      parseClientMessage(JSON.stringify({ type: 'pair', code: 'A'.repeat(17) })),
    ).toBeUndefined();
  });

  it('returns undefined for a scan without tabId', () => {
    const scan = { type: 'scan', id: 's1', url: 'https://example.com/', interactive: false };
    expect(parseClientMessage(JSON.stringify(scan))).toBeUndefined();
  });

  it.each(['../x', 'a/b', 'a b', ''])('rejects scan id %j', (badId) => {
    const scan = { type: 'scan', id: badId, tabId: 1, url: 'https://e.com/', interactive: false };
    expect(parseClientMessage(JSON.stringify(scan))).toBeUndefined();
  });

  it('caps id and method lengths', () => {
    const scan = {
      type: 'scan',
      id: 'a'.repeat(65),
      tabId: 1,
      url: 'https://e.com/',
      interactive: false,
    };
    expect(parseClientMessage(JSON.stringify(scan))).toBeUndefined();
    const event = { type: 'cdp-event', tabId: 1, method: 'm'.repeat(129) };
    expect(parseClientMessage(JSON.stringify(event))).toBeUndefined();
  });
});

describe('server messages', () => {
  it.each(serverMessages)('round-trips $type', (message) => {
    expect(parseServerMessage(JSON.stringify(message))).toEqual(message);
  });

  it('returns undefined for bad JSON', () => {
    expect(parseServerMessage('')).toBeUndefined();
  });

  it('returns undefined for an unknown type', () => {
    expect(parseServerMessage(JSON.stringify({ type: 'hello' }))).toBeUndefined();
  });

  it('returns undefined for a scan-result with an invalid ScanResult', () => {
    const bad = { type: 'scan-result', id: 's1', result: { schemaVersion: 1 }, html: '' };
    expect(parseServerMessage(JSON.stringify(bad))).toBeUndefined();
  });
});
