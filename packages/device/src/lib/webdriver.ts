/**
 * A tiny W3C WebDriver client: just what Clear A11Y needs to drive Appium over plain HTTP, with
 * no webdriverio dependency (ADR 0028). Every request carries a timeout. Errors read
 * "Appium: <error>: <message>".
 */

import { trimTrailingSlashes } from './platform.js';

export interface NewSessionResult {
  id: string;
  /** The capabilities the server matched (device name, udid, platform version, ...). */
  capabilities: Record<string, unknown>;
}

export interface WebDriverClient {
  /** The session created by `newSession`, if any. */
  readonly sessionId: string | undefined;
  /**
   * `POST /session` with `{ capabilities: { alwaysMatch, firstMatch: [{}] } }`. `timeoutMs`
   * overrides the client's timeout for this request (starting a session can take minutes).
   */
  newSession(
    capabilities: Record<string, unknown>,
    options?: { timeoutMs?: number },
  ): Promise<NewSessionResult>;
  /** `GET <baseUrl><path>`; resolves to the response's `value`. */
  get(path: string): Promise<unknown>;
  /** `POST <baseUrl><path>` with a JSON body (`{}` when none); resolves to `value`. */
  post(path: string, body?: unknown): Promise<unknown>;
  /** `DELETE <baseUrl><path>`; resolves to `value`. */
  delete(path: string): Promise<unknown>;
  /** `POST /session/:id/execute/sync` with `{ script, args: [args] }`, e.g. Appium `mobile:` commands. */
  execute(script: string, args?: Record<string, unknown>): Promise<unknown>;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `value` when it is a plain object, else an empty one. */
export function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function snippet(text: string): string {
  const t = text.trim();
  return t.length > 200 ? `${t.slice(0, 200)}…` : t;
}

/** Parses a response body; `undefined` when it is not JSON. Empty bodies are `null`. */
function parseBody(text: string): unknown {
  if (text.trim() === '') return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export function createWebDriverClient(
  baseUrl: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
): WebDriverClient {
  const base = trimTrailingSlashes(baseUrl);
  let sessionId: string | undefined;

  async function request(
    method: string,
    path: string,
    body?: unknown,
    limitMs = timeoutMs,
  ): Promise<unknown> {
    const init: RequestInit = { method };
    if (limitMs > 0) init.signal = AbortSignal.timeout(limitMs);
    if (body !== undefined) {
      init.headers = { 'content-type': 'application/json; charset=utf-8' };
      init.body = JSON.stringify(body);
    }
    const response = await fetchFn(`${base}${path}`, init);
    const text = await response.text();
    const parsed = parseBody(text);
    const value = isRecord(parsed) ? parsed['value'] : undefined;
    if (isRecord(value) && typeof value['error'] === 'string') {
      const rawMessage = value['message'];
      const message = typeof rawMessage === 'string' ? rawMessage : '';
      throw new Error(`Appium: ${String(value['error'])}: ${message}`);
    }
    if (!response.ok) {
      const detail = parsed === undefined ? snippet(text) : '';
      throw new Error(
        `Appium: HTTP ${response.status}: ${detail || response.statusText || 'request failed'}`,
      );
    }
    if (parsed === undefined) throw new Error(`Appium: invalid response: ${snippet(text)}`);
    // Legacy (JSON wire protocol) responses put the session id next to `value`.
    if (isRecord(parsed) && path === '/session' && method === 'POST') return parsed;
    return isRecord(parsed) ? value : null;
  }

  return {
    get sessionId() {
      return sessionId;
    },
    async newSession(capabilities, options) {
      const body = await request(
        'POST',
        '/session',
        { capabilities: { alwaysMatch: capabilities, firstMatch: [{}] } },
        options?.timeoutMs ?? timeoutMs,
      );
      const envelope = asRecord(body);
      const value = asRecord(envelope['value']);
      const rawLegacyId = envelope['sessionId'];
      const rawId = value['sessionId'];
      const legacyId = typeof rawLegacyId === 'string' ? rawLegacyId : undefined;
      const w3cId = typeof rawId === 'string' ? rawId : undefined;
      const id = w3cId ?? legacyId;
      if (!id) throw new Error('Appium: session not created: the response had no session id');
      sessionId = id;
      // W3C nests capabilities under value.capabilities; legacy servers return them as value.
      let matched: Record<string, unknown> = {};
      if (isRecord(value['capabilities'])) matched = asRecord(value['capabilities']);
      else if (w3cId === undefined) matched = value;
      return { id, capabilities: matched };
    },
    get: (path) => request('GET', path),
    post: (path, body) => request('POST', path, body ?? {}),
    delete: (path) => request('DELETE', path),
    async execute(script, args = {}) {
      if (!sessionId) throw new Error('Appium: no session: call newSession first');
      return request('POST', `/session/${sessionId}/execute/sync`, { script, args: [args] });
    },
  };
}
