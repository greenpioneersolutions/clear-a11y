import { RunEventSchema, RunEventTargetTypeSchema, type RunEvent } from './analytics.js';
import { resolveConfig } from './config.js';

const event = (): RunEvent => ({
  schemaVersion: 1,
  runId: '0b9c6f0e-4a8e-4c1f-9d55-3f1e5c2a7b10',
  timestamp: '2026-12-04T10:00:00.000Z',
  tool: { name: 'clear-a11y', version: '0.1.0' },
  repo: { name: 'acme/checkout-web', commit: '6d2a244' },
  target: { type: 'url', pages: 2 },
  counts: {
    total: 1,
    byTier: { violation: 1, likely: 0, 'needs-review': 0 },
    bySc: { '1.1.1': 1 },
  },
  findings: [{ id: '1a2b3c4d5e6f70', ruleId: 'static/image-alt', tier: 'violation' }],
});

describe('analytics config', () => {
  it('is off by default', () => {
    expect(resolveConfig().analytics).toEqual({ endpoint: '' });
  });

  it('accepts an http(s) endpoint, a repo name and a token variable name', () => {
    const config = resolveConfig({
      analytics: {
        endpoint: 'https://a11y.internal.example.com/runs',
        repo: 'acme/checkout-web',
        tokenEnv: 'A11Y_ANALYTICS_TOKEN',
      },
    });
    expect(config.analytics.endpoint).toBe('https://a11y.internal.example.com/runs');
  });

  it('refuses other schemes, URL-like repo names and token values', () => {
    expect(() => resolveConfig({ analytics: { endpoint: 'file:///etc/passwd' } })).toThrow();
    expect(() =>
      resolveConfig({ analytics: { repo: 'https://user:pw@github.com/acme/web' } }),
    ).toThrow();
    expect(() => resolveConfig({ analytics: { tokenEnv: 'secret token value!' } })).toThrow();
  });
});

describe('RunEventSchema', () => {
  it('accepts a well-formed event', () => {
    expect(RunEventSchema.parse(event())).toEqual(event());
  });

  it('accepts every scan kind as the target type: url, repo and app', () => {
    for (const type of ['url', 'repo', 'app'] as const) {
      const withType = { ...event(), target: { type, pages: 1 } };
      expect(RunEventSchema.parse(withType).target.type).toBe(type);
    }
    expect(RunEventTargetTypeSchema.options).toEqual(['url', 'repo', 'app']);
  });

  it('rejects an unknown target type', () => {
    expect(
      RunEventSchema.safeParse({ ...event(), target: { type: 'desktop', pages: 1 } }).success,
    ).toBe(false);
    expect(RunEventTargetTypeSchema.safeParse('APP').success).toBe(false);
  });

  it('rejects extra fields anywhere, so a server never stores more than the schema allows', () => {
    expect(RunEventSchema.safeParse({ ...event(), url: 'https://x.test/?q=1' }).success).toBe(
      false,
    );
    const withSelector = event();
    (withSelector.findings[0] as Record<string, unknown>)['selector'] = '#hero';
    expect(RunEventSchema.safeParse(withSelector).success).toBe(false);
    const withUser = event();
    (withUser.repo as Record<string, unknown>)['author'] = 'jane';
    expect(RunEventSchema.safeParse(withUser).success).toBe(false);
  });

  it('rejects free text in constrained fields', () => {
    const bad = event();
    bad.findings[0] = {
      id: '1a2b3c4d5e6f70',
      tier: 'violation',
      ruleId: 'Image of <b>Jane Doe</b>',
    };
    expect(RunEventSchema.safeParse(bad).success).toBe(false);
    expect(
      RunEventSchema.safeParse({ ...event(), repo: { name: 'https://github.com/acme/web' } })
        .success,
    ).toBe(false);
    expect(
      RunEventSchema.safeParse({
        ...event(),
        counts: { ...event().counts, bySc: { 'Page title': 1 } },
      }).success,
    ).toBe(false);
  });
});
