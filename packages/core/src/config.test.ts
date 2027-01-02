import { ConfigSchema, flowOriginProblem, resolveConfig } from './config.js';
import { layerOf } from './rule.js';

describe('config', () => {
  it('defaults to no AI provider and all deterministic engines on, except opt-in PDF and OCR checks', () => {
    const c = resolveConfig();
    expect(c.ai.provider).toBe('none');
    expect(c.at.guidepup).toBe(false);
    expect(c.at.virtualScreenReader).toBe(true);
    expect(c.engines).toEqual({
      static: true,
      states: true,
      keyboard: true,
      visual: true,
      at: true,
      widgets: true,
      voice: true,
      pdf: false,
      ocr: false,
    });
    expect(c.pdf).toEqual({
      sameOrigin: true,
      maxDocuments: 20,
      maxBytes: 25_000_000,
      timeoutMs: 120_000,
    });
    expect(c.viewports[0]).toEqual({ name: 'desktop', width: 1280, height: 800 });
    expect(c.failOn).toBe('violation');
    expect(c.crawl.enabled).toBe(false);
  });

  it('defaults native app scans to text size 200%, rotation and the iOS audit, with keyboard, screen reader and exploring off', () => {
    const c = resolveConfig();
    expect(c.native).toEqual({
      appiumUrl: 'http://127.0.0.1:4723',
      screens: [],
      fontScales: [2],
      orientation: true,
      keyboard: false,
      maxTabStops: 60,
      audit: true,
      screenReader: false,
      explore: { enabled: false, maxScreens: 10, maxTaps: 30 },
      timeoutMs: 120_000,
    });
  });

  it('scans in the light colour scheme only by default, and takes dark as an extra pass (#504)', () => {
    expect(resolveConfig().colorSchemes).toEqual(['light']);
    expect(resolveConfig({ colorSchemes: ['light', 'dark'] }).colorSchemes).toEqual([
      'light',
      'dark',
    ]);
    // Every scan runs in light; dark alone, an empty list or an unknown scheme is refused.
    const darkOnly = ConfigSchema.safeParse({ colorSchemes: ['dark'] });
    expect(darkOnly.success).toBe(false);
    expect(darkOnly.error?.issues.map((i) => [i.path, i.message])).toEqual([
      [
        ['colorSchemes'],
        'must include "light": every scan runs in the light scheme, and "dark" adds a second pass',
      ],
    ]);
    expect(() => resolveConfig({ colorSchemes: [] })).toThrow();
    expect(() => resolveConfig({ colorSchemes: ['light', 'sepia' as never] })).toThrow();
  });

  it('rejects native font scales at or below 1 and unknown platforms', () => {
    expect(() => resolveConfig({ native: { fontScales: [1] } })).toThrow();
    expect(() => resolveConfig({ native: { platform: 'windows' as never } })).toThrow();
  });

  it('maps the native engine to the native layer', () => {
    expect(layerOf('engine-native')).toBe('native');
  });

  it('merges partial input', () => {
    const c = resolveConfig({ engines: { visual: false }, ai: { provider: 'mock' } });
    expect(c.engines.visual).toBe(false);
    expect(c.engines.keyboard).toBe(true);
    expect(c.ai.provider).toBe('mock');
  });

  it('accepts the cli provider with a tool', () => {
    const c = resolveConfig({ ai: { provider: 'cli', cli: 'copilot' } });
    expect(c.ai.provider).toBe('cli');
    expect(c.ai.cli).toBe('copilot');
  });

  it('rejects unknown providers', () => {
    expect(() => resolveConfig({ ai: { provider: 'claude-subscription' as never } })).toThrow();
  });
});

describe('layerOf', () => {
  it('maps engine names to layers', () => {
    expect(layerOf('engine-keyboard')).toBe('keyboard');
    expect(layerOf('ai-alt-text')).toBe('ai');
    expect(layerOf('persona-keyboard')).toBe('persona');
    expect(layerOf('repo-eslint')).toBe('repo');
  });
});

describe('per-engine sections', () => {
  it('keeps engine-specific options for engines to validate', () => {
    const c = resolveConfig({
      visual: { reflowWidth: 320 },
      at: { guidepup: false, liveRegionWaitMs: 500 },
    });
    expect(c.visual).toEqual({ reflowWidth: 320 });
    expect(c.keyboard).toEqual({});
    expect(c.at).toEqual({ guidepup: false, virtualScreenReader: true, liveRegionWaitMs: 500 });
  });
});

describe('RuleMetaSchema', () => {
  it('accepts single and multi-segment rule ids', async () => {
    const { RuleMetaSchema } = await import('./rule.js');
    const base = {
      engine: 'e',
      wcag: ['1.1.1'],
      tier: 'likely',
      title: 't',
      description: 'd',
      fix: 'f',
    };
    expect(RuleMetaSchema.safeParse({ ...base, id: 'keyboard/focus-order-backward' }).success).toBe(
      true,
    );
    expect(RuleMetaSchema.safeParse({ ...base, id: 'repo/jsx-a11y/alt-text' }).success).toBe(true);
    expect(RuleMetaSchema.safeParse({ ...base, id: 'no-slash' }).success).toBe(false);
  });
});

describe('fix section', () => {
  it('is off by default, limited per run and names the token variable only', () => {
    const c = resolveConfig();
    expect(c.fix.enabled).toBe(false);
    expect(c.fix.maxFixes).toBe(10);
    expect(c.fix.tiers).toEqual(['violation', 'likely']);
    expect(c.fix.github.tokenEnv).toBe('GITHUB_TOKEN');
    expect(c.fix.github.labels).toEqual(['ai-suggested', 'accessibility']);
  });

  it('rejects more than 50 fixes per run, bad repo slugs and non-https API URLs', () => {
    expect(() => resolveConfig({ fix: { maxFixes: 51 } })).toThrow();
    expect(() => resolveConfig({ fix: { github: { repo: 'not a repo' } } })).toThrow();
    expect(() => resolveConfig({ fix: { github: { apiUrl: 'http://api.github.com' } } })).toThrow();
    expect(() => resolveConfig({ fix: { github: { tokenEnv: 'ghp_abc-123' } } })).toThrow();
  });
});

describe('flows section', () => {
  it('lists no flows by default and reads secrets from .clear-a11y/secrets.json', () => {
    expect(resolveConfig().flows).toEqual({
      files: [],
      allowOrigins: [],
      secretsFile: '.clear-a11y/secrets.json',
      maxReplaysPerScan: 3,
    });
  });

  it('accepts a replay limit from 0 to 50 and refuses anything else (ADR 0035, Amendment 2)', () => {
    for (const n of [0, 1, 3, 20, 50]) {
      expect(
        resolveConfig({ flows: { maxReplaysPerScan: n } }).flows.maxReplaysPerScan,
        `${n}`,
      ).toBe(n);
    }
    for (const n of [-1, 51, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => resolveConfig({ flows: { maxReplaysPerScan: n } }), `${n}`).toThrow();
    }
    expect(() =>
      resolveConfig({ flows: { maxReplaysPerScan: '10' as unknown as number } }),
    ).toThrow();
  });

  it('accepts http and https origins in allowOrigins', () => {
    const c = resolveConfig({
      flows: { allowOrigins: ['https://login.example.com', 'http://localhost:8080/'] },
    });
    expect(c.flows.allowOrigins).toHaveLength(2);
  });

  it('refuses anything but a plain http or https origin in allowOrigins', () => {
    for (const origin of [
      'https://*.example.com',
      'https://login.example.com/path',
      'https://login.example.com/?q=1',
      'https://login.example.com/#x',
      'https://user:pw@login.example.com',
      'javascript:alert(1)',
      'data:text/html,x',
      'file:///etc',
      'login.example.com',
      '',
      `https://${'a'.repeat(2050)}.test`,
    ]) {
      expect(flowOriginProblem(origin), origin).toBeDefined();
      expect(() => resolveConfig({ flows: { allowOrigins: [origin] } }), origin).toThrow();
    }
  });
});
