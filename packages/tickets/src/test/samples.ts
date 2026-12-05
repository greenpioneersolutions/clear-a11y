import {
  createFinding,
  diffScans,
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  TicketsConfigSchema,
  type Finding,
  type FindingInput,
  type ScanResult,
  type TicketsConfigInput,
} from '@clear-a11y/core';
import type { FetchLike } from '../lib/http.js';

export const PAGE = 'https://shop.example.com/checkout';

export function finding(over: Partial<FindingInput> = {}): Finding {
  return createFinding({
    ruleId: 'keyboard/focus-not-visible',
    wcag: ['2.4.7'],
    tier: 'violation',
    confidence: 0.98,
    engine: 'engine-keyboard',
    page: { url: PAGE },
    target: { selector: '#pay', role: 'button', name: 'Pay now' },
    message: 'The focus indicator of "Pay now" is not visible. Keyboard users lose their place.',
    fix: 'Add a visible :focus-visible style.',
    evidence: {
      screenshot: 'artifacts/pay.png',
      focusPath: [
        { index: 0, selector: '#email', role: 'textbox', name: 'Email' },
        { index: 1, selector: '#pay', role: 'button', name: 'Pay now', backward: true },
      ],
      html: '<button id="pay" style="outline:none">Pay now</button>',
    },
    ...over,
  });
}

export function repoFinding(over: Partial<FindingInput> = {}): Finding {
  return createFinding({
    ruleId: 'repo/jsx-a11y/alt-text',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'repo-eslint',
    page: { url: 'repo:src/Hero.tsx', state: 'source', viewport: 'none' },
    target: { selector: 'img' },
    source: { file: 'src/Hero.tsx', line: 12, column: 7, component: 'Hero' },
    message: 'img elements must have an alt prop.',
    ...over,
  });
}

export function report(findings: Finding[], over: Partial<ScanResult> = {}): ScanResult {
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: '0.1.0' },
    startedAt: '2026-12-05T10:00:00.000Z',
    finishedAt: '2026-12-05T10:01:00.000Z',
    targets: [PAGE],
    pages: [{ url: PAGE, viewport: 'desktop', states: ['default'] }],
    findings,
    errors: [],
    summary: summarize(findings),
    ...over,
  };
}

export const diffOf = (before: ScanResult, after: ScanResult) => diffScans(before, after);

export const config = (over: TicketsConfigInput = {}) => TicketsConfigSchema.parse(over);

/** A recorded HTTP call. */
export interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

type Handler = (call: Call) => {
  status?: number;
  json?: unknown;
  text?: string;
  headers?: Record<string, string>;
};

/**
 * A fake `fetch`: routes are matched in order by method and a URL substring (or RegExp), and every
 * call is recorded. An unmatched call fails the test. No network.
 */
export function fakeFetch(routes: [method: string, match: string | RegExp, handler: Handler][]): {
  fetch: FetchLike;
  calls: Call[];
} {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    const headers = Object.fromEntries(
      Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]),
    );
    let body: unknown = init.body;
    if (typeof init.body === 'string') {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    const call: Call = { method: init.method ?? 'GET', url, headers, body };
    calls.push(call);
    const route = routes.find(
      ([m, match]) =>
        m === call.method && (typeof match === 'string' ? url.includes(match) : match.test(url)),
    );
    if (!route) throw new Error(`Unexpected request: ${call.method} ${url}`);
    const res = route[2](call);
    const payload = res.json !== undefined ? JSON.stringify(res.json) : (res.text ?? '');
    return new Response(res.status === 204 ? null : payload, {
      status: res.status ?? 200,
      headers: res.headers ?? {},
    });
  };
  return { fetch, calls };
}
