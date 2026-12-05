import { createServer, request as httpRequest, type IncomingMessage, type Server } from 'node:http';
import { connect, isIP, type AddressInfo, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { isNonPublicAddress, systemLookup, type AllowRule, type Lookup } from './ssrf.js';

/** What the guard lets the browser reach: listed origins (any address), else public addresses. */
export interface EgressPolicy {
  /** `ALLOWED_TARGETS` rules. A listed host may resolve to a private address. */
  allowlist: readonly AllowRule[];
  lookup?: Lookup;
}

export interface EgressOptions extends EgressPolicy {
  /** Called for every refused connection (a redirect hop, a sub-resource, a frame, a socket). */
  onBlock?: (blocked: BlockedRequest) => void;
}

export interface BlockedRequest {
  /** `host:port` for HTTPS and WebSocket tunnels, the full URL for plain HTTP. */
  target: string;
  reason: string;
  at: string;
}

export type EgressDecision = { ok: true; address: string } | { ok: false; reason: string };

const bare = (host: string) => host.replace(/^\[|\]$/g, '').toLowerCase();

function listed(
  host: string,
  port: string,
  protocol: 'http:' | 'https:' | undefined,
  rules: readonly AllowRule[],
) {
  return rules.some(
    (r) =>
      r.port === port &&
      (protocol === undefined || r.protocol === protocol) &&
      (r.wildcard ? host.endsWith(r.host) && host.length > r.host.length : host === r.host),
  );
}

/**
 * Decides whether the browser may connect to `host:port`, and to which address. Listed origins
 * may use any address; everything else must resolve only to public addresses. The caller connects
 * to the returned address, so a DNS answer that changes later can't redirect the connection.
 * `protocol` is unknown for CONNECT tunnels (HTTPS or WebSocket), so any listed scheme matches.
 */
export async function decideEgress(
  host: string,
  port: string,
  protocol: 'http:' | 'https:' | undefined,
  policy: EgressPolicy,
): Promise<EgressDecision> {
  const h = bare(host);
  if (!h || !/^\d{1,5}$/.test(port)) return { ok: false, reason: 'malformed destination' };
  let addresses: string[];
  try {
    addresses = isIP(h) ? [h] : await (policy.lookup ?? systemLookup)(h);
  } catch {
    return { ok: false, reason: `${h} does not resolve` };
  }
  if (!addresses.length) return { ok: false, reason: `${h} does not resolve` };
  if (listed(h, port, protocol, policy.allowlist))
    return { ok: true, address: addresses[0] as string };
  const blocked = addresses.find(isNonPublicAddress);
  if (blocked)
    return {
      ok: false,
      reason: `${h.includes(':') ? `[${h}]` : h}:${port} resolves to a private or reserved address (${blocked}); list its origin in ALLOWED_TARGETS to allow it`,
    };
  return { ok: true, address: addresses[0] as string };
}

export interface EgressGuard {
  /** Proxy URL for the browser, e.g. `http://127.0.0.1:53111`. */
  url: string;
  /** Connections refused so far (most recent last, at most 200). */
  blocked: BlockedRequest[];
  close(): Promise<void>;
}

// Hop-by-hop headers (RFC 9110 7.6.1) and the proxy's own: never forwarded.
const HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'proxy-authorization',
  'proxy-authenticate',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function splitHostPort(authority: string): { host: string; port: string } | undefined {
  const m = /^(\[[^\]]+\]|[^:]+):(\d{1,5})$/.exec(authority);
  return m ? { host: m[1] as string, port: m[2] as string } : undefined;
}

/**
 * A forwarding proxy on 127.0.0.1 that the scan browser sends every request through (HTTP in
 * absolute form, HTTPS and WebSockets as CONNECT tunnels). It resolves each destination itself,
 * applies `decideEgress` to every request, including each redirect hop, sub-resource, frame and
 * socket, and connects to the address it checked. Refused requests get `403` and go to `onBlock`.
 */
export async function startEgressGuard(options: EgressOptions): Promise<EgressGuard> {
  const blocked: BlockedRequest[] = [];
  const sockets = new Set<Socket | Duplex>();
  const block = (target: string, reason: string) => {
    const entry = { target, reason, at: new Date().toISOString() };
    blocked.push(entry);
    if (blocked.length > 200) blocked.shift();
    options.onBlock?.(entry);
  };
  const track = <T extends Socket | Duplex>(s: T): T => {
    sockets.add(s);
    s.once('close', () => sockets.delete(s));
    return s;
  };

  const server: Server = createServer(async (req: IncomingMessage, res) => {
    let url: URL;
    try {
      url = new URL(req.url ?? '');
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (url.protocol !== 'http:') {
      res.writeHead(400).end();
      return;
    }
    const port = url.port || '80';
    const decision = await decideEgress(url.hostname, port, 'http:', options);
    if (!decision.ok) {
      block(`${url.origin}${url.pathname}`, decision.reason);
      res
        .writeHead(403, { 'content-type': 'text/plain' })
        .end('Blocked by the Clear A11Y egress guard.');
      return;
    }
    const headers: Record<string, string | string[]> = {};
    for (const [name, value] of Object.entries(req.headers))
      if (value !== undefined && !HOP.has(name)) headers[name] = value;
    headers['host'] = url.host;
    const upstream = httpRequest(
      {
        host: decision.address,
        port: Number(port),
        method: req.method,
        path: `${url.pathname}${url.search}`,
        headers,
        setHost: false,
      },
      (up) => {
        const out: Record<string, string | string[]> = {};
        for (const [name, value] of Object.entries(up.headers))
          if (value !== undefined && !HOP.has(name)) out[name] = value;
        res.writeHead(up.statusCode ?? 502, up.statusMessage, out);
        up.pipe(res);
      },
    );
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502).end();
      else res.destroy();
    });
    req.pipe(upstream);
  });

  server.on('connect', async (req: IncomingMessage, client: Duplex, head: Buffer) => {
    track(client);
    client.on('error', () => client.destroy());
    const dest = splitHostPort(req.url ?? '');
    if (!dest) {
      client.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    const decision = await decideEgress(dest.host, dest.port, undefined, options);
    if (!decision.ok) {
      block(`${bare(dest.host)}:${dest.port}`, decision.reason);
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const upstream = track(connect(Number(dest.port), decision.address));
    upstream.once('connect', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on('error', () => {
      if (client.writable) client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      client.destroy();
    });
    client.once('close', () => upstream.destroy());
  });
  server.on('connection', (s) => track(s));

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    blocked,
    async close() {
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
