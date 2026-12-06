import type { NativeNode } from '../types.js';
import {
  appScreenUrl,
  nativeSelector,
  nodeAt,
  screenReaderStops,
  snapshotViewport,
  toPixels,
  visibleText,
  walk,
} from './tree.js';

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

describe('appScreenUrl', () => {
  it('builds app://<appId>/<screen> and encodes the screen name', () => {
    expect(appScreenUrl('com.example.shop', 'settings')).toBe('app://com.example.shop/settings');
    expect(appScreenUrl('com.example', 'a b/c')).toBe('app://com.example/a%20b%2Fc');
  });
});

describe('snapshotViewport', () => {
  it('is just the device at default text size in portrait', () => {
    expect(snapshotViewport('Pixel 8', { fontScale: 1, orientation: 'portrait' })).toBe('Pixel 8');
  });
  it('adds text size and orientation when they differ', () => {
    expect(snapshotViewport('Pixel 8', { fontScale: 2, orientation: 'landscape' })).toBe(
      'Pixel 8 · text 200% · landscape',
    );
    expect(snapshotViewport('iPhone 15', { fontScale: 1.35, orientation: 'portrait' })).toBe(
      'iPhone 15 · text 135%',
    );
  });
});

describe('nativeSelector', () => {
  it('prefers the developer id', () => {
    expect(nativeSelector({ id: 'buy', type: 'X', path: '0/1' })).toBe('id=buy');
  });
  it('falls back to type and path', () => {
    expect(nativeSelector({ type: 'XCUIElementTypeButton', path: '0/1' })).toBe(
      'XCUIElementTypeButton@0/1',
    );
  });
});

describe('tree helpers', () => {
  const tree = node('0', {}, [
    node('0/0', { accessible: true, text: 'Title', label: 'Title' }),
    node('0/1', { accessible: true, visible: false, text: 'Hidden' }),
    node('0/2', { accessible: true, actionable: true, label: 'Buy' }, [
      node('0/2/0', { text: 'Buy now' }),
    ]),
  ]);

  it('walks depth-first, root first', () => {
    expect(walk(tree).map((n) => n.path)).toEqual(['0', '0/0', '0/1', '0/2', '0/2/0']);
  });
  it('finds nodes by path, or undefined', () => {
    expect(nodeAt(tree, '0/2')?.label).toBe('Buy');
    expect(nodeAt(tree, '9')).toBeUndefined();
  });
  it('lists screen reader stops: accessible and visible only', () => {
    expect(screenReaderStops(tree).map((n) => n.path)).toEqual(['0/0', '0/2']);
  });
  it('collects visible text of a subtree, skipping hidden nodes', () => {
    expect(visibleText(tree)).toBe('Title Buy now');
    expect(visibleText(node('x'))).toBe('');
  });
});

describe('toPixels', () => {
  it('scales and rounds outward', () => {
    expect(toPixels({ x: 1.5, y: 2, width: 10, height: 4.2 }, 2)).toEqual({
      x: 3,
      y: 4,
      width: 20,
      height: 9,
    });
  });
  it('clamps negative origins to zero', () => {
    expect(toPixels({ x: -5, y: -1, width: 10, height: 10 }, 1)).toEqual({
      x: 0,
      y: 0,
      width: 5,
      height: 9,
    });
  });
});
