import type { Rect } from '@clear-a11y/core';
import type { NativeNode, ScreenCapture } from '@clear-a11y/device';
import {
  MAX_NATIVE_LABEL_CANDIDATES,
  selectNativeLabelCandidates,
  snapshotCropper,
} from './candidates.js';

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
  bounds: { x: 0, y: 0, width: 48, height: 48 },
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

const button = (path: string, label: string, over: Partial<NativeNode> = {}): NativeNode =>
  node(path, {
    type: 'android.widget.Button',
    role: 'button',
    label,
    accessible: true,
    actionable: true,
    focusable: true,
    ...over,
  });

const text = (path: string, value: string, over: Partial<NativeNode> = {}): NativeNode =>
  node(path, {
    type: 'android.widget.TextView',
    role: 'text',
    label: value,
    text: value,
    accessible: true,
    ...over,
  });

const captureOf = (children: NativeNode[], screenshot?: Uint8Array): ScreenCapture => ({
  platform: 'android',
  appId: 'org.example.shop',
  screen: 'cart',
  url: 'app://org.example.shop/cart',
  device: 'Pixel 8 (Android 15)',
  default: {
    platform: 'android',
    root: node('0', { type: 'android.widget.FrameLayout' }, children),
    screen: { width: 400, height: 800 },
    scale: 2,
    orientation: 'portrait',
    fontScale: 1,
    ...(screenshot ? { screenshot } : {}),
  },
  fontScaled: [],
});

/** A cart screen with two candidates and every kind of node the selection must skip. */
const cartScreen = (): ScreenCapture =>
  captureOf([
    text('0/0', 'Your cart', { role: 'header' }),
    node('0/1', {
      type: 'android.widget.ImageView',
      role: 'image',
      label: 'Blue T-shirt',
      id: 'product_photo',
      accessible: true,
      bounds: { x: 10, y: 20, width: 100, height: 120 },
    }),
    button('0/2', 'Button', { id: 'add_button' }),
    text('0/3', 'Price: $20'),
    button('0/4', ''), // no label: native/missing-label's job, nothing to judge
    button('0/5', 'Checkout', { visible: false }), // off screen
    button('0/6', 'Hidden helper', { accessible: false }), // screen readers skip it
    text('0/7', 'Total'), // not actionable and not an image
    button('0/8', '   '), // blank label
  ]);

describe('selectNativeLabelCandidates', () => {
  it('picks accessible, visible, labeled controls and images in reading order', () => {
    const picked = selectNativeLabelCandidates(cartScreen());
    expect(picked.map((c) => c.selector)).toEqual(['id=product_photo', 'id=add_button']);
    expect(picked.map((c) => c.node.path)).toEqual(['0/1', '0/2']);
  });

  it('sends the label, role, visible text, id and nearby labels to the model', () => {
    const [, add] = selectNativeLabelCandidates(cartScreen());
    expect(add!.input).toEqual({
      label: 'Button',
      role: 'button',
      visibleText: '',
      id: 'add_button',
      nearbyText: ['Your cart', 'Blue T-shirt', 'Price: $20', 'Total'],
    });
  });

  it('uses the drawn text of a control and its children as visible text', () => {
    const submit = button('0/0', 'Submit form', {
      children: [text('0/0/0', 'Send', { accessible: false })],
    });
    const [send] = selectNativeLabelCandidates(captureOf([submit]));
    expect(send!.input['visibleText']).toBe('Send');
    expect(send!.input['id']).toBe('');
    expect(send!.selector).toBe('android.widget.Button@0/0');
  });

  it('takes up to three labels before and after, skipping unlabeled stops', () => {
    const buttons = Array.from({ length: 12 }, (_, i) => button(`0/${i}`, `Item ${i}`));
    buttons[8] = button('0/8', ''); // unlabeled stop after the candidate: skipped
    const picked = selectNativeLabelCandidates(captureOf(buttons));
    const six = picked.find((c) => c.input.label === 'Item 6')!;
    expect(six.input.nearbyText).toEqual([
      'Item 3',
      'Item 4',
      'Item 5',
      'Item 7',
      'Item 9',
      'Item 10',
    ]);
    const first = picked.find((c) => c.input.label === 'Item 0')!;
    expect(first.input.nearbyText).toEqual(['Item 1', 'Item 2', 'Item 3']);
    const last = picked.find((c) => c.input.label === 'Item 11')!;
    expect(last.input.nearbyText).toEqual(['Item 7', 'Item 9', 'Item 10']);
  });

  it("leaves the candidate's own children and parents out of its nearby text", () => {
    const profile = button('0/0', 'Profile', {
      children: [node('0/0/0', { role: 'image', label: 'Avatar', accessible: true, id: 'avatar' })],
    });
    const picked = selectNativeLabelCandidates(captureOf([profile, text('0/1', 'Settings')]));
    expect(picked.map((c) => c.input.label)).toEqual(['Profile', 'Avatar']);
    expect(picked[0]!.input.nearbyText).toEqual(['Settings']);
    expect(picked[1]!.input.nearbyText).toEqual(['Settings']);
  });

  it(`returns at most ${MAX_NATIVE_LABEL_CANDIDATES} candidates, or the given limit`, () => {
    const many = captureOf(Array.from({ length: 30 }, (_, i) => button(`0/${i}`, `Item ${i}`)));
    const picked = selectNativeLabelCandidates(many);
    expect(MAX_NATIVE_LABEL_CANDIDATES).toBe(20);
    expect(picked).toHaveLength(20);
    expect(picked[0]!.input.label).toBe('Item 0');
    expect(picked[19]!.input.label).toBe('Item 19');
    expect(selectNativeLabelCandidates(many, { limit: 5 })).toHaveLength(5);
    expect(selectNativeLabelCandidates(many, { limit: 50 })).toHaveLength(20);
    expect(selectNativeLabelCandidates(many, { limit: 0 })).toEqual([]);
  });

  it('calls capped once when the limit dropped a candidate, not when the screen has exactly the limit', () => {
    const buttons = (n: number) =>
      captureOf(Array.from({ length: n }, (_, i) => button(`0/${i}`, `Item ${i}`)));
    const cappedCalls = (n: number, limit?: number) => {
      let calls = 0;
      const picked = selectNativeLabelCandidates(buttons(n), {
        ...(limit === undefined ? {} : { limit }),
        capped: () => calls++,
      });
      return [picked.length, calls];
    };
    expect(cappedCalls(19)).toEqual([19, 0]);
    expect(cappedCalls(MAX_NATIVE_LABEL_CANDIDATES)).toEqual([20, 0]);
    expect(cappedCalls(MAX_NATIVE_LABEL_CANDIDATES + 1)).toEqual([20, 1]);
    expect(cappedCalls(30)).toEqual([20, 1]);
    expect(cappedCalls(6, 5)).toEqual([5, 1]);
    expect(cappedCalls(5, 5)).toEqual([5, 0]);
  });

  it('does not count stops it would skip anyway toward the cap', () => {
    let calls = 0;
    const screen = captureOf([
      ...Array.from({ length: 20 }, (_, i) => button(`0/${i}`, `Item ${i}`)),
      button('0/20', ''),
      text('0/21', 'Just text'),
    ]);
    expect(selectNativeLabelCandidates(screen, { capped: () => calls++ })).toHaveLength(20);
    expect(calls).toBe(0);
  });

  it('returns nothing for a screen without labeled controls', () => {
    expect(selectNativeLabelCandidates(captureOf([]))).toEqual([]);
    expect(
      selectNativeLabelCandidates(captureOf([button('0/0', ''), text('0/1', 'Just text')])),
    ).toEqual([]);
  });

  it('clips very long labels and text', () => {
    const long = 'x'.repeat(1_000);
    const [c] = selectNativeLabelCandidates(captureOf([button('0/0', long)]));
    expect(c!.input.label.length).toBeLessThanOrEqual(300);
    expect(c!.input.label.endsWith('…')).toBe(true);
  });

  it('attaches a crop of each node when a cropper is given', () => {
    const crop = vi.fn((b: Rect) => new Uint8Array([b.x, b.y, b.width, b.height]));
    const picked = selectNativeLabelCandidates(cartScreen(), { crop });
    expect(crop).toHaveBeenCalledTimes(2);
    expect(crop).toHaveBeenNthCalledWith(1, { x: 10, y: 20, width: 100, height: 120 });
    expect(picked[0]!.crop).toEqual(new Uint8Array([10, 20, 100, 120]));
    expect(picked[1]!.crop).toEqual(new Uint8Array([0, 0, 48, 48]));
  });

  it('has no crop without a cropper or when cropping gives nothing', () => {
    expect(selectNativeLabelCandidates(cartScreen()).every((c) => c.crop === undefined)).toBe(true);
    const picked = selectNativeLabelCandidates(cartScreen(), { crop: () => undefined });
    expect(picked.every((c) => !('crop' in c))).toBe(true);
  });
});

describe('snapshotCropper', () => {
  it('is undefined when the snapshot has no screenshot', () => {
    expect(snapshotCropper({ scale: 2 })).toBeUndefined();
    expect(snapshotCropper({ scale: 2, screenshot: new Uint8Array() })).toBeUndefined();
  });

  it('gives no crop, and does not throw, when the screenshot cannot be decoded', () => {
    const errors: unknown[] = [];
    const crop = snapshotCropper({ scale: 2, screenshot: new Uint8Array([1, 2, 3, 4]) }, (err) =>
      errors.push(err),
    );
    expect(crop).toBeTypeOf('function');
    expect(crop!({ x: 0, y: 0, width: 10, height: 10 })).toBeUndefined();
    expect(crop!({ x: 5, y: 5, width: 10, height: 10 })).toBeUndefined();
    // The screenshot is decoded (and fails) once, not once per node.
    expect(errors).toHaveLength(1);
  });
});
