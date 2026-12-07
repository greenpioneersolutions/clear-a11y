import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  createFinding,
  resolveConfig,
  ScanResultSchema,
  type Finding,
  type ScanResult,
} from '@clear-a11y/core';
import { appScreenUrl, type Logger, type Platform } from '@clear-a11y/device';
import { findWorkspaceRoot, fixturesNativeExpectedDir } from '@clear-a11y/test-utils';
import { z } from 'zod';
import { scanApp } from '../src/index.js';

/*
 * Live native app scan (ADR 0027): scans the fixture app (fixtures/native/app) on a real Android
 * emulator or iOS simulator through Appium, and checks every seeded barrier in
 * fixtures/expected-native/ is found. It needs a device, Appium and a build of the fixture app, so
 * it skips unless these are set (.github/workflows/native.yml sets them):
 *
 *   CLEAR_A11Y_NATIVE=android|ios        platform to scan
 *   CLEAR_A11Y_NATIVE_APP=<path>         fixture app build (.apk or simulator .app)
 *   CLEAR_A11Y_APPIUM_URL=<url>          optional, default http://127.0.0.1:4723
 *   CLEAR_A11Y_NATIVE_DEVICE=<name>      optional, Appium deviceName (e.g. the booted simulator)
 *   CLEAR_A11Y_NATIVE_RECORD=<dir>       optional, also record every screen's captures there
 *
 * Relative paths are resolved from the workspace root (nx runs this from packages/runner). The JSON
 * report is written to native-results/<platform>.json at the workspace root for CI to upload.
 * The helpers below have their own device-free tests at the end of this file.
 */

const APP_ID = 'org.cleara11y.fixture';
const SCHEME = 'clearfixture';

/** Every screen of the fixture app (see fixtures/native/app), scanned through its deep link. */
const SCREENS = [
  'missing-label',
  'label-in-name',
  'duplicate-label',
  'missing-role',
  'swipe-order',
  'target-size',
  'contrast',
  'text-scaling',
  'orientation-lock',
  'keyboard',
  'ok-controls',
  'ok-layout',
  'ok-keyboard',
  'home',
] as const;

const PLATFORMS: readonly Platform[] = ['android', 'ios'];

const deepLink = (screen: string): string => `${SCHEME}://screen/${screen}`;

// --- Expected findings (fixtures/expected-native/<screen>.json) ---------------------------------

const ExpectedNativeIssueSchema = z.object({
  id: z.string(),
  rule: z.string(),
  wcag: z.array(z.string()).min(1),
  /** The testID; omitted for screen-level issues such as orientation-lock. */
  target: z.string().optional(),
  /** Platforms the barrier shows on. Omitted: both. */
  platforms: z.array(z.enum(['android', 'ios'])).optional(),
  description: z.string(),
});

const ExpectedNativeScreenSchema = z.object({
  $schema: z.string().optional(),
  screen: z.string(),
  title: z.string(),
  correctPattern: z.boolean(),
  issues: z.array(ExpectedNativeIssueSchema),
});
type ExpectedNativeScreen = z.infer<typeof ExpectedNativeScreenSchema>;

/** One seeded barrier the live scan must find on one platform. */
interface ExpectedBarrier {
  screen: string;
  id: string;
  rule: string;
  target?: string;
}

async function readExpected(dir: string): Promise<ExpectedNativeScreen[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
  return Promise.all(
    files.map(async (file) => {
      const raw: unknown = JSON.parse(await readFile(join(dir, file), 'utf8'));
      const parsed = ExpectedNativeScreenSchema.safeParse(raw);
      if (!parsed.success) throw new Error(`${file}: ${parsed.error.message}`);
      return parsed.data;
    }),
  );
}

// --- Pure helpers ---------------------------------------------------------------------------------

type LiveEnv =
  | {
      ok: true;
      platform: Platform;
      app: string;
      appiumUrl?: string;
      device?: string;
      recordDir?: string;
    }
  | { ok: false; reason: string };

const isPlatform = (value: string): value is Platform =>
  (PLATFORMS as readonly string[]).includes(value);

/**
 * Reads the live-scan settings from the environment. Not configured: a skip reason. A wrong
 * platform value throws, so a typo in CI fails loudly instead of skipping the scan.
 */
function liveEnv(env: Readonly<Record<string, string | undefined>>, root: string): LiveEnv {
  const platform = env['CLEAR_A11Y_NATIVE']?.trim();
  const app = env['CLEAR_A11Y_NATIVE_APP']?.trim();
  if (!platform) return { ok: false, reason: 'set CLEAR_A11Y_NATIVE=android|ios to run' };
  if (!isPlatform(platform)) {
    throw new Error(`CLEAR_A11Y_NATIVE must be "android" or "ios", got "${platform}"`);
  }
  if (!app) return { ok: false, reason: 'set CLEAR_A11Y_NATIVE_APP to the fixture app build' };
  const appiumUrl = env['CLEAR_A11Y_APPIUM_URL']?.trim();
  const device = env['CLEAR_A11Y_NATIVE_DEVICE']?.trim();
  const record = env['CLEAR_A11Y_NATIVE_RECORD']?.trim();
  return {
    ok: true,
    platform,
    app: resolve(root, app),
    ...(appiumUrl ? { appiumUrl } : {}),
    ...(device ? { device } : {}),
    ...(record ? { recordDir: resolve(root, record) } : {}),
  };
}

/** The seeded barriers that show on `platform` (an issue without `platforms` shows on both). */
function barriersFor(
  expected: readonly ExpectedNativeScreen[],
  platform: Platform,
): ExpectedBarrier[] {
  return expected.flatMap((page) =>
    page.issues
      .filter((issue) => (issue.platforms ?? PLATFORMS).includes(platform))
      .map((issue) => ({
        screen: page.screen,
        id: issue.id,
        rule: issue.rule,
        ...(issue.target ? { target: issue.target } : {}),
      })),
  );
}

/** Same screen, same rule and, when the barrier names a testID, the element with that id. */
function matchesBarrier(finding: Finding, barrier: ExpectedBarrier, appId: string): boolean {
  return (
    finding.page.url === appScreenUrl(appId, barrier.screen) &&
    finding.ruleId === barrier.rule &&
    (barrier.target === undefined || finding.target.selector === `id=${barrier.target}`)
  );
}

function missingBarriers(
  findings: readonly Finding[],
  barriers: readonly ExpectedBarrier[],
  appId: string,
): ExpectedBarrier[] {
  return barriers.filter((b) => !findings.some((f) => matchesBarrier(f, b, appId)));
}

/** `violation` findings on correct-pattern screens: false positives that would fail a user's CI. */
function violationsOnCorrectPatterns(
  findings: readonly Finding[],
  expected: readonly ExpectedNativeScreen[],
  appId: string,
): Finding[] {
  const urls = new Set(
    expected.filter((page) => page.correctPattern).map((page) => appScreenUrl(appId, page.screen)),
  );
  return findings.filter((f) => f.tier === 'violation' && urls.has(f.page.url));
}

const listFindings = (findings: readonly Finding[]): string =>
  findings
    .map((f) => `  - ${f.page.url} ${f.ruleId} [${f.tier}] ${f.target.selector}`)
    .join('\n') || '  (none)';

// --- Live scan ------------------------------------------------------------------------------------

const root = findWorkspaceRoot();
const live = liveEnv(process.env, root);
const MINUTE = 60_000;
// The scan visits 14 screens, each at 200% text and in landscape (and, on Android, a Tab walk).
// iOS also builds WebDriverAgent when the session starts.
const SCAN_TIMEOUT_MS = live.ok && live.platform === 'ios' ? 60 * MINUTE : 40 * MINUTE;

const noop = (): void => undefined;
const log: Logger = {
  debug: noop,
  info: (message) => console.log(`[native] ${message}`),
  warn: (message) => console.warn(`[native] ${message}`),
  error: (message) => console.error(`[native] ${message}`),
};

describe.skipIf(!live.ok)(
  `native app scan (live, ${live.ok ? live.platform : `skipped: ${live.reason}`})`,
  () => {
    let platform: Platform;
    let result: ScanResult;
    let expected: ExpectedNativeScreen[];

    beforeAll(async () => {
      if (!live.ok) throw new Error(live.reason);
      platform = live.platform;
      expected = await readExpected(fixturesNativeExpectedDir());
      const config = resolveConfig({
        native: {
          appId: APP_ID,
          app: live.app,
          platform,
          ...(live.appiumUrl ? { appiumUrl: live.appiumUrl } : {}),
          ...(live.device ? { device: live.device } : {}),
          screens: SCREENS.map(deepLink),
          // External-keyboard walks are Android only (iOS has no Tab automation).
          keyboard: platform === 'android',
        },
      });
      result = await scanApp({
        config,
        log,
        outDir: join(root, 'native-results', platform),
        onScreen: (screen, findings) => console.log(`[native] ${screen}: ${findings} findings`),
        ...(live.recordDir ? { recordDir: live.recordDir } : {}),
      });
      // Written before any assertion so CI can upload the report even when one fails.
      await mkdir(join(root, 'native-results'), { recursive: true });
      await writeFile(
        join(root, 'native-results', `${platform}.json`),
        `${JSON.stringify(result, null, 2)}\n`,
      );
      for (const e of result.errors)
        console.warn(`[native] error ${e.url} ${e.engine}: ${e.message}`);
    }, SCAN_TIMEOUT_MS);

    it('returns a valid ScanResult that covers every fixture screen', () => {
      expect(() => ScanResultSchema.parse(result)).not.toThrow();
      expect(
        result.targets.some((t) => t.includes(APP_ID)),
        result.targets.join(', '),
      ).toBe(true);
      const urls = result.pages.map((p) => p.url);
      for (const screen of SCREENS) expect(urls).toContain(appScreenUrl(APP_ID, screen));
    });

    it('has an expected-findings file for fixture screens only, with barriers for this platform', () => {
      expect(expected.length).toBeGreaterThan(0);
      for (const page of expected) expect(SCREENS as readonly string[]).toContain(page.screen);
      expect(barriersFor(expected, platform).length).toBeGreaterThan(0);
      expect(expected.some((page) => page.correctPattern)).toBe(true);
    });

    it('finds every seeded barrier for this platform (screen + rule + target)', () => {
      const missing = missingBarriers(result.findings, barriersFor(expected, platform), APP_ID);
      const errors = result.errors.map((e) => `  - ${e.url} ${e.engine}: ${e.message}`).join('\n');
      expect(
        missing.map((b) => b.id),
        `Missed barriers. Findings:\n${listFindings(result.findings)}\nErrors:\n${errors || '  (none)'}`,
      ).toEqual([]);
    });

    it('reports no violation on correct-pattern screens', () => {
      const falsePositives = violationsOnCorrectPatterns(result.findings, expected, APP_ID);
      expect(falsePositives, listFindings(falsePositives)).toEqual([]);
    });
  },
);

// --- Device-free tests of the helpers above -------------------------------------------------------

describe('native live-scan helpers', () => {
  const finding = (
    screen: string,
    ruleId: string,
    selector: string,
    tier: Finding['tier'] = 'likely',
  ): Finding =>
    createFinding({
      ruleId,
      wcag: ['4.1.2'],
      tier,
      confidence: 0.9,
      engine: 'engine-native',
      page: { url: appScreenUrl(APP_ID, screen), viewport: 'Pixel 8 (Android 15)' },
      target: { selector },
      message: 'm',
      ...(tier === 'needs-review' ? { question: 'q?' } : {}),
    });

  const expected: ExpectedNativeScreen[] = [
    {
      screen: 'missing-label',
      title: 't',
      correctPattern: false,
      issues: [
        {
          id: 'native/missing-label#cart_button',
          rule: 'native/missing-label',
          wcag: ['4.1.2'],
          target: 'cart_button',
          description: 'd',
        },
      ],
    },
    {
      screen: 'keyboard',
      title: 't',
      correctPattern: false,
      issues: [
        {
          id: 'native/keyboard-unreachable#unreachable_button',
          rule: 'native/keyboard-unreachable',
          wcag: ['2.1.1'],
          target: 'unreachable_button',
          platforms: ['android'],
          description: 'd',
        },
      ],
    },
    {
      screen: 'orientation-lock',
      title: 't',
      correctPattern: false,
      issues: [
        {
          id: 'native/orientation-lock',
          rule: 'native/orientation-lock',
          wcag: ['1.3.4'],
          description: 'd',
        },
      ],
    },
    { screen: 'ok-controls', title: 't', correctPattern: true, issues: [] },
  ];

  describe('liveEnv', () => {
    it('skips with a reason when the platform or the app build is not set', () => {
      expect(liveEnv({}, '/repo')).toEqual({
        ok: false,
        reason: 'set CLEAR_A11Y_NATIVE=android|ios to run',
      });
      expect(liveEnv({ CLEAR_A11Y_NATIVE: '  ' }, '/repo').ok).toBe(false);
      expect(liveEnv({ CLEAR_A11Y_NATIVE: 'android' }, '/repo')).toEqual({
        ok: false,
        reason: 'set CLEAR_A11Y_NATIVE_APP to the fixture app build',
      });
    });

    it('throws on an unknown platform instead of silently skipping', () => {
      expect(() => liveEnv({ CLEAR_A11Y_NATIVE: 'windows' }, '/repo')).toThrow(
        'CLEAR_A11Y_NATIVE must be "android" or "ios", got "windows"',
      );
    });

    it('resolves the app and record paths from the workspace root and keeps optional settings', () => {
      expect(
        liveEnv(
          {
            CLEAR_A11Y_NATIVE: 'ios',
            CLEAR_A11Y_NATIVE_APP: 'build/Fixture.app',
            CLEAR_A11Y_APPIUM_URL: 'http://127.0.0.1:4800',
            CLEAR_A11Y_NATIVE_DEVICE: 'iPhone 16',
            CLEAR_A11Y_NATIVE_RECORD: 'fixtures/native/recorded',
          },
          '/repo',
        ),
      ).toEqual({
        ok: true,
        platform: 'ios',
        app: resolve('/repo', 'build/Fixture.app'),
        appiumUrl: 'http://127.0.0.1:4800',
        device: 'iPhone 16',
        recordDir: resolve('/repo', 'fixtures/native/recorded'),
      });
    });

    it('keeps an absolute app path and leaves unset optional settings out', () => {
      expect(
        liveEnv({ CLEAR_A11Y_NATIVE: 'android', CLEAR_A11Y_NATIVE_APP: '/tmp/app.apk' }, '/repo'),
      ).toEqual({ ok: true, platform: 'android', app: resolve('/tmp/app.apk') });
    });
  });

  describe('barriersFor', () => {
    it('keeps issues for both platforms and drops issues limited to the other platform', () => {
      expect(barriersFor(expected, 'android').map((b) => b.id)).toEqual([
        'native/missing-label#cart_button',
        'native/keyboard-unreachable#unreachable_button',
        'native/orientation-lock',
      ]);
      expect(barriersFor(expected, 'ios').map((b) => b.id)).toEqual([
        'native/missing-label#cart_button',
        'native/orientation-lock',
      ]);
    });

    it('carries the screen, and the target only when the issue names one', () => {
      const [label, , orientation] = barriersFor(expected, 'android');
      expect(label).toEqual({
        screen: 'missing-label',
        id: 'native/missing-label#cart_button',
        rule: 'native/missing-label',
        target: 'cart_button',
      });
      expect(orientation).toEqual({
        screen: 'orientation-lock',
        id: 'native/orientation-lock',
        rule: 'native/orientation-lock',
      });
    });
  });

  describe('missingBarriers', () => {
    const barriers = barriersFor(expected, 'android');

    it('is empty when each barrier has a finding on its screen, rule and testID', () => {
      const findings = [
        finding('missing-label', 'native/missing-label', 'id=cart_button', 'violation'),
        finding('keyboard', 'native/keyboard-unreachable', 'id=unreachable_button'),
        finding('orientation-lock', 'native/orientation-lock', 'screen', 'needs-review'),
      ];
      expect(missingBarriers(findings, barriers, APP_ID)).toEqual([]);
    });

    it('lists a barrier whose finding is on another element, screen or rule', () => {
      const findings = [
        finding('missing-label', 'native/missing-label', 'id=cart_button_icon', 'violation'),
        finding('ok-controls', 'native/keyboard-unreachable', 'id=unreachable_button'),
        finding('orientation-lock', 'native/missing-role', 'screen'),
      ];
      expect(missingBarriers(findings, barriers, APP_ID).map((b) => b.id)).toEqual([
        'native/missing-label#cart_button',
        'native/keyboard-unreachable#unreachable_button',
        'native/orientation-lock',
      ]);
    });

    it('matches a screen-level barrier on any element of its screen', () => {
      const findings = [
        finding('orientation-lock', 'native/orientation-lock', 'android.widget.FrameLayout@0'),
      ];
      expect(missingBarriers(findings, barriers, APP_ID).map((b) => b.id)).not.toContain(
        'native/orientation-lock',
      );
    });

    it('does not match a finding from another app', () => {
      const other = createFinding({
        ruleId: 'native/missing-label',
        wcag: ['4.1.2'],
        tier: 'violation',
        confidence: 1,
        engine: 'engine-native',
        page: { url: appScreenUrl('com.example.other', 'missing-label') },
        target: { selector: 'id=cart_button' },
        message: 'm',
      });
      expect(missingBarriers([other], barriers, APP_ID).map((b) => b.id)).toContain(
        'native/missing-label#cart_button',
      );
    });
  });

  describe('violationsOnCorrectPatterns', () => {
    it('returns only violations on correct-pattern screens', () => {
      const bad = finding('ok-controls', 'native/missing-label', 'id=icon', 'violation');
      const findings = [
        bad,
        finding('ok-controls', 'native/label-in-name', 'id=send'),
        finding('missing-label', 'native/missing-label', 'id=cart_button', 'violation'),
      ];
      expect(violationsOnCorrectPatterns(findings, expected, APP_ID)).toEqual([bad]);
    });
  });

  describe('readExpected', () => {
    it('rejects an expected-findings file that does not match the schema', async () => {
      const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-native-expected-'));
      try {
        await writeFile(
          join(dir, 'ok-layout.json'),
          JSON.stringify({ screen: 'ok-layout', title: 't', correctPattern: true, issues: [] }),
        );
        await writeFile(join(dir, 'notes.txt'), 'not json');
        await expect(readExpected(dir)).resolves.toEqual([
          { screen: 'ok-layout', title: 't', correctPattern: true, issues: [] },
        ]);
        await writeFile(join(dir, 'bad.json'), JSON.stringify({ screen: 'bad', issues: 'x' }));
        await expect(readExpected(dir)).rejects.toThrow(/^bad\.json: /);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  });
});
