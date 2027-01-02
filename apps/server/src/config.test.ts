import { join, resolve } from 'node:path';
import { ConfigError, isLoopbackHost, loadServerConfig } from './config.js';

const TOKEN = 'a-long-enough-test-token';

describe('isLoopbackHost', () => {
  it.each(['127.0.0.1', '127.1.2.3', 'localhost', '::1', '[::1]'])('%s is loopback', (h) => {
    expect(isLoopbackHost(h)).toBe(true);
  });
  it.each(['0.0.0.0', '::', '192.168.1.2', 'example.com'])('%s is not', (h) => {
    expect(isLoopbackHost(h)).toBe(false);
  });
});

describe('loadServerConfig', () => {
  it('defaults to loopback, SQLite under DATA_DIR, one worker, no token', () => {
    const c = loadServerConfig({});
    expect(c).toMatchObject({ host: '127.0.0.1', port: 3000, workers: 1, maxTargets: 20 });
    expect(c.token).toBeUndefined();
    expect(c.redisUrl).toBeUndefined();
    expect(c.dbPath).toBe(join(resolve('.clear-a11y/server'), 'clear-a11y.db'));
    expect(c.analyticsDbPath).toBe(join(resolve('.clear-a11y/server'), 'analytics.db'));
  });

  it('reads overrides', () => {
    const c = loadServerConfig({
      HOST: '0.0.0.0',
      PORT: '8080',
      CLEAR_A11Y_TOKEN: TOKEN,
      CLEAR_A11Y_DB: '/tmp/x.db',
      CLEAR_A11Y_ANALYTICS_DB: '/tmp/runs.db',
      REDIS_URL: 'redis://redis:6379',
      CLEAR_A11Y_WORKERS: '3',
      ALLOWED_TARGETS: 'https://example.com',
      CLEAR_A11Y_AI_KEY_ENVS: 'ANTHROPIC_API_KEY',
      TRUST_PROXY: 'true',
    });
    expect(c).toMatchObject({
      host: '0.0.0.0',
      port: 8080,
      token: TOKEN,
      dbPath: resolve('/tmp/x.db'),
      analyticsDbPath: resolve('/tmp/runs.db'),
      redisUrl: 'redis://redis:6379',
      workers: 3,
      aiKeyEnvs: ['ANTHROPIC_API_KEY'],
      trustProxy: true,
    });
    expect(c.allowedTargets).toHaveLength(1);
  });

  it('requires a token when HOST is not loopback', () => {
    expect(() => loadServerConfig({ HOST: '0.0.0.0' })).toThrow(/CLEAR_A11Y_TOKEN/);
    expect(() => loadServerConfig({ HOST: '0.0.0.0', CLEAR_A11Y_API_TOKEN: TOKEN })).not.toThrow();
  });

  it('refuses short tokens without echoing them', () => {
    try {
      loadServerConfig({ CLEAR_A11Y_TOKEN: 'short-secret' });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as Error).message).not.toContain('short-secret');
    }
  });

  it.each([
    [{ PORT: 'abc' }, /PORT/],
    [{ CLEAR_A11Y_WORKERS: '99' }, /CLEAR_A11Y_WORKERS/],
    [{ REDIS_URL: 'http://x' }, /REDIS_URL/],
    [{ ALLOWED_TARGETS: 'https://x.com/path' }, /ALLOWED_TARGETS/],
    [{ CLEAR_A11Y_AI_KEY_ENVS: 'not-a-name' }, /CLEAR_A11Y_AI_KEY_ENVS/],
    [{ ALLOWED_WEBHOOKS: 'https://hooks.example.com/path' }, /ALLOWED_WEBHOOKS/],
    [{ CLEAR_A11Y_WEBHOOK_SECRET: 'short' }, /CLEAR_A11Y_WEBHOOK_SECRET/],
    [{ CLEAR_A11Y_MIN_SCHEDULE_MINUTES: '0' }, /CLEAR_A11Y_MIN_SCHEDULE_MINUTES/],
    [{ CLEAR_A11Y_ALLOW_APP_SCANS: 'yes' }, /CLEAR_A11Y_ALLOW_APP_SCANS/],
    [{ CLEAR_A11Y_APPIUM_URL: 'file:///tmp/appium' }, /CLEAR_A11Y_APPIUM_URL/],
    [{ CLEAR_A11Y_APPIUM_URL: '127.0.0.1:4723' }, /CLEAR_A11Y_APPIUM_URL/],
  ])('rejects %o', (env, message) => {
    expect(() => loadServerConfig(env)).toThrow(message);
  });

  it('reads the analytics retention days (0 keeps everything)', () => {
    expect(loadServerConfig({}).analyticsRetentionDays).toBe(0);
    expect(
      loadServerConfig({ CLEAR_A11Y_ANALYTICS_RETENTION_DAYS: '90' }).analyticsRetentionDays,
    ).toBe(90);
    expect(() => loadServerConfig({ CLEAR_A11Y_ANALYTICS_RETENTION_DAYS: '-1' })).toThrow(
      /CLEAR_A11Y_ANALYTICS_RETENTION_DAYS/,
    );
    expect(() => loadServerConfig({ CLEAR_A11Y_ANALYTICS_RETENTION_DAYS: '36501' })).toThrow(
      /CLEAR_A11Y_ANALYTICS_RETENTION_DAYS/,
    );
  });

  it('reads the schedule and webhook settings', () => {
    expect(loadServerConfig({})).toMatchObject({
      scheduler: true,
      maxSchedules: 50,
      minScheduleMinutes: 15,
      allowedWebhooks: [],
    });
    const c = loadServerConfig({
      CLEAR_A11Y_SCHEDULER: 'off',
      CLEAR_A11Y_MAX_SCHEDULES: '5',
      CLEAR_A11Y_MIN_SCHEDULE_MINUTES: '60',
      ALLOWED_WEBHOOKS: 'https://hooks.example.com',
      CLEAR_A11Y_WEBHOOK_SECRET: 'a-webhook-secret-of-16+',
    });
    expect(c).toMatchObject({ scheduler: false, maxSchedules: 5, minScheduleMinutes: 60 });
    expect(c.allowedWebhooks.map((r) => r.host)).toEqual(['hooks.example.com']);
    expect(c.webhookSecret).toBe('a-webhook-secret-of-16+');
  });

  it('keeps /mcp off by default and reads its settings', () => {
    expect(loadServerConfig({})).toMatchObject({
      mcp: false,
      mcpAllowedOrigins: [],
      mcpMaxConcurrent: 1,
    });
    const c = loadServerConfig({
      CLEAR_A11Y_TOKEN: TOKEN,
      CLEAR_A11Y_MCP: 'on',
      CLEAR_A11Y_MCP_ALLOWED_ORIGINS: 'https://app.example.com, http://localhost:5173/',
      CLEAR_A11Y_MCP_MAX_CONCURRENT: '2',
    });
    expect(c).toMatchObject({
      mcp: true,
      mcpAllowedOrigins: ['https://app.example.com', 'http://localhost:5173'],
      mcpMaxConcurrent: 2,
    });
  });

  it('requires a token for /mcp, and ALLOWED_TARGETS when it is reachable from other machines', () => {
    expect(() => loadServerConfig({ CLEAR_A11Y_MCP: 'on' })).toThrow(
      /CLEAR_A11Y_MCP=on needs CLEAR_A11Y_TOKEN/,
    );
    expect(() =>
      loadServerConfig({ CLEAR_A11Y_MCP: 'on', CLEAR_A11Y_TOKEN: TOKEN, HOST: '0.0.0.0' }),
    ).toThrow(/needs ALLOWED_TARGETS/);
    expect(
      loadServerConfig({
        CLEAR_A11Y_MCP: 'on',
        CLEAR_A11Y_TOKEN: TOKEN,
        HOST: '0.0.0.0',
        ALLOWED_TARGETS: 'https://staging.example.com',
      }).mcp,
    ).toBe(true);
    expect(() =>
      loadServerConfig({
        CLEAR_A11Y_MCP: 'on',
        CLEAR_A11Y_TOKEN: TOKEN,
        CLEAR_A11Y_MCP_ALLOWED_ORIGINS: 'https://app.example.com/path',
      }),
    ).toThrow(ConfigError);
    expect(
      loadServerConfig({
        CLEAR_A11Y_MCP: 'on',
        CLEAR_A11Y_TOKEN: TOKEN,
        CLEAR_A11Y_MCP_ALLOWED_ORIGINS: 'https://app.example.com///',
      }).mcpAllowedOrigins,
    ).toEqual(['https://app.example.com']);
  });

  it('keeps app scans off by default and points them at a local Appium server', () => {
    const c = loadServerConfig({});
    expect(c.allowAppScans).toBe(false);
    expect(c.appiumUrl).toBe('http://127.0.0.1:4723');
  });

  it.each([
    ['1', true],
    ['true', true],
    ['on', true],
    ['0', false],
    ['false', false],
    ['off', false],
  ])('reads CLEAR_A11Y_ALLOW_APP_SCANS=%s as %s', (value, expected) => {
    expect(loadServerConfig({ CLEAR_A11Y_ALLOW_APP_SCANS: value }).allowAppScans).toBe(expected);
  });

  it('reads CLEAR_A11Y_APPIUM_URL without trailing slashes', () => {
    expect(
      loadServerConfig({ CLEAR_A11Y_APPIUM_URL: 'http://appium.internal:4723/wd/hub/' }).appiumUrl,
    ).toBe('http://appium.internal:4723/wd/hub');
    expect(loadServerConfig({ CLEAR_A11Y_APPIUM_URL: '' }).appiumUrl).toBe('http://127.0.0.1:4723');
  });

  it('keeps Atlas in DATA_DIR, with open read off by default', () => {
    const c = loadServerConfig({ DATA_DIR: '/srv/clear-a11y' });
    expect(c.atlasDbPath).toBe(join(resolve('/srv/clear-a11y'), 'atlas.db'));
    expect(c.atlasOpenRead).toBe(false);
    expect(loadServerConfig({ ATLAS_OPEN_READ: '' }).atlasOpenRead).toBe(false);
  });

  it.each([
    ['1', true],
    ['true', true],
    ['on', true],
    ['0', false],
    ['false', false],
    ['off', false],
  ])('reads ATLAS_OPEN_READ=%s as %s', (value, expected) => {
    expect(loadServerConfig({ ATLAS_OPEN_READ: value }).atlasOpenRead).toBe(expected);
  });

  it('limits anonymous Atlas reads to 120 a minute by default', () => {
    expect(loadServerConfig({}).atlasOpenReadPerMinute).toBe(120);
    expect(loadServerConfig({ ATLAS_OPEN_READ_PER_MINUTE: '0' }).atlasOpenReadPerMinute).toBe(0);
    expect(() => loadServerConfig({ ATLAS_OPEN_READ_PER_MINUTE: '-1' })).toThrow(ConfigError);
  });

  it('refuses other ATLAS_OPEN_READ values', () => {
    expect(() => loadServerConfig({ ATLAS_OPEN_READ: 'yes' })).toThrow(ConfigError);
    expect(() => loadServerConfig({ ATLAS_OPEN_READ: 'yes' })).toThrow(/ATLAS_OPEN_READ/);
  });

  it('still requires the token beyond loopback with ATLAS_OPEN_READ on', () => {
    expect(() => loadServerConfig({ HOST: '0.0.0.0', ATLAS_OPEN_READ: 'true' })).toThrow(
      /CLEAR_A11Y_TOKEN/,
    );
    expect(
      loadServerConfig({ HOST: '0.0.0.0', ATLAS_OPEN_READ: 'true', CLEAR_A11Y_TOKEN: TOKEN })
        .atlasOpenRead,
    ).toBe(true);
  });
});
