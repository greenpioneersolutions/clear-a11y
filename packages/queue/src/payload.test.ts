import {
  AnyScanJobPayloadSchema,
  AppScanJobPayloadSchema,
  isAppScanJobPayload,
  parseScanJobPayload,
  scanJobTargets,
  ScanJobPayloadSchema,
  type ScanJobPayload,
} from './payload.js';

describe('ScanJobPayloadSchema', () => {
  it('accepts http(s) targets and a valid config', () => {
    expect(
      parseScanJobPayload({
        targets: ['https://example.com/', 'http://localhost:4000/a.html'],
        config: {
          viewports: [{ name: 'mobile', width: 375, height: 667 }],
          engines: { at: false },
        },
        label: 'nightly',
      }),
    ).toMatchObject({ targets: ['https://example.com/', 'http://localhost:4000/a.html'] });
  });

  it.each([
    ['file:///etc/passwd'],
    ['javascript:alert(1)'],
    ['ftp://example.com/'],
    ['/relative/path'],
    ['not a url'],
  ])('rejects target %s', (target) => {
    expect(ScanJobPayloadSchema.safeParse({ targets: [target] }).success).toBe(false);
  });

  it('rejects empty and oversized target lists and unknown keys', () => {
    expect(ScanJobPayloadSchema.safeParse({ targets: [] }).success).toBe(false);
    const many = Array.from({ length: 101 }, (_, i) => `https://example.com/${i}`);
    expect(ScanJobPayloadSchema.safeParse({ targets: many }).success).toBe(false);
    expect(
      ScanJobPayloadSchema.safeParse({ targets: ['https://example.com'], extra: 1 }).success,
    ).toBe(false);
  });

  it('validates config with core ConfigSchema and rejects unknown top-level config keys', () => {
    const bad = ScanJobPayloadSchema.safeParse({
      targets: ['https://example.com'],
      config: { timeoutMs: -5 },
    });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.path).toEqual(['config', 'timeoutMs']);
    expect(
      ScanJobPayloadSchema.safeParse({ targets: ['https://example.com'], config: { nope: true } })
        .success,
    ).toBe(false);
  });
});

describe('AnyScanJobPayloadSchema', () => {
  const issues = (input: unknown) => {
    const r = AnyScanJobPayloadSchema.safeParse(input);
    return r.success ? [] : r.error.issues.map((i) => i.path.map(String).join('.'));
  };

  it('treats a payload without kind as a URL scan (jobs queued before app scans)', () => {
    const payload = parseScanJobPayload({ targets: ['https://example.com/'], label: 'old job' });
    expect(payload).toEqual({ targets: ['https://example.com/'], label: 'old job' });
    expect(isAppScanJobPayload(payload)).toBe(false);
    expect(scanJobTargets(payload)).toEqual(['https://example.com/']);
  });

  it('accepts an explicit url kind', () => {
    const payload = parseScanJobPayload({ kind: 'url', targets: ['https://example.com/'] });
    expect(payload.kind).toBe('url');
    expect(isAppScanJobPayload(payload)).toBe(false);
  });

  it('keeps the field paths of URL payload errors (no union noise)', () => {
    expect(issues({ targets: ['file:///etc/passwd'] })).toEqual(['targets.0']);
    expect(issues({ targets: ['https://example.com'], config: { timeoutMs: -5 } })).toEqual([
      'config.timeoutMs',
    ]);
  });

  it('accepts an app payload with every field', () => {
    const payload = parseScanJobPayload({
      kind: 'app',
      appId: 'org.cleara11y.fixture',
      app: '/builds/fixture.apk',
      platform: 'android',
      screens: ['clearfixture://screen/missing-label', 'clearfixture://screen/contrast'],
      config: { native: { fontScales: [2], keyboard: true } },
      label: 'fixture app',
    });
    expect(isAppScanJobPayload(payload)).toBe(true);
    expect(payload).toMatchObject({
      kind: 'app',
      appId: 'org.cleara11y.fixture',
      platform: 'android',
    });
    expect(scanJobTargets(payload)).toEqual(['app://org.cleara11y.fixture']);
  });

  it('accepts a minimal app payload (launch screen, platform from Appium)', () => {
    const payload: ScanJobPayload = parseScanJobPayload({ kind: 'app', appId: 'com.example.shop' });
    expect(payload).toEqual({ kind: 'app', appId: 'com.example.shop' });
    expect(scanJobTargets(payload)).toEqual(['app://com.example.shop']);
  });

  it.each([
    ['no dots', { kind: 'app', appId: 'shop' }, 'appId'],
    ['a leading digit', { kind: 'app', appId: '1com.example' }, 'appId'],
    ['a path', { kind: 'app', appId: 'com.example/../etc' }, 'appId'],
    ['a URL instead of an id', { kind: 'app', appId: 'app://com.example.shop' }, 'appId'],
    [
      'an unknown platform',
      { kind: 'app', appId: 'com.example.shop', platform: 'windows' },
      'platform',
    ],
    ['an empty app path', { kind: 'app', appId: 'com.example.shop', app: '' }, 'app'],
    [
      'a javascript: screen',
      { kind: 'app', appId: 'com.example.shop', screens: ['javascript:alert(1)'] },
      'screens.0',
    ],
    [
      'a file: screen',
      { kind: 'app', appId: 'com.example.shop', screens: ['file:///etc/passwd'] },
      'screens.0',
    ],
    [
      'a screen that is not a link',
      { kind: 'app', appId: 'com.example.shop', screens: ['home'] },
      'screens.0',
    ],
    ['URL targets', { kind: 'app', appId: 'com.example.shop', targets: ['https://a.test/'] }, ''],
    [
      'a bad config',
      { kind: 'app', appId: 'com.example.shop', config: { native: { fontScales: [1] } } },
      'config.native.fontScales.0',
    ],
  ])('rejects an app payload with %s', (_name, input, path) => {
    expect(issues(input)).toContain(path);
  });

  it('rejects a missing appId, too many screens and unknown kinds', () => {
    expect(AppScanJobPayloadSchema.safeParse({ kind: 'app' }).success).toBe(false);
    const screens = Array.from({ length: 101 }, (_, i) => `myapp://screen/${i}`);
    expect(issues({ kind: 'app', appId: 'com.example.shop', screens })).toEqual(['screens']);
    expect(issues({ kind: 'pdf', targets: ['https://example.com/'] })).toEqual(['kind']);
  });

  it('does not let a URL payload carry app fields', () => {
    expect(
      AnyScanJobPayloadSchema.safeParse({ targets: ['https://example.com/'], appId: 'com.x.y' })
        .success,
    ).toBe(false);
  });
});
