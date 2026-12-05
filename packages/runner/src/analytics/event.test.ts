import {
  createFinding,
  RUN_EVENT_MAX_FINDINGS,
  RunEventSchema,
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  type Finding,
  type ScanResult,
} from '@clear-a11y/core';
import { buildRunEvent } from './event.js';

/** Distinctive strings planted in every page-derived field. None may appear in the event. */
const SECRETS = {
  url: 'https://shop.example.test/account?session=SECRET-SESSION-42&email=jane%40example.test',
  title: 'Order history for Jane Q. Customer',
  selector: '#customer-jane-doe-address',
  name: 'Jane Doe, 12 Private Lane',
  message: 'Image of PRIVATE-CONTRACT-TEXT has no alternative.',
  html: '<img src="/u/jane-doe/passport.png">',
  screenshot: 'data:image/png;base64,UEFTU1BPUlQ=',
  axTree: 'img "PASSPORT SCAN"',
  announcement: 'Welcome back, Jane',
  source: '/Users/jane.doe/work/storefront/src/Account.tsx',
  component: 'JaneDoeAccountPanel',
  fix: 'Describe SECRET-PRODUCT-X in alt text.',
  question: 'Is SECRET-PRODUCT-X decorative?',
  error: 'Timed out loading https://intranet.example.test/payroll',
  engineData: 'payroll-row-ssn-123-45-6789',
};

function leakyFinding(i: number, overrides: Partial<Parameters<typeof createFinding>[0]> = {}) {
  return createFinding({
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 1,
    engine: 'engine-static',
    page: { url: SECRETS.url, state: `menu-open-${SECRETS.name}`, viewport: 'desktop' },
    target: { selector: `${SECRETS.selector}-${i}`, role: 'img', name: SECRETS.name },
    evidence: {
      html: SECRETS.html,
      screenshot: SECRETS.screenshot,
      axTree: SECRETS.axTree,
      announcement: SECRETS.announcement,
      focusPath: [{ index: 0, selector: SECRETS.selector, name: SECRETS.name }],
      data: { row: SECRETS.engineData },
    },
    source: { file: SECRETS.source, line: 12, component: SECRETS.component },
    message: SECRETS.message,
    fix: SECRETS.fix,
    question: SECRETS.question,
    ...overrides,
  });
}

function result(findings: Finding[]): ScanResult {
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: '0.1.0' },
    startedAt: '2026-12-04T10:00:00.000Z',
    finishedAt: '2026-12-04T10:00:05.000Z',
    targets: [SECRETS.url],
    pages: [
      { url: SECRETS.url, viewport: 'desktop', states: ['default'], title: SECRETS.title },
      { url: SECRETS.url, viewport: 'mobile', states: ['default'], title: SECRETS.title },
      { url: 'https://shop.example.test/cart', viewport: 'desktop', states: ['default'] },
    ],
    findings,
    errors: [
      {
        url: SECRETS.url,
        state: 'default',
        viewport: 'desktop',
        engine: 'engine-visual',
        message: SECRETS.error,
      },
    ],
    summary: summarize(findings),
  };
}

const findings = [
  leakyFinding(1),
  leakyFinding(2, { ruleId: 'visual/contrast', wcag: ['1.4.3'], tier: 'likely' }),
  leakyFinding(3, {
    ruleId: 'keyboard/focus-order-backward',
    wcag: ['2.4.3', '1.3.2'],
    tier: 'needs-review',
  }),
];
const context = {
  target: 'url' as const,
  repo: 'acme/checkout-web',
  commit: '6d2a2441c0ffee6d2a2441c0ffee6d2a2441c0ff',
  runId: '0b9c6f0e-4a8e-4c1f-9d55-3f1e5c2a7b10',
};

describe('buildRunEvent', () => {
  it('reports counts by tier and SC, distinct pages and finding ids with rule and tier', () => {
    const event = buildRunEvent(result(findings), context);
    expect(event).toEqual({
      schemaVersion: 1,
      runId: context.runId,
      timestamp: '2026-12-04T10:00:05.000Z',
      tool: { name: 'clear-a11y', version: '0.1.0' },
      repo: { name: 'acme/checkout-web', commit: context.commit },
      target: { type: 'url', pages: 2 },
      counts: {
        total: 3,
        byTier: { violation: 1, likely: 1, 'needs-review': 1 },
        bySc: { '1.1.1': 1, '1.4.3': 1, '2.4.3': 1, '1.3.2': 1 },
      },
      findings: findings.map((f) => ({ id: f.id, ruleId: f.ruleId, tier: f.tier })),
    });
    expect(RunEventSchema.safeParse(event).success).toBe(true);
  });

  it('never includes page content, selectors, URLs, evidence, source paths or user names', () => {
    const json = JSON.stringify(buildRunEvent(result(findings), context));
    const leaked = Object.entries(SECRETS).filter(([, secret]) =>
      // Check distinctive fragments too, so a partial copy (e.g. a URL without its query) fails.
      [secret, ...secret.split(/[^A-Za-z0-9]+/).filter((w) => w.length >= 6)].some((s) =>
        json.toLowerCase().includes(s.toLowerCase()),
      ),
    );
    expect(leaked.map(([field]) => field)).toEqual([]);
    expect(json).not.toMatch(/https?:|example\.test|jane|secret|passport|#customer/i);
  });

  it('only ever writes the allowed keys', () => {
    const event = buildRunEvent(result(findings), context);
    expect(Object.keys(event).sort()).toEqual(
      [
        'counts',
        'findings',
        'repo',
        'runId',
        'schemaVersion',
        'target',
        'timestamp',
        'tool',
      ].sort(),
    );
    for (const f of event.findings) expect(Object.keys(f).sort()).toEqual(['id', 'ruleId', 'tier']);
  });

  it('drops a repo name or commit that is not a plain name or hash', () => {
    const event = buildRunEvent(result(findings), {
      ...context,
      repo: 'https://jane:token@github.com/acme/web',
      commit: 'not a hash',
    });
    expect(event.repo).toBeUndefined();
    expect(JSON.stringify(event)).not.toMatch(/jane|token/);
  });

  it('hashes non-standard finding ids so they cannot carry text', () => {
    const odd = { ...leakyFinding(9), id: 'Jane Doe /account page' };
    const event = buildRunEvent(result([odd]), context);
    expect(event.findings[0]?.id).toMatch(/^[0-9a-f]{14}$/);
  });

  it('caps the finding list but keeps exact counts', () => {
    const many = Array.from({ length: RUN_EVENT_MAX_FINDINGS + 5 }, (_, i) => leakyFinding(i));
    const event = buildRunEvent(result(many), { target: 'repo' });
    expect(event.findings).toHaveLength(RUN_EVENT_MAX_FINDINGS);
    expect(event.truncated).toBe(true);
    expect(event.counts.total).toBe(RUN_EVENT_MAX_FINDINGS + 5);
    expect(event.target.type).toBe('repo');
    expect(event.runId).toMatch(/^[0-9a-f-]{36}$/);
  });
});
