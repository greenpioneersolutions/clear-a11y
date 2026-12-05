import { createServer, request, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { decideEgress, startEgressGuard, type EgressGuard } from './guard.js';
import { parseAllowlist } from './ssrf.js';

const lookup = async (host: string) => {
  if (host === 'public.test') return ['93.184.216.34'];
  if (host === 'rebind.test') return ['93.184.216.34', '10.0.0.5'];
  if (host === 'internal.test') return ['10.1.2.3'];
  throw new Error('ENOTFOUND');
};

describe('decideEgress', () => {
  const policy = { allowlist: parseAllowlist('http://127.0.0.1:8080,https://*.corp.test'), lookup };

  it('allows public addresses and pins the connection to the address it checked', async () => {
    expect(await decideEgress('public.test', '443', undefined, policy)).toEqual({
      ok: true,
      address: '93.184.216.34',
    });
    expect(await decideEgress('93.184.216.34', '80', 'http:', policy)).toMatchObject({ ok: true });
  });

  it('refuses private, loopback, metadata and mixed answers unless the origin is listed', async () => {
    for (const host of [
      '10.0.0.1',
      '127.0.0.1',
      '169.254.169.254',
      '[::1]',
      'internal.test',
      'rebind.test',
    ])
      expect(await decideEgress(host, '80', 'http:', policy)).toMatchObject({ ok: false });
    const r = await decideEgress('internal.test', '80', 'http:', policy);
    expect(r.ok === false && r.reason).toMatch(
      /private or reserved address \(10\.1\.2\.3\).*ALLOWED_TARGETS/,
    );
  });

  it('lets listed origins use private addresses, matching port and scheme', async () => {
    expect(await decideEgress('127.0.0.1', '8080', 'http:', policy)).toMatchObject({ ok: true });
    expect(await decideEgress('127.0.0.1', '8081', 'http:', policy)).toMatchObject({ ok: false });
    expect(await decideEgress('127.0.0.1', '8080', 'https:', policy)).toMatchObject({ ok: false });
    // CONNECT tunnels don't say which scheme: any listed scheme on that port matches.
    expect(await decideEgress('127.0.0.1', '8080', undefined, policy)).toMatchObject({ ok: true });
    const wild = { ...policy, lookup: async () => ['10.9.9.9'] };
    expect(await decideEgress('app.corp.test', '443', undefined, wild)).toMatchObject({ ok: true });
    expect(await decideEgress('corp.test', '443', undefined, wild)).toMatchObject({ ok: false });
  });

  it('refuses names that do not resolve and malformed ports', async () => {
    expect(await decideEgress('nowhere.test', '80', 'http:', policy)).toMatchObject({ ok: false });
    expect(await decideEgress('public.test', '99999x', 'http:', policy)).toMatchObject({
      ok: false,
    });
  });
});

describe('startEgressGuard', () => {
  let allowed: Server;
  let internal: Server;
  let allowedPort: number;
  let internalPort: number;
  let internalHits = 0;
  let guard: EgressGuard;
  const blocked: string[] = [];

  const listen = async (s: Server) => {
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    return (s.address() as AddressInfo).port;
  };

  beforeAll(async () => {
    // Echoes what arrived as plain text, so the test can check host and path survived the proxy.
    allowed = createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`allowed ${req.headers.host} ${req.url}`);
    });
    internal = createServer((_req, res) => {
      internalHits++;
      res.end('secret');
    });
    allowedPort = await listen(allowed);
    internalPort = await listen(internal);
    guard = await startEgressGuard({
      allowlist: parseAllowlist(`http://127.0.0.1:${allowedPort}`),
      onBlock: (b) => blocked.push(b.target),
    });
  });
  afterAll(async () => {
    await guard.close();
    await new Promise((r) => allowed.close(r));
    await new Promise((r) => internal.close(r));
  });

  const viaProxy = (target: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const proxy = new URL(guard.url);
      const req = request(
        {
          host: proxy.hostname,
          port: proxy.port,
          method: 'GET',
          path: target,
          headers: { host: new URL(target).host },
        },
        (res) => {
          let body = '';
          res.on('data', (c: Buffer) => (body += c.toString()));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        },
      );
      req.on('error', reject);
      req.end();
    });

  const tunnel = (authority: string) =>
    new Promise<string>((resolve, reject) => {
      const proxy = new URL(guard.url);
      const socket = connect(Number(proxy.port), proxy.hostname, () => {
        socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`);
      });
      let data = '';
      let sent = false;
      socket.on('data', (c: Buffer) => {
        data += c.toString();
        if (!sent && data.startsWith('HTTP/1.1 200')) {
          sent = true;
          data = '';
          socket.write(`GET /through HTTP/1.1\r\nHost: ${authority}\r\nConnection: close\r\n\r\n`);
        }
      });
      socket.on('end', () => resolve(data));
      socket.on('error', reject);
    });

  it('forwards plain HTTP to listed origins', async () => {
    const res = await viaProxy(`http://127.0.0.1:${allowedPort}/page?x=1`);
    expect(res).toEqual({ status: 200, body: `allowed 127.0.0.1:${allowedPort} /page?x=1` });
  });

  it('refuses plain HTTP to unlisted private addresses without connecting', async () => {
    const res = await viaProxy(`http://127.0.0.1:${internalPort}/admin`);
    expect(res.status).toBe(403);
    expect(internalHits).toBe(0);
    expect(blocked).toContain(`http://127.0.0.1:${internalPort}/admin`);
  });

  it('tunnels CONNECT to listed origins and refuses it elsewhere', async () => {
    expect(await tunnel(`127.0.0.1:${allowedPort}`)).toContain(
      `allowed 127.0.0.1:${allowedPort} /through`,
    );
    expect(await tunnel(`127.0.0.1:${internalPort}`)).toMatch(/^HTTP\/1\.1 403/);
    expect(internalHits).toBe(0);
    expect(guard.blocked.map((b) => b.target)).toContain(`127.0.0.1:${internalPort}`);
  });
});
