import { createHmac } from 'node:crypto';
import { request as httpRequest, type RequestOptions } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import type { LookupFunction } from 'node:net';
import type { AllowRule, Lookup } from '@clear-a11y/browser';
import { vetTarget } from '@clear-a11y/browser';

export interface WebhookPolicy {
  /** `ALLOWED_WEBHOOKS`. Empty: any host that resolves only to public addresses. */
  allowlist: readonly AllowRule[];
  lookup: Lookup;
  /** Signs the body (HMAC-SHA256) when set. */
  secret?: string;
  timeoutMs?: number;
  userAgent?: string;
}

export interface WebhookResult {
  status: 'sent' | 'failed';
  at: string;
  /** HTTP status of the response. */
  statusCode?: number;
  error?: string;
}

/** Same SSRF rules as scan targets, with `ALLOWED_WEBHOOKS` in place of `ALLOWED_TARGETS`. */
export async function checkWebhookUrl(
  url: string,
  policy: Pick<WebhookPolicy, 'allowlist' | 'lookup'>,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const vetted = await vetTarget(url, policy);
  if (vetted.ok) return { ok: true };
  return { ok: false, reason: vetted.reason.replace('ALLOWED_TARGETS', 'ALLOWED_WEBHOOKS') };
}

/** `X-Clear-A11y-Signature` value: `sha256=` + HMAC of `<timestamp>.<body>`. */
export function signWebhook(secret: string, timestamp: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

/**
 * POSTs a JSON body to a webhook. The URL is checked against the SSRF rules right before sending,
 * and the connection goes to the address that was checked (a lookup that returns only vetted
 * addresses), so a DNS answer that changes in between can't redirect it. Redirects are not
 * followed. Never throws: the outcome is returned.
 */
export async function sendWebhook(
  url: string,
  payload: unknown,
  policy: WebhookPolicy,
): Promise<WebhookResult> {
  const at = new Date().toISOString();
  const vetted = await vetTarget(url, policy);
  if (!vetted.ok)
    return {
      status: 'failed',
      at,
      error: `webhook URL ${vetted.reason.replace('ALLOWED_TARGETS', 'ALLOWED_WEBHOOKS')}`,
    };
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'content-length': String(Buffer.byteLength(body)),
    'user-agent': policy.userAgent ?? 'clear-a11y-server',
    'x-clear-a11y-event': 'schedule.new_violations',
    'x-clear-a11y-timestamp': timestamp,
  };
  if (policy.secret)
    headers['x-clear-a11y-signature'] = signWebhook(policy.secret, timestamp, body);

  const { url: target, addresses } = vetted;
  // Allowlisted hosts resolve normally (private addresses are allowed there); everything else may
  // only connect to the public addresses vetTarget saw.
  const pinned: LookupFunction | undefined = addresses.length
    ? (_host, options, callback) => {
        const address = addresses[0] as string;
        const family = isIP(address);
        if ((options as { all?: boolean }).all) callback(null, [{ address, family }]);
        else callback(null, address, family);
      }
    : undefined;
  const options: RequestOptions = {
    method: 'POST',
    headers,
    timeout: policy.timeoutMs ?? 10_000,
    ...(pinned ? { lookup: pinned } : {}),
  };
  const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise<WebhookResult>((resolve) => {
    const req = send(target, options, (res) => {
      res.resume();
      const code = res.statusCode ?? 0;
      resolve(
        code >= 200 && code < 300
          ? { status: 'sent', at, statusCode: code }
          : {
              status: 'failed',
              at,
              statusCode: code,
              error:
                code >= 300 && code < 400
                  ? 'the webhook answered with a redirect, which is not followed'
                  : `the webhook answered ${code}`,
            },
      );
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', (err) => resolve({ status: 'failed', at, error: err.message }));
    req.end(body);
  });
}
