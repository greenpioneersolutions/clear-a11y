import {
  createFinding,
  decideRetestStatus,
  resolveConfig,
  type Finding,
  type FindingInput,
  type ScannedPage,
} from '@clear-a11y/core';
import type { NativeNode, NativeSnapshot, ScreenCapture } from '@clear-a11y/device';
import {
  appRetestConfig,
  appRetestFacts,
  createAppElementIndex,
  platformOfDevice,
  viewportVariant,
  type AppElementIndex,
} from './app.js';

const PIXEL = 'Pixel 8 (Android 15)';
const URL = 'app://org.example/cart';

const node = (over: Partial<NativeNode> = {}, children: NativeNode[] = []): NativeNode => ({
  path: '0',
  type: 'android.widget.FrameLayout',
  role: 'none',
  label: '',
  text: '',
  bounds: { x: 0, y: 0, width: 400, height: 800 },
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

const snapshot = (root: NativeNode, over: Partial<NativeSnapshot> = {}): NativeSnapshot => ({
  platform: 'android',
  root,
  screen: { width: 400, height: 800 },
  scale: 2,
  orientation: 'portrait',
  fontScale: 1,
  ...over,
});

/** The cart screen with a checkout button (id=checkout) unless `ids` says otherwise. */
function captureOf(over: Partial<ScreenCapture> = {}, ids: string[] = ['checkout']): ScreenCapture {
  const root = node(
    {},
    ids.map((id, i) => node({ path: `0/${i}`, id, type: 'android.widget.Button' })),
  );
  return {
    platform: 'android',
    appId: 'org.example',
    screen: 'cart',
    url: URL,
    device: PIXEL,
    default: snapshot(root),
    fontScaled: [],
    ...over,
  };
}

const finding = (over: Partial<FindingInput> = {}): Finding =>
  createFinding({
    ruleId: 'native/missing-label',
    wcag: ['4.1.2'],
    tier: 'violation',
    confidence: 0.9,
    engine: 'engine-native',
    page: { url: URL, state: 'default', viewport: PIXEL },
    target: { selector: 'id=checkout', role: 'button' },
    message: 'The checkout button has no accessibility label.',
    ...over,
  });

const page = (over: Partial<ScannedPage> = {}): ScannedPage => ({
  url: URL,
  viewport: PIXEL,
  states: ['default'],
  ...over,
});

function indexOf(...captures: [ScreenCapture, string?][]): AppElementIndex {
  const index = createAppElementIndex();
  for (const [capture, state] of captures) index.add(capture, state ?? 'default');
  return index;
}

/** The retest status of `previous` against a new scan. */
function statusOf(
  previous: Finding,
  scan: {
    current?: Finding[];
    pages?: ScannedPage[];
    elements?: AppElementIndex;
    engineRan?: boolean;
    previousAll?: Finding[];
  } = {},
) {
  const facts = appRetestFacts(previous, {
    current: scan.current ?? [],
    pages: scan.pages ?? [page()],
    elements: scan.elements ?? indexOf([captureOf()]),
    engineRan: () => scan.engineRan ?? true,
    previousAll: scan.previousAll ?? [previous],
  });
  return { facts, ...decideRetestStatus(previous, facts) };
}

describe('viewportVariant and platformOfDevice', () => {
  it('splits the snapshot part off a native viewport label', () => {
    expect(viewportVariant(PIXEL)).toBe('');
    expect(viewportVariant(`${PIXEL} · text 200%`)).toBe('text 200%');
    expect(viewportVariant(`${PIXEL} · text 200% · landscape`)).toBe('text 200% · landscape');
  });

  it('reads the platform from a device label', () => {
    expect(platformOfDevice(PIXEL)).toBe('android');
    expect(platformOfDevice('iPhone 16 (iOS 18.2) · landscape')).toBe('ios');
    expect(platformOfDevice('Pixel 8')).toBeUndefined();
  });
});

describe('appRetestFacts', () => {
  it('is still open when the same rule fires on the same element', () => {
    const before = finding();
    const after = finding({ confidence: 0.95 });
    const r = statusOf(before, { current: [after] });
    expect(r.status).toBe('still-open');
    expect(r.facts.sameRule).toEqual([after]);
  });

  it('matches on another device of the same platform', () => {
    const before = finding();
    const after = finding({
      page: { url: URL, state: 'default', viewport: 'Pixel 9 (Android 16)' },
    });
    const r = statusOf(before, {
      current: [after],
      pages: [page({ viewport: 'Pixel 9 (Android 16)' })],
    });
    expect(r.status).toBe('still-open');
  });

  it('is resolved when the rule no longer fires and the element is still there', () => {
    const r = statusOf(finding());
    expect(r.status).toBe('resolved');
    expect(r.facts).toMatchObject({ locatedBy: 'selector', currentSelector: 'id=checkout' });
  });

  it('asks whether the element was removed when it is gone from the screen', () => {
    const r = statusOf(finding(), { elements: indexOf([captureOf({}, ['pay'])]) });
    expect(r.status).toBe('element-removed');
    expect(r.question).toMatch(/Was it removed/);
  });

  it('locates screen-level findings by their screen', () => {
    const r = statusOf(
      finding({
        ruleId: 'native/orientation-lock',
        wcag: ['1.3.4'],
        target: { selector: 'screen' },
      }),
    );
    expect(r.status).toBe('resolved');
  });

  it('is changed when another rule now fires on the element, but not for rules already known there', () => {
    const before = finding();
    const known = finding({ ruleId: 'native/target-size', wcag: ['2.5.8'] });
    const fresh = finding({ ruleId: 'native/contrast', wcag: ['1.4.3'] });
    expect(statusOf(before, { current: [known], previousAll: [before, known] }).status).toBe(
      'resolved',
    );
    const r = statusOf(before, { current: [known, fresh], previousAll: [before, known] });
    expect(r.status).toBe('changed');
    expect(r.facts.otherRules).toEqual([fresh]);
  });

  it('is not verifiable when the screen was not scanned again', () => {
    const r = statusOf(finding(), { pages: [page({ url: 'app://org.example/home' })] });
    expect(r.status).toBe('not-verifiable');
    expect(r.note).toMatch(/"cart" was not part of this scan/);
  });

  it('is not verifiable when the screen failed', () => {
    const r = statusOf(finding(), { pages: [page({ error: 'capturing cart timed out' })] });
    expect(r.status).toBe('not-verifiable');
    expect(r.note).toMatch(/timed out/);
  });

  it('is not verifiable when the earlier report scanned the other platform', () => {
    const r = statusOf(finding(), { pages: [page({ viewport: 'iPhone 16 (iOS 18.2)' })] });
    expect(r.status).toBe('not-verifiable');
    expect(r.note).toMatch(/scanned Android, this scan ran on iPhone 16/);
  });

  it('is not verifiable when the engine did not run', () => {
    expect(statusOf(finding(), { engineRan: false }).status).toBe('not-verifiable');
  });

  it('is not verifiable at a text size this scan did not capture, and matches it when it did', () => {
    const big = `${PIXEL} · text 200%`;
    const before = finding({
      ruleId: 'native/text-scaling',
      wcag: ['1.4.4'],
      page: { url: URL, state: 'default', viewport: big },
    });
    const missing = statusOf(before);
    expect(missing.status).toBe('not-verifiable');
    expect(missing.note).toMatch(/text 200%/);

    const scaled = captureOf();
    scaled.fontScaled = [snapshot(scaled.default.root, { fontScale: 2 })];
    expect(statusOf(before, { elements: indexOf([scaled]) }).status).toBe('resolved');
    // A default-size finding of the same rule is a different snapshot: it does not count.
    expect(
      statusOf(before, {
        elements: indexOf([scaled]),
        current: [finding({ ruleId: 'native/text-scaling', wcag: ['1.4.4'] })],
      }).status,
    ).toBe('resolved');
  });

  it('is not verifiable for keyboard rules when the screen was not walked with a keyboard', () => {
    const before = finding({ ruleId: 'native/focus-visible', wcag: ['2.4.7'] });
    const r = statusOf(before);
    expect(r.status).toBe('not-verifiable');
    expect(r.note).toMatch(/native\.keyboard/);
    const walked = captureOf({ keyboard: { stops: [] } as unknown as ScreenCapture['keyboard'] });
    expect(statusOf(before, { elements: indexOf([walked]) }).status).toBe('resolved');
  });

  it('is not verifiable for the platform audit when it did not run', () => {
    const r = statusOf(finding({ ruleId: 'native/platform-audit', tier: 'likely' }));
    expect(r.status).toBe('not-verifiable');
    expect(r.note).toMatch(/native\.audit/);
  });

  it('is not verifiable when an explored state was not reached again', () => {
    const before = finding({ page: { url: URL, state: 'tap:id=open_menu', viewport: PIXEL } });
    const r = statusOf(before);
    expect(r.status).toBe('not-verifiable');
    expect(r.note).toMatch(/could not be opened again/);
    const reached = statusOf(before, {
      elements: indexOf([captureOf(), 'default'], [captureOf(), 'tap:id=open_menu']),
    });
    expect(reached.status).toBe('resolved');
  });
});

describe('appRetestConfig', () => {
  const previous = {
    targets: ['org.example'],
    pages: [{ url: URL, viewport: PIXEL, states: ['default'] }],
  };

  it('takes the app id and platform from the earlier report when the config has none', () => {
    const config = appRetestConfig(
      resolveConfig({ native: { screens: ['myapp://cart'] } }),
      previous,
    );
    expect(config.native).toMatchObject({
      appId: 'org.example',
      platform: 'android',
      screens: ['myapp://cart'],
    });
  });

  it('reads an app:// target and keeps what the config sets', () => {
    const fromTarget = appRetestConfig(resolveConfig({}), {
      targets: ['app://org.other/cart'],
      pages: [],
    });
    expect(fromTarget.native.appId).toBe('org.other');
    const configured = appRetestConfig(
      resolveConfig({ native: { appId: 'com.mine', platform: 'ios' } }),
      previous,
    );
    expect(configured.native).toMatchObject({ appId: 'com.mine', platform: 'ios' });
  });
});
