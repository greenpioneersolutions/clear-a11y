import { createScanRequestSchema } from './dto.js';

const schema = createScanRequestSchema({
  maxTargets: 3,
  maxPages: 10,
  maxTimeoutMs: 60_000,
  aiKeyEnvs: ['ANTHROPIC_API_KEY'],
});
const target = 'https://example.com/';
const issues = (body: unknown) => {
  const r = schema.safeParse(body);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('createScanRequestSchema', () => {
  it('accepts a plain request', () => {
    expect(issues({ targets: [target], config: { engines: { visual: false } } })).toEqual([]);
  });

  it('caps targets including config.targets', () => {
    expect(issues({ targets: [target, target], config: { targets: [target, target] } })).toEqual([
      'targets: at most 3 targets per scan on this server',
    ]);
    expect(issues({ targets: [target], config: { targets: ['file:///etc/passwd'] } })).toEqual([
      'config.targets.0: must be an absolute http:// or https:// URL',
    ]);
  });

  it('caps flows.maxReplaysPerScan at 3 unless the operator raised it', () => {
    expect(issues({ targets: [target], config: { flows: { maxReplaysPerScan: 3 } } })).toEqual([]);
    expect(issues({ targets: [target], config: { flows: { maxReplaysPerScan: 20 } } })).toEqual([
      'config.flows.maxReplaysPerScan: at most 3 on this server (CLEAR_A11Y_MAX_FLOW_REPLAYS)',
    ]);
    const raised = createScanRequestSchema({
      maxTargets: 3,
      maxPages: 10,
      maxTimeoutMs: 60_000,
      aiKeyEnvs: [],
      maxFlowReplaysPerScan: 20,
    });
    expect(
      raised.safeParse({ targets: [target], config: { flows: { maxReplaysPerScan: 20 } } }).success,
    ).toBe(true);
  });

  it.each([
    [{ auth: { storageState: '/etc/shadow' } }, 'config.auth.storageState'],
    [{ flows: { files: ['/etc/app.flow.json'] } }, 'config.flows.files'],
    [{ flows: { secretsFile: '/etc/secrets.json' } }, 'config.flows.secretsFile'],
    [{ output: { dir: '/tmp/elsewhere' } }, 'config.output.dir'],
    [{ analytics: { endpoint: 'http://10.0.0.1/runs' } }, 'config.analytics.endpoint'],
    [{ crawl: { enabled: true, sameOrigin: false } }, 'config.crawl.sameOrigin'],
    [{ crawl: { maxPages: 500 } }, 'config.crawl.maxPages'],
    [{ timeoutMs: 600_000 }, 'config.timeoutMs'],
    [{ ai: { provider: 'mock', recordingsDir: '/etc' } }, 'config.ai.recordingsDir'],
    [
      { ai: { provider: 'openai', baseUrl: 'http://10.0.0.1', apiKeyEnv: 'ANTHROPIC_API_KEY' } },
      'config.ai.baseUrl',
    ],
    [{ ai: { provider: 'anthropic' } }, 'config.ai.apiKeyEnv'],
    [{ ai: { provider: 'anthropic', apiKeyEnv: 'AWS_SECRET_ACCESS_KEY' } }, 'config.ai.apiKeyEnv'],
    [{ ai: { provider: 'ollama' } }, 'config.ai.provider'],
    [{ ai: { provider: 'cli', cli: 'copilot' } }, 'config.ai.provider'],
    [{ ai: { provider: 'cli', cli: 'copilot' } }, 'config.ai.cli'],
    [
      { ai: { provider: 'anthropic', apiKeyEnv: 'ANTHROPIC_API_KEY', cliCommand: '/bin/sh' } },
      'config.ai.cliCommand',
    ],
    [
      { ai: { provider: 'anthropic', apiKeyEnv: 'ANTHROPIC_API_KEY', cli: 'claude' } },
      'config.ai.cli',
    ],
  ])('refuses %o', (config, path) => {
    expect(issues({ targets: [target], config }).some((i) => i.startsWith(`${path}:`))).toBe(true);
  });

  it('never lets a request run an AI command-line tool on the server', () => {
    const out = issues({
      targets: [target],
      config: {
        ai: { provider: 'cli', cli: 'claude', cliCommand: './x', apiKeyEnv: 'ANTHROPIC_API_KEY' },
      },
    });
    expect(out).toEqual(
      expect.arrayContaining([
        'config.ai.cli: is not accepted over the API',
        'config.ai.cliCommand: is not accepted over the API',
        'config.ai.provider: "cli" cannot be chosen over the API on this server',
      ]),
    );
  });

  it('refuses a pasted API key without echoing it', () => {
    const out = issues({
      targets: [target],
      config: { ai: { provider: 'anthropic', apiKey: 'sk-secret-123' } },
    });
    expect(out.length).toBeGreaterThan(0);
    expect(out.join(' ')).not.toContain('sk-secret-123');
  });

  it('accepts an allowed AI key variable and local providers', () => {
    expect(
      issues({
        targets: [target],
        config: { ai: { provider: 'anthropic', apiKeyEnv: 'ANTHROPIC_API_KEY' } },
      }),
    ).toEqual([]);
    expect(issues({ targets: [target], config: { ai: { provider: 'mock' } } })).toEqual([]);
  });

  it('disables remote AI entirely when no key variables are allowed', () => {
    const strict = createScanRequestSchema({
      maxTargets: 3,
      maxPages: 10,
      maxTimeoutMs: 60_000,
      aiKeyEnvs: [],
    });
    const r = strict.safeParse({
      targets: [target],
      config: { ai: { provider: 'openai', apiKeyEnv: 'X' } },
    });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toMatch(/disabled/);
  });

  describe('app scans', () => {
    const app = { kind: 'app', appId: 'com.example.shop' };

    it('accepts an app request with screens and native options', () => {
      expect(
        issues({
          ...app,
          platform: 'android',
          screens: ['shop://home', 'shop://settings'],
          config: { native: { fontScales: [2], keyboard: true, explore: { enabled: true } } },
          label: 'shop app',
        }),
      ).toEqual([]);
      expect(issues(app)).toEqual([]);
    });

    it('still accepts URL requests that name their kind', () => {
      expect(issues({ kind: 'url', targets: [target] })).toEqual([]);
    });

    it('caps screens like targets', () => {
      expect(issues({ ...app, screens: ['a://1', 'a://2', 'a://3', 'a://4'] })).toEqual([
        'screens: at most 3 screens per scan on this server',
      ]);
    });

    it('reports bad app fields with their paths', () => {
      expect(issues({ kind: 'app', appId: 'not an id' }).map((i) => i.split(':')[0])).toEqual([
        'appId',
      ]);
      expect(issues({ ...app, screens: ['javascript:alert(1)'] })[0]).toMatch(/^screens\.0:/);
    });

    it.each([
      [{ app: '/srv/builds/shop.apk' }, 'app'],
      [{ config: { targets: [target] } }, 'config.targets'],
      [{ config: { native: { appId: 'com.other.app' } } }, 'config.native.appId'],
      [{ config: { native: { platform: 'ios' } } }, 'config.native.platform'],
      [{ config: { native: { screens: ['shop://home'] } } }, 'config.native.screens'],
      [{ config: { native: { app: '/srv/builds/shop.apk' } } }, 'config.native.app'],
      [{ config: { native: { sourceRoot: '/srv/src' } } }, 'config.native.sourceRoot'],
      [{ config: { native: { appiumUrl: 'http://10.0.0.1:4723' } } }, 'config.native.appiumUrl'],
      [{ config: { native: { timeoutMs: 600_000 } } }, 'config.native.timeoutMs'],
      [
        { config: { native: { explore: { maxScreens: 500 } } } },
        'config.native.explore.maxScreens',
      ],
      [{ config: { auth: { storageState: '/etc/shadow' } } }, 'config.auth.storageState'],
      [{ config: { ai: { provider: 'ollama' } } }, 'config.ai.provider'],
      [{ config: { ai: { provider: 'cli', cli: 'codex' } } }, 'config.ai.provider'],
    ])('refuses %o on an app request', (extra, path) => {
      expect(issues({ ...app, ...extra }).some((i) => i.startsWith(`${path}:`))).toBe(true);
    });

    it('does not apply app-only rules to URL requests', () => {
      expect(
        issues({ targets: [target], config: { native: { appiumUrl: 'http://10.0.0.1:4723' } } }),
      ).toEqual([]);
    });
  });
});
