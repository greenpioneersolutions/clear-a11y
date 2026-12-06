import { resolveConfig, type RuleMeta } from '@clear-a11y/core';
import type { NativeNode, ScreenContext } from '@clear-a11y/device';
import { describeNode, nativeFinding } from './finding.js';

const noop = (): void => undefined;

const rule: RuleMeta = {
  id: 'native/example',
  engine: 'engine-native',
  wcag: ['4.1.2'],
  tier: 'violation',
  title: 'Example',
  description: 'Example rule.',
  fix: 'Fix it.',
};

const node: NativeNode = {
  path: '0/1',
  type: 'android.widget.Button',
  role: 'button',
  label: 'Buy',
  text: 'Buy now',
  id: 'buy',
  bounds: { x: 1.4, y: 2, width: 40, height: 20.6 },
  accessible: true,
  actionable: true,
  focusable: true,
  focused: false,
  enabled: true,
  visible: true,
  attributes: {},
  children: [],
};

const snapshot = {
  platform: 'android' as const,
  root: node,
  screen: { width: 400, height: 800 },
  scale: 2,
  orientation: 'portrait' as const,
  fontScale: 1,
};

const ctx: ScreenContext = {
  capture: {
    platform: 'android',
    appId: 'org.example',
    screen: 'home',
    url: 'app://org.example/home',
    device: 'Pixel 8',
    default: snapshot,
    fontScaled: [],
  },
  state: 'default',
  config: resolveConfig({}),
  log: { debug: noop, info: noop, warn: noop, error: noop },
  artifacts: { save: async () => 'x.png' },
};

describe('describeNode', () => {
  it('summarizes type, role, label, text, id and rounded bounds', () => {
    expect(describeNode(node)).toBe(
      'android.widget.Button role=button label="Buy" text="Buy now" id=buy bounds=1,2,40x21',
    );
  });
});

describe('nativeFinding', () => {
  it('reports on the app URL with the device viewport and the node selector', () => {
    const f = nativeFinding(ctx, { rule, snapshot, node, message: 'Broken.', confidence: 0.9 });
    expect(f.page).toEqual({
      url: 'app://org.example/home',
      state: 'default',
      viewport: 'Pixel 8',
    });
    expect(f.target).toEqual({ selector: 'id=buy', role: 'button', name: 'Buy' });
    expect(f).toMatchObject({
      ruleId: 'native/example',
      tier: 'violation',
      wcag: ['4.1.2'],
      engine: 'engine-native',
      fix: 'Fix it.',
    });
    expect(f.evidence.axTree).toContain('role=button');
  });

  it('labels the viewport with text size and orientation', () => {
    const f = nativeFinding(ctx, {
      rule,
      snapshot: { fontScale: 2, orientation: 'landscape' },
      message: 'Clipped.',
      confidence: 0.8,
      tier: 'likely',
    });
    expect(f.page.viewport).toBe('Pixel 8 · text 200% · landscape');
    expect(f.target).toEqual({ selector: 'screen' });
  });

  it('gives the same id for the same rule, node, screen and viewport', () => {
    const a = nativeFinding(ctx, { rule, snapshot, node, message: 'a', confidence: 0.9 });
    const b = nativeFinding(ctx, { rule, snapshot, node, message: 'b', confidence: 0.5 });
    expect(a.id).toBe(b.id);
  });

  it('requires a question for needs-review', () => {
    expect(() =>
      nativeFinding(ctx, {
        rule,
        snapshot,
        node,
        message: 'x',
        confidence: 0.5,
        tier: 'needs-review',
      }),
    ).toThrow(/question/);
  });
});
