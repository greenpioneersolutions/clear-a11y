import {
  countRetestStatuses,
  createFinding,
  RUN_EVENT_MAX_BYTES,
  RUN_EVENT_MAX_FINDINGS,
  RUN_EVENT_MAX_PAGES,
  RUN_EVENT_MAX_UNCHECKED,
  RunEventSchema,
  RunEventV2Schema,
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  type Finding,
  type RetestItem,
  type ScanResult,
} from '@clear-a11y/core';
import { randomUUID } from 'node:crypto';
import { buildRunEvent } from './event.js';
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, randomUUID: vi.fn(actual.randomUUID) };
});

import { coveredPageKeys, hashPage } from './page-hash.js';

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
  source: 'cli' as const,
  scope: 'partial' as const,
  repo: 'acme/checkout-web',
  commit: '6d2a2441c0ffee6d2a2441c0ffee6d2a2441c0ff',
  runId: '0b9c6f0e-4a8e-4c1f-9d55-3f1e5c2a7b10',
};

describe('buildRunEvent', () => {
  it('reports counts by tier and SC, distinct pages and finding ids with rule and tier', () => {
    const event = buildRunEvent(result(findings), context);
    expect(event).toEqual({
      schemaVersion: 2,
      source: 'cli',
      coverage: { scope: 'partial' },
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

  it('never leaks planted strings when page hashes are on, only hashes', () => {
    const salted = result([
      leakyFinding(1, { page: { url: SECRETS.url, state: 'default', viewport: 'mobile' } }),
    ]);
    const event = buildRunEvent(salted, { ...context, pageHashSalt: 'org-salt-1' });
    expect(event.coverage.pages?.length).toBeGreaterThan(0);
    const json = JSON.stringify(event);
    const leaked = Object.entries(SECRETS).filter(([, secret]) =>
      [secret, ...secret.split(/[^A-Za-z0-9]+/).filter((w) => w.length >= 6)].some((s) =>
        json.toLowerCase().includes(s.toLowerCase()),
      ),
    );
    expect(leaked.map(([field]) => field)).toEqual([]);
    expect(json).not.toMatch(/https?:|example\.test|jane|secret|passport|#customer|shop\./i);
    for (const h of event.coverage.pages ?? []) expect(h).toMatch(/^[0-9a-f]{32}$/);
  });

  it('only ever writes the allowed keys', () => {
    const event = buildRunEvent(result(findings), context);
    expect(Object.keys(event).sort()).toEqual(
      [
        'counts',
        'coverage',
        'findings',
        'repo',
        'runId',
        'schemaVersion',
        'source',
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
    const event = buildRunEvent(result(many), { target: 'repo', source: 'cli', scope: 'partial' });
    expect(event.findings).toHaveLength(RUN_EVENT_MAX_FINDINGS);
    expect(event.truncated).toBe(true);
    expect(event.counts.total).toBe(RUN_EVENT_MAX_FINDINGS + 5);
    expect(event.target.type).toBe('repo');
    expect(event.runId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('copies source and scope, and v2 events validate', () => {
    const event = buildRunEvent(result(findings), { ...context, source: 'action', scope: 'full' });
    expect(event.schemaVersion).toBe(2);
    expect(event.source).toBe('action');
    expect(RunEventSchema.safeParse(event).success).toBe(true);
  });

  it('downgrades full to partial when any engine reported an error', () => {
    const withError = buildRunEvent(result(findings), { ...context, scope: 'full' });
    expect(withError.coverage.scope).toBe('partial');
    const clean = buildRunEvent({ ...result(findings), errors: [] }, { ...context, scope: 'full' });
    expect(clean.coverage.scope).toBe('full');
  });

  it('downgrades full to partial when an engine ran out of its time budget on a page', () => {
    const input = { ...result(findings), errors: [] };
    expect(buildRunEvent(input, { ...context, scope: 'full' }).coverage.scope).toBe('full');
    expect(
      buildRunEvent({ ...input, incompletePages: [] }, { ...context, scope: 'full' }).coverage
        .scope,
    ).toBe('full');
    const cut = {
      ...input,
      incompletePages: [
        {
          url: SECRETS.url,
          state: 'default',
          viewport: 'mobile',
          engine: 'engine-widgets',
          reason: 'time-budget' as const,
        },
      ],
    };
    const event = buildRunEvent(cut, { ...context, scope: 'full' });
    expect(event.coverage.scope).toBe('partial');
    // A record of work not done: no finding and no count changes.
    expect(event.counts.total).toBe(findings.length);
    expect(JSON.stringify(event)).not.toContain('engine-widgets');
  });

  it('downgrades full to partial when a page failed to load', () => {
    const input = result(findings);
    input.errors = [];
    expect(buildRunEvent(input, { ...context, scope: 'full' }).coverage.scope).toBe('full');
    input.pages = [
      ...input.pages,
      { url: 'https://down.test/', viewport: 'desktop', states: [], error: 'boom' },
    ];
    expect(buildRunEvent(input, { ...context, scope: 'full' }).coverage.scope).toBe('partial');
  });

  describe('page hashes', () => {
    const salt = 'org-salt-1';
    const onPage = (url: string, viewport: string, i: number) =>
      leakyFinding(i, { page: { url, state: 'default', viewport } });
    const cart = 'https://shop.example.test/cart';
    const scanned = () =>
      result([
        onPage(SECRETS.url, 'desktop', 1), // errored page: no index
        onPage(SECRETS.url, 'mobile', 2),
        onPage(cart, 'desktop', 3),
      ]);

    it('sends sorted hashes of the covered pages and indexes findings into them', () => {
      const input = scanned();
      const event = buildRunEvent(input, { ...context, pageHashSalt: salt });
      const expected = coveredPageKeys(input)
        .map((k) => hashPage(salt, k))
        .sort();
      expect(expected).toHaveLength(2);
      expect(event.coverage.pages).toEqual(expected);
      const [errored, mobile, cartFinding] = event.findings;
      expect(errored?.page).toBeUndefined();
      const mobileHash = hashPage(
        salt,
        coveredPageKeys(input).find((k) => k.startsWith('mobile'))!,
      );
      const cartHash = hashPage(
        salt,
        coveredPageKeys(input).find((k) => k.includes('/cart'))!,
      );
      expect(event.coverage.pages?.[mobile?.page ?? -1]).toBe(mobileHash);
      expect(event.coverage.pages?.[cartFinding?.page ?? -1]).toBe(cartHash);
      expect(RunEventSchema.safeParse(event).success).toBe(true);
    });

    it('leaves page views an engine ran out of time on out of the hashes (ADR 0026)', () => {
      const input = scanned();
      input.errors = [];
      input.incompletePages = [
        {
          url: cart,
          state: 'default',
          viewport: 'desktop',
          engine: 'engine-at',
          reason: 'time-budget',
        },
      ];
      const event = buildRunEvent(input, { ...context, scope: 'full', pageHashSalt: salt });
      expect(event.coverage.scope).toBe('partial');
      const keys = coveredPageKeys(input);
      expect(keys).toHaveLength(2);
      expect(keys.some((k) => k.includes('/cart'))).toBe(false);
      expect(event.coverage.pages).toEqual(keys.map((k) => hashPage(salt, k)).sort());
      const [desktop, mobile, cartFinding] = event.findings;
      expect(desktop?.page).toBeDefined();
      expect(mobile?.page).toBeDefined();
      expect(cartFinding?.page).toBeUndefined();
    });

    describe('cap entries: opt-in engines vs the rest (decision 46)', () => {
      const capOn = (engine: string, ruleId: string) => {
        const input = scanned();
        input.errors = [];
        input.incompletePages = [
          { url: cart, state: 'default', viewport: 'desktop', engine, reason: 'cap', ruleId },
        ];
        return {
          input,
          event: buildRunEvent(input, {
            ...context,
            scope: 'full',
            pageHashSalt: salt,
            optIn: ['ai', 'pdf'],
          }),
        };
      };
      const cartHash = (input: ScanResult) =>
        hashPage(
          salt,
          coveredPageKeys({ ...input, incompletePages: [] }).find((k) => k.includes('/cart'))!,
        );

      it('an ai-judges cap keeps the run full and the page hash, and drops ai from optIn', () => {
        const { input, event } = capOn('ai-judges', 'ai/alt-text');
        expect(event.coverage.scope).toBe('full');
        expect(event.coverage.pages).toHaveLength(3);
        expect(event.coverage.pages).toContain(cartHash(input));
        expect(event.findings[2]?.page).toBeDefined();
        expect(event.coverage.optIn).toEqual(['pdf']);
      });

      it('an engine-keyboard cap makes the run partial and drops the page hash', () => {
        const { input, event } = capOn('engine-keyboard', 'keyboard/focus-order-backward');
        expect(event.coverage.scope).toBe('partial');
        expect(event.coverage.pages).toHaveLength(2);
        expect(event.coverage.pages).not.toContain(cartHash(input));
        expect(event.findings[2]?.page).toBeUndefined();
        expect(event.coverage.optIn).toEqual(['ai', 'pdf']);
      });
    });

    describe('too-little-text: not a gap, but listed as unchecked (ADR 0026 Amendments 1 and 2)', () => {
      const LANG = 'at/page-language-mismatch';
      const short = (url: string, viewport = 'desktop', over: Record<string, unknown> = {}) => ({
        url,
        state: 'default',
        viewport,
        engine: 'engine-at',
        reason: 'too-little-text' as const,
        ruleId: LANG,
        ...over,
      });
      const shortCart = () => {
        const input = scanned();
        input.errors = [];
        input.incompletePages = [short(cart)];
        return input;
      };
      const hashOf = (input: ScanResult, part: string) =>
        hashPage(
          salt,
          coveredPageKeys(input).find((k) => k.includes(part))!,
        );

      it('keeps the run full and the page hash, and lists the rule on that page', () => {
        const input = shortCart();
        const event = buildRunEvent(input, { ...context, scope: 'full', pageHashSalt: salt });
        expect(event.coverage.scope).toBe('full');
        expect(event.coverage.pages).toHaveLength(3);
        expect(event.findings[2]?.page).toBeDefined();
        const cartIndex = event.coverage.pages?.indexOf(hashOf(input, '/cart'));
        expect(cartIndex).toBeGreaterThanOrEqual(0);
        expect(event.coverage.unchecked).toEqual([{ ruleId: LANG, page: cartIndex }]);
        expect(RunEventV2Schema.safeParse(event).success).toBe(true);
        // Still nothing from the page: no URL, engine name or reason.
        const json = JSON.stringify(event);
        expect(json).not.toContain('shop.example.test');
        expect(json).not.toContain('engine-at');
        expect(json).not.toContain('too-little-text');
      });

      it('without a salt, lists the rule once with no page', () => {
        const input = shortCart();
        input.incompletePages = [short(cart), short(SECRETS.url, 'mobile')];
        const event = buildRunEvent(input, { ...context, scope: 'full' });
        expect(event.coverage.scope).toBe('full');
        expect(event.coverage.pages).toBeUndefined();
        expect(event.coverage.unchecked).toEqual([{ ruleId: LANG }]);
      });

      it('lists each rule and page once, sorted, and only pages the run covered', () => {
        const input = scanned(); // the desktop page of SECRETS.url has an engine error
        input.incompletePages = [
          short(cart, 'desktop', { ruleId: 'at/z-rule' }),
          short(cart),
          short(SECRETS.url, 'mobile'),
          short(SECRETS.url, 'desktop'),
        ];
        const event = buildRunEvent(input, { ...context, scope: 'full', pageHashSalt: salt });
        expect(event.coverage.scope).toBe('partial'); // the engine error
        const cartIndex = event.coverage.pages?.indexOf(hashOf(input, '/cart')) as number;
        const mobileIndex = event.coverage.pages?.indexOf(hashOf(input, 'mobile')) as number;
        expect(event.coverage.unchecked).toEqual([
          { ruleId: LANG, page: Math.min(cartIndex, mobileIndex) },
          { ruleId: LANG, page: Math.max(cartIndex, mobileIndex) },
          { ruleId: 'at/z-rule', page: cartIndex },
        ]);
      });

      it('lists no page when the page hashes were dropped for size', () => {
        const input = shortCart();
        const longRule = `static/${'a'.repeat(100)}`;
        input.findings = Array.from({ length: RUN_EVENT_MAX_FINDINGS }, (_, i) =>
          leakyFinding(i, {
            ruleId: longRule,
            page: { url: cart, state: 'default', viewport: 'desktop' },
          }),
        );
        const event = buildRunEvent(input, { ...context, scope: 'full', pageHashSalt: salt });
        expect(event.coverage.pages).toBeUndefined();
        expect(event.coverage.unchecked).toEqual([{ ruleId: LANG }]);
        expect(JSON.stringify(event).length).toBeLessThanOrEqual(RUN_EVENT_MAX_BYTES);
      });

      it('sends no list when nothing was unchecked, so older servers still take the event', () => {
        const input = scanned();
        input.errors = [];
        const event = buildRunEvent(input, { ...context, scope: 'full', pageHashSalt: salt });
        expect(event.coverage).not.toHaveProperty('unchecked');
        // Gap entries and opt-in engines' entries are not listed.
        input.incompletePages = [
          {
            url: cart,
            state: 'default',
            viewport: 'desktop',
            engine: 'engine-at',
            reason: 'cap',
            ruleId: LANG,
          },
          short(cart, 'desktop', { engine: 'ai-judges', ruleId: 'ai/alt-text' }),
        ];
        expect(
          buildRunEvent(input, { ...context, scope: 'full', pageHashSalt: salt }).coverage,
        ).not.toHaveProperty('unchecked');
      });

      it('treats an entry without a rule id as a gap, as before Amendment 1', () => {
        const input = shortCart();
        input.incompletePages = [short(cart, 'desktop', { ruleId: undefined })];
        const event = buildRunEvent(input, { ...context, scope: 'full', pageHashSalt: salt });
        expect(event.coverage.scope).toBe('partial');
        expect(event.coverage.pages).toHaveLength(2);
        expect(event.findings[2]?.page).toBeUndefined();
        expect(event.coverage).not.toHaveProperty('unchecked');
      });

      it('over the cap, falls back to partial without those page hashes and sends no list', () => {
        const input = scanned();
        input.errors = [];
        input.pages = Array.from({ length: RUN_EVENT_MAX_UNCHECKED + 1 }, (_, i) => ({
          url: `https://shop.example.test/p${i}`,
          viewport: 'desktop',
          states: ['default'],
        }));
        input.incompletePages = input.pages.map((p) => short(p.url));
        // Too many page views to hash: one rule, no page, under the cap.
        const unhashed = buildRunEvent(input, { ...context, scope: 'full', pageHashSalt: salt });
        expect(unhashed.coverage.scope).toBe('full');
        expect(unhashed.coverage.pages).toBeUndefined();
        expect(unhashed.coverage.unchecked).toEqual([{ ruleId: LANG }]);
        // Hashable, but more rule and page pairs than the cap.
        input.pages = input.pages.slice(0, RUN_EVENT_MAX_PAGES);
        input.incompletePages = input.pages.flatMap((p) => [
          short(p.url),
          short(p.url, 'desktop', { ruleId: 'at/other-rule' }),
        ]);
        expect(input.incompletePages.length).toBeGreaterThan(RUN_EVENT_MAX_UNCHECKED);
        const capped = buildRunEvent(input, { ...context, scope: 'full', pageHashSalt: salt });
        expect(capped.coverage.scope).toBe('partial');
        expect(capped.coverage.pages).toBeUndefined();
        expect(capped.coverage).not.toHaveProperty('unchecked');
        expect(RunEventV2Schema.safeParse(capped).success).toBe(true);
        // Exactly at the cap: the list is sent and the run stays full.
        input.pages = input.pages.slice(0, RUN_EVENT_MAX_UNCHECKED / 2);
        input.incompletePages = input.pages.flatMap((p) => [
          short(p.url),
          short(p.url, 'desktop', { ruleId: 'at/other-rule' }),
        ]);
        const atCap = buildRunEvent(input, { ...context, scope: 'full', pageHashSalt: salt });
        expect(atCap.coverage.scope).toBe('full');
        expect(atCap.coverage.unchecked).toHaveLength(RUN_EVENT_MAX_UNCHECKED);
      });

      it('falls back to partial for a run without a salt that lists more rules than the cap', () => {
        const input = shortCart();
        input.incompletePages = Array.from({ length: RUN_EVENT_MAX_UNCHECKED + 1 }, (_, i) =>
          short(cart, 'desktop', { ruleId: `at/r${i}` }),
        );
        const event = buildRunEvent(input, { ...context, scope: 'full' });
        expect(event.coverage.scope).toBe('partial');
        expect(event.coverage).not.toHaveProperty('unchecked');
      });
    });

    it('sends no hashes and no page indexes without a salt', () => {
      const event = buildRunEvent(scanned(), context);
      expect(event.coverage.pages).toBeUndefined();
      expect(event.findings.every((f) => f.page === undefined)).toBe(true);
    });

    it('sends no hashes when more pages were covered than the cap', () => {
      const input = scanned();
      input.pages = Array.from({ length: RUN_EVENT_MAX_PAGES + 1 }, (_, i) => ({
        url: `https://shop.example.test/p${i}`,
        viewport: 'desktop',
        states: ['default'],
      }));
      input.errors = [];
      const event = buildRunEvent(input, { ...context, pageHashSalt: salt });
      expect(event.coverage.pages).toBeUndefined();
      expect(event.findings.every((f) => f.page === undefined)).toBe(true);
    });

    describe('size budget', () => {
      const longRule = `static/${'a'.repeat(100)}`;
      const manyOnCart = (n: number) =>
        Array.from({ length: n }, (_, i) =>
          leakyFinding(i, {
            ruleId: longRule,
            page: { url: cart, state: 'default', viewport: 'desktop' },
          }),
        );
      const size = (e: unknown) => JSON.stringify(e).length;

      it('drops the hashes first, with every finding kept', () => {
        // Built once: creating findings is the slow part, so each probe only slices.
        const all = manyOnCart(RUN_EVENT_MAX_FINDINGS);
        const salted = (n: number) =>
          buildRunEvent(result(all.slice(0, n)), { ...context, pageHashSalt: salt });
        // Bisect for the first finding count where the hashes no longer fit (size grows with n).
        let lo = 1; // hashes kept
        let hi = RUN_EVENT_MAX_FINDINGS; // hashes dropped
        expect(salted(lo).coverage.pages).toBeDefined();
        expect(salted(hi).coverage.pages).toBeUndefined();
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (salted(mid).coverage.pages) lo = mid;
          else hi = mid;
        }
        const n = hi;
        expect(n).toBeGreaterThan(1);
        expect(n).toBeLessThan(RUN_EVENT_MAX_FINDINGS);
        const dropped = salted(n);
        expect(dropped.coverage.pages).toBeUndefined();
        expect(dropped.findings).toHaveLength(n);
        expect(dropped.truncated).toBeUndefined();
        expect(dropped.findings.every((f) => f.page === undefined)).toBe(true);
        expect(size(dropped)).toBeLessThanOrEqual(RUN_EVENT_MAX_BYTES);
        // The one before it kept its hashes.
        expect(salted(n - 1).coverage.pages).toHaveLength(2);
      });

      it('then trims findings, keeping exact counts and a valid event under the budget', () => {
        const many = manyOnCart(RUN_EVENT_MAX_FINDINGS);
        const event = buildRunEvent(result(many), { ...context, pageHashSalt: salt });
        expect(event.coverage.pages).toBeUndefined();
        expect(event.truncated).toBe(true);
        expect(event.findings.length).toBeGreaterThan(0);
        expect(event.findings.length).toBeLessThan(RUN_EVENT_MAX_FINDINGS);
        expect(event.counts.total).toBe(RUN_EVENT_MAX_FINDINGS);
        expect(event.counts.byTier.violation).toBe(RUN_EVENT_MAX_FINDINGS);
        expect(size(event)).toBeLessThanOrEqual(RUN_EVENT_MAX_BYTES);
        expect(RunEventV2Schema.safeParse(event).success).toBe(true);
      });

      it('computes the run id once even when the event is assembled again', () => {
        const { runId: _runId, ...noRunId } = context;
        void _runId;
        vi.mocked(randomUUID).mockClear();
        const event = buildRunEvent(result(manyOnCart(RUN_EVENT_MAX_FINDINGS)), {
          ...noRunId,
          pageHashSalt: salt,
        });
        expect(event.truncated).toBe(true);
        expect(randomUUID).toHaveBeenCalledTimes(1);
        expect(event.runId).toMatch(/^[0-9a-f-]{36}$/);
      });
    });
  });

  describe('narrowed runs', () => {
    const clean = () => ({ ...result(findings), errors: [] });

    it.each(['pages', 'engines'] as const)(
      'forces partial for a run narrowed to %s',
      (narrowed) => {
        expect(buildRunEvent(clean(), { ...context, scope: 'full' }).coverage.scope).toBe('full');
        const event = buildRunEvent(clean(), { ...context, scope: 'full', narrowed });
        expect(event.coverage.scope).toBe('partial');
      },
    );

    it('sends no page hashes and no page indexes for an engine-narrowed run', () => {
      const input = {
        ...result([
          leakyFinding(1, { page: { url: SECRETS.url, state: 'default', viewport: 'mobile' } }),
        ]),
        errors: [],
      };
      const engines = buildRunEvent(input, {
        ...context,
        pageHashSalt: 'org-salt-1',
        narrowed: 'engines',
      });
      expect(engines.coverage.pages).toBeUndefined();
      expect(engines.findings.every((f) => f.page === undefined)).toBe(true);
      const pages = buildRunEvent(input, {
        ...context,
        pageHashSalt: 'org-salt-1',
        narrowed: 'pages',
      });
      expect(pages.coverage.pages?.length).toBeGreaterThan(0);
      expect(pages.findings[0]?.page).toBeDefined();
    });
  });

  it('sets coverage.optIn from the context, deduped in a fixed order, and leaves it out when unknown', () => {
    const optIn = (families: readonly ('ai' | 'pdf' | 'persona')[]) =>
      buildRunEvent(result(findings), { ...context, optIn: families }).coverage.optIn;
    expect(optIn(['ai'])).toEqual(['ai']);
    expect(optIn(['persona', 'ai', 'persona', 'pdf'])).toEqual(['ai', 'pdf', 'persona']);
    expect(optIn([])).toEqual([]);
    expect(buildRunEvent(result(findings), context).coverage).not.toHaveProperty('optIn');
    expect(
      RunEventV2Schema.safeParse(
        buildRunEvent(result(findings), { ...context, optIn: ['pdf', 'pdf', 'ai'] }),
      ).success,
    ).toBe(true);
  });

  it('drops the opt-in families the result marks incomplete from coverage.optIn', () => {
    const all = ['ai', 'pdf', 'persona'] as const;
    const optIn = (incompleteFamilies: ScanResult['incompleteFamilies']) =>
      buildRunEvent(
        { ...result(findings), ...(incompleteFamilies ? { incompleteFamilies } : {}) },
        { ...context, optIn: all },
      ).coverage.optIn;
    expect(optIn(undefined)).toEqual(['ai', 'pdf', 'persona']);
    expect(optIn(['pdf'])).toEqual(['ai', 'persona']);
    expect(optIn(['ai', 'persona'])).toEqual(['pdf']);
    expect(optIn(['ai', 'pdf', 'persona'])).toEqual([]);
  });

  it('drops the family of an opt-in engine that failed from coverage.optIn', () => {
    const failed = (engine: string) =>
      buildRunEvent(
        {
          ...result(findings),
          errors: [
            { url: SECRETS.url, state: 'default', viewport: 'desktop', engine, message: 'x' },
          ],
        },
        { ...context, optIn: ['ai', 'pdf', 'persona'] },
      ).coverage.optIn;
    expect(failed('engine-pdf')).toEqual(['ai', 'persona']);
    expect(failed('ai-judges')).toEqual(['pdf', 'persona']);
    expect(failed('ai-native-label-quality')).toEqual(['pdf', 'persona']);
    expect(failed('persona')).toEqual(['ai', 'pdf']);
    expect(failed('engine-visual')).toEqual(['ai', 'pdf', 'persona']);
  });

  it('never adds a family the context did not list, even when it is marked incomplete', () => {
    const event = buildRunEvent(
      { ...result(findings), incompleteFamilies: ['ai'] },
      { ...context, optIn: ['pdf'] },
    );
    expect(event.coverage.optIn).toEqual(['pdf']);
    expect(
      buildRunEvent({ ...result(findings), incompleteFamilies: ['ai'] }, context).coverage,
    ).not.toHaveProperty('optIn');
  });

  describe('retest block', () => {
    const item = (
      previous: Finding,
      status: 'resolved' | 'still-open' | 'resolved-differently',
    ): RetestItem => ({
      previous,
      status,
      locatedBy: 'selector',
      currentFindingIds: [],
      checks: [],
      note: 'n',
    });
    const [f1, f2, f3] = findings as [Finding, Finding, Finding];
    const retestResult = (): ScanResult => {
      const items = [
        item(f1, 'resolved'),
        item(f2, 'still-open'),
        item(f3, 'resolved-differently'),
      ];
      return {
        ...result([]),
        retest: {
          previous: {
            file: 'a.json',
            startedAt: '2026-12-01T00:00:00.000Z',
            tool: { name: 'clear-a11y', version: '0.1.0' },
            findings: 3,
          },
          counts: countRetestStatuses(items),
          items,
          newFindingIds: [],
        },
      };
    };

    it('fills missing statuses with 0 and lists fixed ids', () => {
      const r = retestResult();
      // A report written by an older version can carry a partial counts object.
      r.retest = {
        ...r.retest!,
        counts: { resolved: 1, 'resolved-differently': 1, 'still-open': 1 },
      } as unknown as ScanResult['retest'];
      const event = buildRunEvent(r, { ...context, source: 'retest' });
      expect(event.retest).toEqual({
        counts: {
          resolved: 1,
          'resolved-differently': 1,
          'still-open': 1,
          changed: 0,
          'element-removed': 0,
          'not-verifiable': 0,
        },
        fixed: [f1.id, f3.id],
      });
      expect(RunEventSchema.safeParse(event).success).toBe(true);
    });

    it('hashes odd ids and caps the list', () => {
      const r = retestResult();
      const items = Array.from({ length: 1005 }, (_, i) =>
        item({ ...f1, id: i === 0 ? 'Jane Doe /account' : `id-${i}` }, 'resolved'),
      );
      r.retest = { ...r.retest!, items };
      const event = buildRunEvent(r, { ...context, source: 'retest' });
      expect(event.retest?.fixed).toHaveLength(1000);
      expect(event.retest?.fixed[0]).toMatch(/^[0-9a-f]{14}$/);
    });

    it('has no retest block for a plain scan', () => {
      expect(buildRunEvent(result(findings), context).retest).toBeUndefined();
    });
  });

  it('copies review and fix blocks when given', () => {
    const review = { confirmed: 3, rejected: 1, skipped: 2, manual: 4 };
    const fix = { drafted: 5, kept: 3, dropped: 1, skipped: 1, error: 0 };
    const event = buildRunEvent(result(findings), { ...context, review, fix });
    expect(event.review).toEqual(review);
    expect(event.fix).toEqual(fix);
    expect(buildRunEvent(result(findings), context).review).toBeUndefined();
  });
});
