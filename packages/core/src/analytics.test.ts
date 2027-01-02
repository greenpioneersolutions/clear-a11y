import {
  normalizeRunEvent,
  OPT_IN_FAMILIES,
  familyOfEngine,
  optInFamilyOf,
  OptInFamilySchema,
  RunEventSchema,
  RunEventTargetTypeSchema,
  RunEventV2Schema,
  RUN_EVENT_MAX_PAGES,
  RUN_EVENT_MAX_UNCHECKED,
  type RunEvent,
  type RunEventV1,
} from './analytics.js';
import { resolveConfig } from './config.js';

const v1Event = (): RunEventV1 => ({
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
    expect(RunEventSchema.parse(v1Event())).toEqual(v1Event());
  });

  it('accepts every scan kind as the target type: url, repo and app', () => {
    for (const type of ['url', 'repo', 'app'] as const) {
      const withType = { ...v1Event(), target: { type, pages: 1 } };
      expect(RunEventSchema.parse(withType).target.type).toBe(type);
    }
    expect(RunEventTargetTypeSchema.options).toEqual(['url', 'repo', 'app']);
  });

  it('rejects an unknown target type', () => {
    expect(
      RunEventSchema.safeParse({ ...v1Event(), target: { type: 'desktop', pages: 1 } }).success,
    ).toBe(false);
    expect(RunEventTargetTypeSchema.safeParse('APP').success).toBe(false);
  });

  it('rejects extra fields anywhere, so a server never stores more than the schema allows', () => {
    expect(RunEventSchema.safeParse({ ...v1Event(), url: 'https://x.test/?q=1' }).success).toBe(
      false,
    );
    const withSelector = v1Event();
    (withSelector.findings[0] as Record<string, unknown>)['selector'] = '#hero';
    expect(RunEventSchema.safeParse(withSelector).success).toBe(false);
    const withUser = v1Event();
    (withUser.repo as Record<string, unknown>)['author'] = 'jane';
    expect(RunEventSchema.safeParse(withUser).success).toBe(false);
  });

  it('rejects free text in constrained fields', () => {
    const bad = v1Event();
    bad.findings[0] = {
      id: '1a2b3c4d5e6f70',
      tier: 'violation',
      ruleId: 'Image of <b>Jane Doe</b>',
    };
    expect(RunEventSchema.safeParse(bad).success).toBe(false);
    expect(
      RunEventSchema.safeParse({ ...v1Event(), repo: { name: 'https://github.com/acme/web' } })
        .success,
    ).toBe(false);
    expect(
      RunEventSchema.safeParse({
        ...v1Event(),
        counts: { ...v1Event().counts, bySc: { 'Page title': 1 } },
      }).success,
    ).toBe(false);
  });
});

const v2Event = (): RunEvent => ({
  ...v1Event(),
  schemaVersion: 2,
  source: 'action',
  coverage: { scope: 'partial', pages: ['0123456789abcdef0123456789abcdef'] },
  findings: [{ id: '1a2b3c4d5e6f70', ruleId: 'static/image-alt', tier: 'violation', page: 0 }],
});

describe('run event v2', () => {
  it('accepts v1 and v2 events', () => {
    expect(RunEventSchema.safeParse(v1Event()).success).toBe(true);
    expect(RunEventSchema.safeParse(v2Event()).success).toBe(true);
  });

  it('accepts retest, review and fix blocks', () => {
    const e = {
      ...v2Event(),
      retest: {
        counts: {
          resolved: 1,
          'resolved-differently': 0,
          'still-open': 2,
          changed: 0,
          'element-removed': 0,
          'not-verifiable': 0,
        },
        fixed: ['1a2b3c4d5e6f70'],
      },
      review: { confirmed: 3, rejected: 1, skipped: 0, manual: 2 },
      fix: { drafted: 2, kept: 1, dropped: 1, skipped: 0, error: 0 },
    };
    expect(RunEventV2Schema.safeParse(e).success).toBe(true);
  });

  it('accepts the extension and mcp sources without a new schema version (ADR 0031)', () => {
    for (const source of ['extension', 'mcp'] as const) {
      expect(RunEventSchema.safeParse({ ...v2Event(), source }).success).toBe(true);
    }
  });

  it('refuses unknown fields, unknown sources and non-hex page hashes', () => {
    expect(RunEventSchema.safeParse({ ...v2Event(), url: 'https://x' }).success).toBe(false);
    expect(RunEventSchema.safeParse({ ...v2Event(), source: 'browser-extension' }).success).toBe(
      false,
    );
    expect(
      RunEventSchema.safeParse({
        ...v2Event(),
        coverage: { scope: 'partial', pages: ['/checkout'] },
      }).success,
    ).toBe(false);
  });

  it('refuses a finding page index outside coverage.pages, or with no pages at all', () => {
    const bad = v2Event();
    bad.findings[0]!.page = 1;
    expect(RunEventSchema.safeParse(bad).success).toBe(false);
    expect(RunEventV2Schema.safeParse(bad).success).toBe(false);
    expect(RunEventSchema.safeParse({ ...v2Event(), coverage: { scope: 'full' } }).success).toBe(
      false,
    );
  });

  it('accepts coverage.optIn with known families, each at most once', () => {
    const withOptIn = (optIn: unknown) => ({
      ...v2Event(),
      coverage: { ...v2Event().coverage, optIn },
    });
    expect(RunEventSchema.safeParse(withOptIn([])).success).toBe(true);
    expect(RunEventSchema.safeParse(withOptIn(['ai'])).success).toBe(true);
    expect(RunEventSchema.safeParse(withOptIn(['ai', 'pdf', 'persona'])).success).toBe(true);
    expect(RunEventSchema.safeParse(withOptIn(['ai', 'ai'])).success).toBe(false);
    expect(RunEventSchema.safeParse(withOptIn(['voice'])).success).toBe(false);
    expect(RunEventSchema.safeParse(withOptIn(true)).success).toBe(false);
    expect(
      RunEventSchema.safeParse(withOptIn([...OPT_IN_FAMILIES, ...OPT_IN_FAMILIES])).success,
    ).toBe(false);
    // An unreleased draft's boolean `coverage.ai` is not part of the schema.
    expect(
      RunEventSchema.safeParse({ ...v2Event(), coverage: { ...v2Event().coverage, ai: true } })
        .success,
    ).toBe(false);
  });

  it('maps rule ids to their opt-in family', () => {
    expect(optInFamilyOf('ai/alt-text')).toBe('ai');
    expect(optInFamilyOf('pdf/untagged')).toBe('pdf');
    expect(optInFamilyOf('persona/task-blocked')).toBe('persona');
    expect(optInFamilyOf('static/image-alt')).toBeUndefined();
    expect(optInFamilyOf('keyboard/focus-order-backward')).toBeUndefined();
    expect(optInFamilyOf('ai')).toBeUndefined();
    expect(optInFamilyOf('/ai')).toBeUndefined();
    expect(optInFamilyOf('aim/x')).toBeUndefined();
  });

  it('maps the opt-in flash rule to flash, and no other visual rule', () => {
    expect(OPT_IN_FAMILIES).toContain('flash');
    // Appended: the stored order of the earlier families doesn't change.
    expect(OPT_IN_FAMILIES.indexOf('flash')).toBe(OPT_IN_FAMILIES.length - 1);
    expect(OptInFamilySchema.parse('flash')).toBe('flash');
    expect(optInFamilyOf('visual/flash-threshold')).toBe('flash');
    for (const rule of [
      'visual/contrast',
      'visual/reflow',
      'visual/flash',
      'visual/flash-threshold-x',
    ])
      expect(optInFamilyOf(rule)).toBeUndefined();
    expect(optInFamilyOf('toString')).toBeUndefined();
    // engine-visual is not an opt-in engine: its other findings and stops stay outside every family.
    expect(familyOfEngine('engine-visual')).toBeUndefined();
  });

  it('maps opt-in engine names to their family', () => {
    expect(familyOfEngine('engine-pdf')).toBe('pdf');
    expect(familyOfEngine('pdf')).toBe('pdf');
    expect(familyOfEngine('ai-judges')).toBe('ai');
    expect(familyOfEngine('ai-alt-text')).toBe('ai');
    expect(familyOfEngine('ai-native-label-quality')).toBe('ai');
    expect(familyOfEngine('persona')).toBe('persona');
    expect(familyOfEngine('persona-keyboard-only')).toBe('persona');
    for (const name of ['engine-static', 'engine-visual', 'engine-native', 'repo-runtime', 'e'])
      expect(familyOfEngine(name)).toBeUndefined();
  });

  it('caps coverage pages', () => {
    const pages = Array.from({ length: RUN_EVENT_MAX_PAGES + 1 }, (_, i) =>
      i.toString(16).padStart(32, '0'),
    );
    expect(
      RunEventSchema.safeParse({
        ...v2Event(),
        coverage: { scope: 'partial', pages },
        findings: [],
      }).success,
    ).toBe(false);
  });

  describe('coverage.unchecked (ADR 0026 Amendment 2)', () => {
    const withUnchecked = (unchecked: unknown) => ({
      ...v2Event(),
      coverage: { ...v2Event().coverage, unchecked },
    });

    it('accepts rules with and without a page index into coverage.pages', () => {
      expect(
        RunEventSchema.safeParse(
          withUnchecked([
            { ruleId: 'at/page-language-mismatch', page: 0 },
            { ruleId: 'at/page-language-mismatch' },
          ]),
        ).success,
      ).toBe(true);
      expect(RunEventV2Schema.safeParse(withUnchecked([])).success).toBe(true);
    });

    it('still accepts events without it, as older clients send them', () => {
      const e = v2Event();
      expect(e.coverage).not.toHaveProperty('unchecked');
      expect(RunEventSchema.safeParse(e).success).toBe(true);
      expect(RunEventV2Schema.safeParse(e).success).toBe(true);
      expect(normalizeRunEvent(v1Event()).coverage).not.toHaveProperty('unchecked');
    });

    it('refuses a page index outside coverage.pages, or with no pages at all', () => {
      expect(
        RunEventSchema.safeParse(withUnchecked([{ ruleId: 'at/page-language-mismatch', page: 1 }]))
          .success,
      ).toBe(false);
      expect(
        RunEventV2Schema.safeParse({
          ...v2Event(),
          coverage: { scope: 'full', unchecked: [{ ruleId: 'at/x', page: 0 }] },
          findings: [],
        }).success,
      ).toBe(false);
      expect(
        RunEventSchema.safeParse({
          ...v2Event(),
          coverage: { scope: 'full', unchecked: [{ ruleId: 'at/x' }] },
          findings: [],
        }).success,
      ).toBe(true);
    });

    it('refuses duplicates, free text, extra keys and bad indexes', () => {
      const bad: unknown[] = [
        [{ ruleId: 'at/x' }, { ruleId: 'at/x' }],
        [
          { ruleId: 'at/x', page: 0 },
          { ruleId: 'at/x', page: 0 },
        ],
        [{ ruleId: 'Page has too little text: https://shop.example.test/' }],
        [{ ruleId: 'at/x', url: 'https://shop.example.test/' }],
        [{ ruleId: 'at/x', page: -1 }],
        [{ ruleId: 'at/x', page: 0.5 }],
        [{ page: 0 }],
        { ruleId: 'at/x' },
      ];
      for (const unchecked of bad) {
        expect(RunEventSchema.safeParse(withUnchecked(unchecked)).success).toBe(false);
      }
      // The same rule on two pages, or with and without a page, is not a duplicate.
      const pages = ['0123456789abcdef0123456789abcdef', 'fedcba9876543210fedcba9876543210'];
      expect(
        RunEventSchema.safeParse({
          ...v2Event(),
          coverage: {
            scope: 'full',
            pages,
            unchecked: [
              { ruleId: 'at/x', page: 0 },
              { ruleId: 'at/x', page: 1 },
              { ruleId: 'at/x' },
            ],
          },
        }).success,
      ).toBe(true);
    });

    it('caps the list', () => {
      const ruleIds = (n: number) => Array.from({ length: n }, (_, i) => ({ ruleId: `at/r${i}` }));
      expect(
        RunEventSchema.safeParse(withUnchecked(ruleIds(RUN_EVENT_MAX_UNCHECKED))).success,
      ).toBe(true);
      expect(
        RunEventSchema.safeParse(withUnchecked(ruleIds(RUN_EVENT_MAX_UNCHECKED + 1))).success,
      ).toBe(false);
    });
  });

  it('upgrades a v1 event to a partial cli event and leaves v2 alone', () => {
    const up = normalizeRunEvent(v1Event());
    expect(up).toMatchObject({ schemaVersion: 2, source: 'cli', coverage: { scope: 'partial' } });
    expect(RunEventV2Schema.safeParse(up).success).toBe(true);
    const e = v2Event();
    expect(normalizeRunEvent(e)).toBe(e);
  });
});

describe('analytics config v2', () => {
  it('stays off and unchanged by default', () => {
    expect(resolveConfig().analytics).toEqual({ endpoint: '' });
  });

  it('accepts scope, pageHashes and a salt variable name', () => {
    const c = resolveConfig({
      analytics: { scope: 'full', pageHashes: true, pageHashSaltEnv: 'A11Y_SALT' },
    });
    expect(c.analytics).toMatchObject({
      scope: 'full',
      pageHashes: true,
      pageHashSaltEnv: 'A11Y_SALT',
    });
  });

  it('refuses pageHashes without a salt variable, and a salt value instead of a name', () => {
    expect(() => resolveConfig({ analytics: { pageHashes: true } })).toThrow(/pageHashSaltEnv/);
    expect(() =>
      resolveConfig({ analytics: { pageHashes: true, pageHashSaltEnv: 'not a name!' } }),
    ).toThrow();
  });
});
