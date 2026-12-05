import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { parseAllowlist } from '@clear-a11y/browser';
import { cronProblem } from './dto.js';
import { checkWebhookUrl, sendWebhook, signWebhook } from './webhook.js';

const lookup = async (host: string) =>
  host === 'hooks.public.test' ? ['93.184.216.34'] : ['127.0.0.1'];

describe('webhook sender', () => {
  let server: Server;
  let base: string;
  const received: { req: IncomingMessage; body: string }[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        received.push({ req, body });
        if (req.url === '/redirect') {
          res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' }).end();
        } else if (req.url === '/broken') res.writeHead(500).end();
        else res.writeHead(204).end();
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const policy = () => ({
    allowlist: parseAllowlist(base),
    lookup,
    secret: 'a-very-long-webhook-secret',
  });

  it('POSTs signed JSON to an allowlisted receiver', async () => {
    const result = await sendWebhook(`${base}/hook`, { hello: 'world' }, policy());
    expect(result).toMatchObject({ status: 'sent', statusCode: 204 });
    const last = received.at(-1)!;
    expect(last.req.method).toBe('POST');
    expect(last.req.headers['content-type']).toBe('application/json');
    expect(last.req.headers['x-clear-a11y-event']).toBe('schedule.new_violations');
    const ts = last.req.headers['x-clear-a11y-timestamp'] as string;
    expect(last.req.headers['x-clear-a11y-signature']).toBe(
      signWebhook('a-very-long-webhook-secret', ts, last.body),
    );
    expect(JSON.parse(last.body)).toEqual({ hello: 'world' });
  });

  it('does not sign without a secret', async () => {
    await sendWebhook(`${base}/hook`, {}, { allowlist: parseAllowlist(base), lookup });
    expect(received.at(-1)!.req.headers['x-clear-a11y-signature']).toBeUndefined();
  });

  it('never follows a redirect', async () => {
    const before = received.length;
    const result = await sendWebhook(`${base}/redirect`, {}, policy());
    expect(result).toMatchObject({ status: 'failed', statusCode: 302 });
    expect(result.error).toMatch(/redirect/);
    expect(received.length).toBe(before + 1);
  });

  it('reports a non-2xx answer as failed', async () => {
    expect(await sendWebhook(`${base}/broken`, {}, policy())).toMatchObject({
      status: 'failed',
      statusCode: 500,
      error: 'the webhook answered 500',
    });
  });

  it('refuses private hosts that are not in ALLOWED_WEBHOOKS, without connecting', async () => {
    const before = received.length;
    const result = await sendWebhook(`${base}/hook`, {}, { allowlist: [], lookup });
    expect(result.status).toBe('failed');
    expect(result.error).toMatch(/private/);
    expect(received.length).toBe(before);
    const check = await checkWebhookUrl('http://localhost:9/hook', { allowlist: [], lookup });
    expect(check).toMatchObject({ ok: false });
    expect(await checkWebhookUrl('https://hooks.public.test/x', { allowlist: [], lookup })).toEqual(
      { ok: true },
    );
  });

  it('refuses hosts outside a non-empty allowlist', async () => {
    const check = await checkWebhookUrl('https://hooks.public.test/x', {
      allowlist: parseAllowlist('https://hooks.slack.com'),
      lookup,
    });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.reason).toMatch(/ALLOWED_WEBHOOKS/);
  });
});

describe('cronProblem', () => {
  const now = new Date('2026-12-04T10:00:00Z');
  it('accepts schedules at or above the minimum interval', () => {
    expect(cronProblem('@daily', 15, now)).toBeUndefined();
    expect(cronProblem('*/15 * * * *', 15, now)).toBeUndefined();
    expect(cronProblem('0 9 * * MON-FRI', 15, now)).toBeUndefined();
  });
  it('explains what is wrong', () => {
    expect(cronProblem('*/10 * * * *', 15, now)).toMatch(/every 10 minute/);
    expect(cronProblem('0 0 30 2 *', 15, now)).toMatch(/never runs/);
    expect(cronProblem('61 * * * *', 15, now)).toMatch(/minute: 61 is outside 0-59/);
    expect(cronProblem('* * *', 15, now)).toMatch(/expected 5 fields/);
  });
});
