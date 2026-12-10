import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createFinding,
  resolveConfig,
  ScanResultSchema,
  summarize,
  type Finding,
  type FindingInput,
  type ScanResult,
  type Tier,
} from '@clear-a11y/core';
import { parseAndroidSource, parseIosSource, type NativeNode } from '@clear-a11y/device';
import { scanCaptures } from '@clear-a11y/runner';
import {
  buildCapture,
  createNativeA11y,
  describeFailures,
  failingFindings,
  mergeScanResults,
  screenSize,
  type ScreenInput,
} from './scanner.js';

vi.mock('@clear-a11y/runner', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  scanCaptures: vi.fn(),
}));
vi.mock('@clear-a11y/device', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  parseAndroidSource: vi.fn(),
  parseIosSource: vi.fn(),
}));

const APP = 'org.cleara11y.fixture';
const url = (screen: string) => `app://${APP}/${screen}`;

const ANDROID_SOURCE = `<?xml version="1.0" encoding="UTF-8"?>
<hierarchy index="0" class="hierarchy" rotation="0" width="1080" height="2400">
  <android.widget.FrameLayout index="0" bounds="[0,0][1080,2400]">
    <android.widget.Button index="0" resource-id="org.cleara11y.fixture:id/cart_button" content-desc="" text="" clickable="true" focusable="true" bounds="[40,40][166,166]" />
  </android.widget.FrameLayout>
</hierarchy>`;
const IOS_SOURCE = `<?xml version="1.0" encoding="UTF-8"?>
<AppiumAUT><XCUIElementTypeApplication type="XCUIElementTypeApplication" name="Fixture" label="Fixture" x="0" y="0" width="393" height="852" /></AppiumAUT>`;

const node = (
  path: string,
  over: Partial<NativeNode> = {},
  children: NativeNode[] = [],
): NativeNode => ({
  path,
  type: 'android.view.View',
  role: 'none',
  label: '',
  text: '',
  bounds: { x: 0, y: 0, width: 10, height: 10 },
  accessible: false,
  actionable: false,
  focusable: false,
  focused: false,
  enabled: true,
  visible: true,
  attributes: {},
  children,
  ...over,
});

/** What the Android parser returns for ANDROID_SOURCE at scale 2.625 (bounds in dp). */
const androidTree = node('0', { bounds: { x: 0, y: 0, width: 411.43, height: 914.29 } }, [
  node('0/0', {
    type: 'android.widget.Button',
    role: 'button',
    id: 'cart_button',
    accessible: true,
    actionable: true,
    focusable: true,
    bounds: { x: 15.24, y: 15.24, width: 48, height: 48 },
  }),
]);

const finding = (
  selector: string,
  tier: Tier = 'violation',
  over: Partial<FindingInput> = {},
): Finding =>
  createFinding({
    ruleId: 'native/missing-label',
    wcag: ['4.1.2'],
    tier,
    confidence: 0.9,
    engine: 'engine-native',
    page: { url: url('missing-label'), state: 'default', viewport: 'Pixel 8' },
    target: { selector },
    message: 'The button has no accessibility label, so screen readers announce only "button".',
    ...(tier === 'needs-review' ? { question: 'Do these buttons do different things?' } : {}),
    ...over,
  });

const resultOf = (findings: Finding[], over: Partial<ScanResult> = {}): ScanResult => ({
  schemaVersion: 1,
  tool: { name: 'clear-a11y', version: '0.0.0' },
  startedAt: '2026-12-06T00:00:00.000Z',
  finishedAt: '2026-12-06T00:00:01.000Z',
  targets: [APP],
  pages: [{ url: url('missing-label'), viewport: 'Pixel 8', states: ['default'] }],
  findings,
  errors: [],
  summary: summarize(findings),
  ...over,
});

const androidInput = (over: Partial<ScreenInput> = {}): ScreenInput => ({
  platform: 'android',
  appId: APP,
  screen: 'missing-label',
  source: ANDROID_SOURCE,
  scale: 2.625,
  device: 'Pixel 8',
  ...over,
});

const tempDir = () => mkdtempSync(join(tmpdir(), 'clear-a11y-native-testing-'));

const scanMock = vi.mocked(scanCaptures);
const androidMock = vi.mocked(parseAndroidSource);
const iosMock = vi.mocked(parseIosSource);

beforeEach(() => {
  scanMock.mockReset();
  androidMock.mockReset();
  iosMock.mockReset();
  androidMock.mockReturnValue(androidTree);
  iosMock.mockReturnValue(
    node('0', {
      type: 'XCUIElementTypeApplication',
      bounds: { x: 0, y: 0, width: 393, height: 852 },
    }),
  );
  scanMock.mockResolvedValue(resultOf([]));
});

describe('createNativeA11y().scanScreen', () => {
  it('parses Android page source at the given scale and returns the missing-label violation', async () => {
    const violation = finding('id=cart_button');
    scanMock.mockResolvedValue(resultOf([violation]));
    const screenshot = new Uint8Array([137, 80, 78, 71]);
    const outDir = tempDir();
    const a11y = createNativeA11y({ outDir });

    const findings = await a11y.scanScreen(androidInput({ screenshot }));

    expect(findings).toEqual([violation]);
    expect(findings[0]).toMatchObject({ ruleId: 'native/missing-label', tier: 'violation' });
    expect(androidMock).toHaveBeenCalledWith(ANDROID_SOURCE, { scale: 2.625 });
    expect(iosMock).not.toHaveBeenCalled();
    expect(scanMock).toHaveBeenCalledTimes(1);
    const [captures, options] = scanMock.mock.calls[0] ?? [];
    expect(options).toEqual({ config: resolveConfig({}), outDir });
    expect(captures).toHaveLength(1);
    expect(captures?.[0]).toEqual({
      platform: 'android',
      appId: APP,
      screen: 'missing-label',
      url: url('missing-label'),
      device: 'Pixel 8',
      default: {
        platform: 'android',
        root: androidTree,
        screen: { width: 411.43, height: 914.29 },
        scale: 2.625,
        screenshot,
        orientation: 'portrait',
        fontScale: 1,
      },
      fontScaled: [],
    });
  });

  it('parses iOS page source without a scale and fills the defaults', async () => {
    const a11y = createNativeA11y();
    await a11y.scanScreen({ platform: 'ios', appId: APP, screen: 'home', source: IOS_SOURCE });

    expect(iosMock).toHaveBeenCalledWith(IOS_SOURCE);
    expect(androidMock).not.toHaveBeenCalled();
    const [captures, options] = scanMock.mock.calls[0] ?? [];
    expect(options?.outDir).toBe('.clear-a11y');
    const capture = captures?.[0];
    expect(capture).toMatchObject({ platform: 'ios', device: 'device', url: url('home') });
    expect(capture?.default).toMatchObject({ scale: 1, screen: { width: 393, height: 852 } });
    expect(capture?.default.screenshot).toBeUndefined();
    expect(capture?.landscape).toBeUndefined();
    expect(capture?.keyboard).toBeUndefined();
  });

  it('passes the resolved config, so options in `config` reach the scan', async () => {
    const a11y = createNativeA11y({ config: { timeoutMs: 5000, native: { audit: false } } });
    await a11y.scanScreen(androidInput());
    const options = scanMock.mock.calls[0]?.[1];
    expect(options?.config).toEqual(resolveConfig({ timeoutMs: 5000, native: { audit: false } }));
    expect(options?.config.native.audit).toBe(false);
  });

  it('rejects an invalid config when it is created', () => {
    expect(() => createNativeA11y({ config: { timeoutMs: -1 } })).toThrow();
  });

  it('wraps page source the parser cannot read in an error that names the screen', async () => {
    androidMock.mockImplementation(() => {
      throw new Error('unexpected end of input');
    });
    await expect(createNativeA11y().scanScreen(androidInput())).rejects.toThrow(
      'Clear A11Y could not read the android page source of screen "missing-label": unexpected end of input',
    );
    expect(scanMock).not.toHaveBeenCalled();
  });

  const invalid: Array<[Partial<ScreenInput>, RegExp]> = [
    [{ screen: '  ' }, /screen name/],
    [{ appId: '' }, /appId/],
    [{ scale: 0 }, /scale must be a positive number/],
    [{ scale: -2 }, /scale must be a positive number/],
    [{ scale: Number.NaN }, /scale must be a positive number/],
    [{ platform: 'windows' as never }, /platform must be "android" or "ios"/],
  ];
  it.each(invalid)('rejects invalid input %o before scanning', async (over, message) => {
    await expect(createNativeA11y().scanScreen(androidInput(over))).rejects.toThrow(message);
    expect(scanMock).not.toHaveBeenCalled();
  });

  it('propagates scan failures', async () => {
    scanMock.mockRejectedValue(new Error('engine crashed'));
    await expect(createNativeA11y().scanScreen(androidInput())).rejects.toThrow('engine crashed');
  });
});

describe('buildCapture and screenSize', () => {
  it('uses the extent of the visible nodes when the root has no size, and marks wide screens landscape', () => {
    androidMock.mockReturnValue(
      node('0', { bounds: { x: 0, y: 0, width: 0, height: 0 } }, [
        node('0/0', { bounds: { x: 0, y: 0, width: 800, height: 360 } }),
        node('0/1', { bounds: { x: 0, y: 0, width: 5000, height: 5000 }, visible: false }),
      ]),
    );
    const capture = buildCapture(androidInput({ scale: 1 }));
    expect(capture.default.screen).toEqual({ width: 800, height: 360 });
    expect(capture.default.orientation).toBe('landscape');
  });

  it('trims the names and encodes the screen in the URL', () => {
    const capture = buildCapture(androidInput({ screen: ' cart / checkout ', appId: ` ${APP} ` }));
    expect(capture.screen).toBe('cart / checkout');
    expect(capture.appId).toBe(APP);
    expect(capture.url).toBe(`app://${APP}/cart%20%2F%20checkout`);
  });

  it('drops an empty screenshot', () => {
    expect(buildCapture(androidInput({ screenshot: new Uint8Array() })).default.screenshot).toBe(
      undefined,
    );
  });

  it('reads the size from the root when it has one', () => {
    expect(screenSize(node('0', { bounds: { x: 0, y: 0, width: 390, height: 844 } }))).toEqual({
      width: 390,
      height: 844,
    });
  });
});

describe('createNativeA11y().findings', () => {
  it('deduplicates findings across screens and repeated scans, keeping the most confident copy', async () => {
    const a = finding('id=cart_button');
    const sure = { ...a, confidence: 1 };
    const b = finding('id=more_1', 'needs-review', {
      ruleId: 'native/duplicate-label',
      wcag: ['2.4.6'],
      page: { url: url('duplicate-label'), state: 'default', viewport: 'Pixel 8' },
    });
    scanMock
      .mockResolvedValueOnce(resultOf([a]))
      .mockResolvedValueOnce(resultOf([b]))
      .mockResolvedValueOnce(resultOf([sure, b]));
    const a11y = createNativeA11y();
    await a11y.scanScreen(androidInput());
    await a11y.scanScreen(androidInput({ screen: 'duplicate-label' }));
    await a11y.scanScreen(androidInput());

    const all = a11y.findings();
    expect(all.map((f) => f.id)).toEqual([a.id, b.id]);
    expect(all.find((f) => f.id === a.id)?.confidence).toBe(1);
  });

  it('is empty before any scan', () => {
    expect(createNativeA11y().findings()).toEqual([]);
  });
});

describe('createNativeA11y().expectNoViolations', () => {
  const v = finding('id=v', 'violation');
  const l = finding('id=l', 'likely', { ruleId: 'native/target-size', wcag: ['2.5.8'] });
  const r = finding('id=r', 'needs-review', { ruleId: 'native/swipe-order', wcag: ['1.3.2'] });

  const scanned = async (options: Parameters<typeof createNativeA11y>[0] = {}) => {
    scanMock.mockResolvedValue(resultOf([v, l, r]));
    const a11y = createNativeA11y(options);
    await a11y.scanScreen(androidInput());
    return a11y;
  };

  it('fails on violations by default and lists them', async () => {
    const a11y = await scanned();
    expect(() => a11y.expectNoViolations()).toThrow(
      [
        'Clear A11Y found 1 accessibility violation:',
        '  - [violation] native/missing-label (WCAG 4.1.2) id=v',
        '    The button has no accessibility label, so screen readers announce only "button".',
        `    on ${url('missing-label')}`,
      ].join('\n'),
    );
  });

  it('passes when nothing reaches the threshold', async () => {
    scanMock.mockResolvedValue(resultOf([l, r]));
    const a11y = createNativeA11y();
    await a11y.scanScreen(androidInput());
    expect(() => a11y.expectNoViolations()).not.toThrow();
  });

  it('follows the tier order for lower thresholds', async () => {
    const likely = await scanned({ failOn: 'likely' });
    expect(() => likely.expectNoViolations()).toThrow(/found 2 accessibility findings at "likely"/);
    const review = await scanned({ failOn: 'needs-review' });
    expect(() => review.expectNoViolations()).toThrow(/found 3 accessibility findings/);
  });

  it('uses config.failOn when failOn is not given, and failOn over config', async () => {
    const fromConfig = await scanned({ config: { failOn: 'likely' } });
    expect(() => fromConfig.expectNoViolations()).toThrow(/found 2/);
    const explicit = await scanned({ config: { failOn: 'likely' }, failOn: 'violation' });
    expect(() => explicit.expectNoViolations()).toThrow(/found 1 accessibility violation/);
  });

  it('never fails with failOn "off", and never reads the baseline then', async () => {
    const dir = tempDir();
    const a11y = await scanned({ failOn: 'off', baseline: dir });
    // `dir` is a directory: reading it as a baseline would throw.
    expect(() => a11y.expectNoViolations()).not.toThrow();
  });

  it('checks the findings it is given instead of every scanned finding', async () => {
    const a11y = await scanned();
    expect(() => a11y.expectNoViolations([l, r])).not.toThrow();
    expect(() => a11y.expectNoViolations([v])).toThrow(/id=v/);
    expect(() => createNativeA11y().expectNoViolations()).not.toThrow();
  });

  it('ignores findings already in the baseline report', async () => {
    const file = join(tempDir(), 'report.json');
    writeFileSync(file, JSON.stringify(resultOf([v])));
    const a11y = await scanned({ baseline: file, failOn: 'likely' });
    expect(() => a11y.expectNoViolations()).toThrow(/found 1 accessibility finding at "likely"/);
    expect(() => a11y.expectNoViolations()).toThrow(/id=l/);
    expect(() => a11y.expectNoViolations([v])).not.toThrow();
  });

  it('treats a missing baseline file as no baseline', async () => {
    const a11y = await scanned({ baseline: join(tempDir(), 'missing.json') });
    expect(() => a11y.expectNoViolations()).toThrow(/found 1 accessibility violation/);
  });
});

describe('failingFindings and describeFailures', () => {
  const v = finding('id=v', 'violation');
  const l = finding('id=l', 'likely');
  const r = finding('id=r', 'needs-review');

  it('keeps findings at or above the threshold that are not in the baseline', () => {
    expect(failingFindings([v, l, r], 'violation')).toEqual([v]);
    expect(failingFindings([v, l, r], 'likely')).toEqual([v, l]);
    expect(failingFindings([v, l, r], 'needs-review')).toEqual([v, l, r]);
    expect(failingFindings([v, l, r], 'off')).toEqual([]);
    expect(failingFindings([v, l], 'likely', new Set([v.id]))).toEqual([l]);
  });

  it('lists at most 20 findings, names non-default states and counts the rest', () => {
    const many = Array.from({ length: 23 }, (_, i) =>
      finding(`id=b${i}`, 'violation', {
        page: { url: url('home'), state: 'tap:id=menu', viewport: 'Pixel 8' },
      }),
    );
    const text = describeFailures(many, 'violation');
    expect(text.split('\n')[0]).toBe('Clear A11Y found 23 accessibility violations:');
    expect(text).toContain('id=b0 [tap:id=menu]');
    expect(text).toContain('id=b19');
    expect(text).not.toContain('id=b20');
    expect(text).toMatch(/\.\.\.and 3 more\.$/);
  });
});

describe('mergeScanResults', () => {
  it('merges pages by URL and viewport, deduplicates errors, resolved and checked records', () => {
    const f = finding('id=cart_button');
    const error = {
      url: url('home'),
      state: 'default',
      viewport: 'Pixel 8',
      engine: 'engine-native',
      message: 'm',
    };
    const pass = {
      ruleId: 'native/missing-label',
      wcag: ['4.1.2'],
      engine: 'engine-native',
      page: { url: url('home'), state: 'default', viewport: 'Pixel 8' },
      selector: 'id=ok',
    };
    const merged = mergeScanResults(
      [
        resultOf([f], {
          targets: [APP],
          pages: [{ url: url('home'), viewport: 'Pixel 8', states: ['default'] }],
          errors: [error],
        }),
        resultOf([f], {
          targets: [APP, 'com.example.other'],
          pages: [
            { url: url('home'), viewport: 'Pixel 8', states: ['tap:id=menu', 'default'] },
            { url: url('home'), viewport: 'Pixel 8 · text 200%', states: ['default'] },
          ],
          errors: [{ ...error }],
          checked: [pass],
        }),
      ],
      { startedAt: 'start', finishedAt: 'end' },
    );
    expect(merged).toMatchObject({
      schemaVersion: 1,
      tool: { name: 'clear-a11y' },
      startedAt: 'start',
      finishedAt: 'end',
      targets: [APP, 'com.example.other'],
      pages: [
        { url: url('home'), viewport: 'Pixel 8', states: ['default', 'tap:id=menu'] },
        { url: url('home'), viewport: 'Pixel 8 · text 200%', states: ['default'] },
      ],
      findings: [f],
      errors: [error],
      resolved: [],
      checked: [pass],
    });
    expect(merged.summary).toEqual(summarize([f], []));
  });

  it('carries incompletePages (deduped) and the union of incompleteFamilies in family order', () => {
    const view = { url: url('home'), state: 'default', viewport: 'Pixel 8' };
    const cap = {
      ...view,
      engine: 'engine-native',
      reason: 'cap' as const,
      ruleId: 'native/focus-order',
    };
    const ai = { ...view, engine: 'ai-native-label-quality', reason: 'incomplete' as const };
    const merged = mergeScanResults(
      [
        resultOf([], { incompletePages: [cap], incompleteFamilies: ['persona'] }),
        resultOf([], { incompletePages: [ai, cap], incompleteFamilies: ['persona', 'ai'] }),
        resultOf([]),
      ],
      { startedAt: 's', finishedAt: 'e' },
    );
    expect(merged.incompletePages).toEqual([ai, cap]);
    expect(merged.incompleteFamilies).toEqual(['ai', 'persona']);
    expect(ScanResultSchema.safeParse(merged).success).toBe(true);
  });

  it('omits checked records when there are none', () => {
    const merged = mergeScanResults([resultOf([])], { startedAt: 's', finishedAt: 'e' });
    expect(merged).not.toHaveProperty('incompletePages');
    expect(merged).not.toHaveProperty('incompleteFamilies');
    expect(merged).not.toHaveProperty('checked');
    expect(merged.summary.total).toBe(0);
  });
});

describe('createNativeA11y().writeReports', () => {
  it('writes every scanned screen into one JSON and HTML report by default', async () => {
    const a = finding('id=cart_button');
    const b = finding('id=close_small', 'likely', {
      ruleId: 'native/target-size',
      wcag: ['2.5.8'],
      page: { url: url('target-size'), state: 'default', viewport: 'Pixel 8' },
    });
    scanMock.mockResolvedValueOnce(resultOf([a])).mockResolvedValueOnce(
      resultOf([b, a], {
        pages: [{ url: url('target-size'), viewport: 'Pixel 8', states: ['default'] }],
      }),
    );
    const outDir = tempDir();
    const a11y = createNativeA11y({ outDir });
    await a11y.scanScreen(androidInput());
    await a11y.scanScreen(androidInput({ screen: 'target-size' }));

    const written = await a11y.writeReports();

    expect(written).toEqual([join(outDir, 'report.json'), join(outDir, 'report.html')]);
    const report = JSON.parse(readFileSync(join(outDir, 'report.json'), 'utf-8')) as ScanResult;
    expect(report.findings.map((f) => f.id)).toEqual([a.id, b.id]);
    expect(report.pages.map((p) => p.url)).toEqual([url('missing-label'), url('target-size')]);
    expect(report.targets).toEqual([APP]);
    expect(report.summary).toMatchObject({ total: 2, byTier: { violation: 1, likely: 1 } });
    expect(readFileSync(join(outDir, 'report.html'), 'utf-8')).toContain('native/missing-label');
  });

  it('writes only the formats asked for', async () => {
    const outDir = tempDir();
    const a11y = createNativeA11y({ outDir, formats: ['sarif'] });
    await a11y.scanScreen(androidInput());
    expect(await a11y.writeReports()).toEqual([join(outDir, 'report.sarif')]);
  });

  it('writes an empty report when nothing was scanned', async () => {
    const outDir = tempDir();
    await createNativeA11y({ outDir, formats: ['json'] }).writeReports();
    const report = JSON.parse(readFileSync(join(outDir, 'report.json'), 'utf-8')) as ScanResult;
    expect(report.findings).toEqual([]);
    expect(report.pages).toEqual([]);
    expect(report.summary.total).toBe(0);
  });
});
