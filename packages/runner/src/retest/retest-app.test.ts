import { createFinding, resolveConfig, type Finding, type ScanResult } from '@clear-a11y/core';
import type { NativeNode, ScreenCapture } from '@clear-a11y/device';
import type { AppScanOptions } from '../app/scan-app.js';
import { retest } from './retest.js';

// The app scan itself is faked: these tests cover how retest compares it with the earlier report.
const mocks = vi.hoisted(() => ({ scanApp: vi.fn() }));
vi.mock('../app/scan-app.js', () => ({ scanApp: mocks.scanApp }));
vi.mock('../app/engines.js', () => ({ nativeEngines: () => [{ name: 'engine-native' }] }));

const DEVICE = 'Pixel 8 (Android 15)';
const url = (screen: string) => `app://org.example/${screen}`;

const button = (id: string, path: string): NativeNode => ({
  path,
  id,
  type: 'android.widget.Button',
  role: 'button',
  label: '',
  text: '',
  bounds: { x: 0, y: 0, width: 100, height: 48 },
  accessible: true,
  actionable: true,
  focusable: true,
  focused: false,
  enabled: true,
  visible: true,
  attributes: {},
  children: [],
});

const capture = (screen: string, ids: string[]): ScreenCapture => ({
  platform: 'android',
  appId: 'org.example',
  screen,
  url: url(screen),
  device: DEVICE,
  default: {
    platform: 'android',
    root: { ...button('root', '0'), children: ids.map((id, i) => button(id, `0/${i}`)) },
    screen: { width: 400, height: 800 },
    scale: 2,
    orientation: 'portrait',
    fontScale: 1,
  },
  fontScaled: [],
});

const finding = (screen: string, selector: string, ruleId = 'native/missing-label'): Finding =>
  createFinding({
    ruleId,
    wcag: ['4.1.2'],
    tier: 'violation',
    confidence: 0.9,
    engine: 'engine-native',
    page: { url: url(screen), state: 'default', viewport: DEVICE },
    target: { selector, role: 'button' },
    message: 'The button has no accessibility label.',
  });

const report = (findings: Finding[], screens: string[]): ScanResult =>
  ({
    tool: { name: 'clear-a11y', version: '0.0.0' },
    startedAt: '2026-12-01T00:00:00.000Z',
    finishedAt: '2026-12-01T00:01:00.000Z',
    targets: ['org.example'],
    pages: screens.map((s) => ({ url: url(s), viewport: DEVICE, states: ['default'] })),
    findings,
    errors: [],
    summary: {
      total: findings.length,
      byTier: { violation: findings.length, likely: 0, 'needs-review': 0 },
    },
  }) as unknown as ScanResult;

const appOptions = (): AppScanOptions => ({
  config: resolveConfig({
    native: { appId: 'org.example', platform: 'android', screens: ['myapp://cart'] },
  }),
});

beforeEach(() => {
  mocks.scanApp.mockReset();
});

describe('retest of an app report', () => {
  it('scans the app again and gives each earlier finding a status', async () => {
    const fixed = finding('cart', 'id=checkout');
    const open = finding('cart', 'id=coupon');
    const gone = finding('cart', 'id=old_banner');
    const elsewhere = finding('settings', 'id=save');
    const stillOpen = finding('cart', 'id=coupon');
    const brandNew = finding('cart', 'id=pay');
    mocks.scanApp.mockImplementation(async (options: AppScanOptions) => {
      options.onCapture?.(capture('cart', ['checkout', 'coupon', 'pay']), 'default');
      return report([stillOpen, brandNew], ['cart']);
    });

    const app = appOptions();
    const result = await retest({
      previous: report([fixed, open, gone, elsewhere], ['cart', 'settings']),
      previousFile: '/tmp/old/report.json',
      config: {},
      app,
    });

    expect(mocks.scanApp).toHaveBeenCalledWith(expect.objectContaining({ config: app.config }));
    const status = new Map(result.retest?.items.map((i) => [i.previous.id, i.status]));
    expect(status.get(fixed.id)).toBe('resolved');
    expect(status.get(open.id)).toBe('still-open');
    expect(status.get(gone.id)).toBe('element-removed');
    expect(status.get(elsewhere.id)).toBe('not-verifiable');
    expect(result.retest?.previous.file).toBe('report.json');
    expect(result.retest?.newFindingIds).toEqual([brandNew.id]);
  });

  it('does not call a finding fixed when the engine reported a gap covering it (ADR 0026)', async () => {
    const covered = finding('cart', 'id=checkout');
    const otherRule = finding('cart', 'id=coupon', 'native/target-size');
    mocks.scanApp.mockImplementation(async (options: AppScanOptions) => {
      options.onCapture?.(capture('cart', ['checkout', 'coupon']), 'default');
      return {
        ...report([], ['cart']),
        incompletePages: [
          {
            url: url('cart'),
            state: 'default',
            viewport: DEVICE,
            engine: 'engine-native',
            reason: 'cap',
            ruleId: 'native/missing-label',
          },
        ],
      };
    });

    const result = await retest({
      previous: report([covered, otherRule], ['cart']),
      previousFile: 'report.json',
      config: {},
      app: appOptions(),
    });

    const items = new Map(result.retest?.items.map((i) => [i.previous.id, i]));
    expect(items.get(covered.id)?.status).toBe('not-verifiable');
    // The entry names another rule: the engine really looked for this one.
    expect(items.get(otherRule.id)?.status).toBe('resolved');
  });

  it('passes each capture on to the caller too', async () => {
    const seen: string[] = [];
    mocks.scanApp.mockImplementation(async (options: AppScanOptions) => {
      options.onCapture?.(capture('cart', []), 'default');
      return report([], ['cart']);
    });
    await retest({
      previous: report([finding('cart', 'id=checkout')], ['cart']),
      previousFile: 'report.json',
      config: {},
      app: { ...appOptions(), onCapture: (c, state) => seen.push(`${c.screen}:${state}`) },
    });
    expect(seen).toEqual(['cart:default']);
  });
});
