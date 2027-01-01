import type { Page } from 'playwright';
import { memoryArtifactSink } from './artifacts.js';
import { decodePng, encodePng } from './png.js';
import {
  createScreenshotMasking,
  isMaskedInputType,
  markMaskedCopy,
  maskedArtifactSink,
  maskFieldSelector,
  ScreenshotMaskError,
  SCREENSHOT_MASK_ATTRIBUTE,
  SCREENSHOT_MASK_COLOR,
  scrollToShow,
  takeScreenshot,
  textMaskTargets,
  UNMASKED_INPUT_TYPES,
  viewportClip,
  type ClosedShadowHostMarker,
  type TextTree,
} from './screenshot-mask.js';
import { MaskCleanupError, type FrozenCapture, type FrozenCapturer } from './frozen-capture.js';
import type { PageContext, ScreenshotMasking } from './types.js';

/** A text tree from nested `[text | node]` lists: `node(...children)` builds an element. */
type Spec = string | Spec[];
function tree(spec: Spec[]): TextTree {
  const t: TextTree = {
    parents: [],
    starts: [],
    ends: [],
    texts: [],
    owners: [],
    truncated: false,
  };
  const visit = (children: Spec[], parent: number) => {
    const index = t.parents.length;
    t.parents.push(parent);
    t.starts.push(t.texts.length);
    t.ends.push(t.texts.length);
    for (const c of children) {
      if (typeof c === 'string') {
        t.texts.push(c);
        t.owners.push(index);
      } else visit(c, index);
    }
    t.ends[index] = t.texts.length;
  };
  visit(spec, -1);
  return t;
}

const SECRET = 'reader@example.test';
const has = (text: string) => text.toLowerCase().includes(SECRET);

/** A `width` × `height` PNG, every pixel `rgb`: by default what a 10 × 10 viewport's capture is. */
function solidPng(rgb: [number, number, number], width = 10, height = width): Buffer {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i);
  return encodePng({ width, height, data });
}
const BLACK_PNG = solidPng([0, 0, 0]);
const WHITE_PNG = solidPng([255, 255, 255]);

/** A black `size` × `size` PNG with the pixels in `dots` set to `rgb`. */
function dottedPng(
  dots: [number, number][],
  rgb: [number, number, number] = [255, 0, 0],
  size = 10,
): Buffer {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < data.length; i += 4) data.set([0, 0, 0, 255], i);
  for (const [x, y] of dots) data.set([...rgb, 255], (y * size + x) * 4);
  return encodePng({ width: size, height: size, data });
}

describe('isMaskedInputType', () => {
  it('masks every input type that can hold typed text, and unknown types', () => {
    for (const type of [
      null,
      undefined,
      '',
      'text',
      'email',
      'password',
      'search',
      'tel',
      'url',
      'number',
      'date',
      'file',
      'range',
      'color',
      'made-up',
    ]) {
      expect(isMaskedInputType(type), String(type)).toBe(true);
    }
  });

  it('leaves buttons, checkboxes, radios and hidden inputs, which show no typed text', () => {
    for (const type of UNMASKED_INPUT_TYPES) expect(isMaskedInputType(type), type).toBe(false);
  });

  it('reads the type ignoring case, as HTML selectors match it, and masks any other spelling', () => {
    expect(isMaskedInputType('BUTTON')).toBe(false);
    expect(isMaskedInputType('Checkbox')).toBe(false);
    expect(isMaskedInputType(' checkbox')).toBe(true);
  });
});

describe('maskFieldSelector', () => {
  it('lists fields, editable regions, text boxes and embedded documents', () => {
    const sel = maskFieldSelector();
    for (const part of [
      'textarea',
      'select',
      '[contenteditable]:not([contenteditable="false"])',
      '[role="textbox"]',
      '[role="searchbox"]',
      'iframe',
      'frame',
      'object',
      'embed',
    ]) {
      expect(sel.split(', ')).toContain(part);
    }
    const input = sel.split(', ')[0] ?? '';
    expect(input.startsWith('input')).toBe(true);
    for (const type of UNMASKED_INPUT_TYPES) expect(input).toContain(`:not([type="${type}"])`);
  });
});

describe('textMaskTargets', () => {
  it('masks the element that holds the value in its own text', () => {
    // html > body > [p "Hello", p "Signed in as reader@example.test"]
    const t = tree([[['Hello'], [`Signed in as ${SECRET}`]]]);
    expect(textMaskTargets(t, has)).toEqual([3]);
  });

  it('masks the smallest element holding a value split across child elements', () => {
    // html > body > p > ["Signed in as ", b "reader@", span "example.test"]
    const t = tree([[['Signed in as ', ['reader@'], ['example.test']]]]);
    expect(textMaskTargets(t, has)).toEqual([2]);
  });

  it('masks every element that shows the value, in separate branches', () => {
    const t = tree([[[['x', [SECRET]]], ['nothing here'], [SECRET.toUpperCase()]]]);
    // html 0, body 1, div 2, div 3 (x), span 4 (secret), p 5, p 6 (secret)
    expect(textMaskTargets(t, has)).toEqual([4, 6]);
  });

  it('masks an element whose child shows the value and whose own text shows it again', () => {
    const t = tree([[[`${SECRET} `, [SECRET]]]]);
    // p 2 matches without the child's copy only through its own text node.
    expect(textMaskTargets(t, has)).toEqual([2, 3]);
  });

  it('adds the holder of a text node that matches on its own (a cut-off value before an ellipsis)', () => {
    const cut = (text: string) => text.endsWith('reader@ex…');
    const t = tree([[['Signed in as reader@ex…'], 'more']]);
    expect(textMaskTargets(t, cut)).toEqual([2]);
  });

  it('masks nothing when no text shows a value', () => {
    expect(textMaskTargets(tree([[['Hello'], ['World']]]), has)).toEqual([]);
  });

  it('handles a deep page without recursion', () => {
    const t: TextTree = {
      parents: [],
      starts: [],
      ends: [],
      texts: [],
      owners: [],
      truncated: false,
    };
    const depth = 50_000;
    for (let i = 0; i < depth; i++) {
      t.parents.push(i - 1);
      t.starts.push(0);
      t.ends.push(1);
    }
    t.texts.push(SECRET);
    t.owners.push(depth - 1);
    expect(textMaskTargets(t, has)).toEqual([depth - 1]);
  });

  it('stops with a mask error once its work budget is spent', () => {
    // A deep chain whose every level holds the whole text: depth × text characters to check.
    const t: TextTree = {
      parents: [],
      starts: [],
      ends: [],
      texts: [`${'x'.repeat(10_000)} ${SECRET}`],
      owners: [],
      truncated: false,
    };
    for (let i = 0; i < 1_000; i++) {
      t.parents.push(i - 1);
      t.starts.push(0);
      t.ends.push(1);
    }
    t.owners.push(999);
    expect(() => textMaskTargets(t, has, 1_000_000)).toThrow(ScreenshotMaskError);
    expect(textMaskTargets(t, has, 100_000_000)).toEqual([999]);
  });

  it('ignores parent indexes that point forward or out of range', () => {
    const t: TextTree = {
      parents: [5, 0],
      starts: [0, 0],
      ends: [1, 1],
      texts: [SECRET],
      owners: [1],
      truncated: false,
    };
    expect(textMaskTargets(t, has)).toEqual([1]);
  });
});

/**
 * A fake page. Its `evaluateHandle` returns the trees given (each read of the page gets the next
 * one, the last one repeats: the page changing). The in-page masking step (`maskInPage`, which
 * measures text boxes in a real browser and is covered by the runner's integration tests) is
 * simulated: `cover` marks the targets, `check` passes when every target is marked, `uncover`
 * takes the marks off. `screenshot` is only for captures off flow steps: masked captures go
 * through the frozen capturer (`fakeCapture`).
 */
function fakePage(
  texts: TextTree | TextTree[],
  cover: { ok: boolean; reason?: string } = { ok: true },
) {
  const trees = Array.isArray(texts) ? texts : [texts];
  const attrs = new Map<number, Map<string, string>>();
  const count = Math.max(...trees.map((t) => t.parents.length));
  const els = Array.from({ length: count }, (_, i) => ({
    setAttribute: (k: string, v: string) => {
      const m = attrs.get(i) ?? new Map<string, string>();
      m.set(k, v);
      attrs.set(i, m);
    },
    getAttribute: (k: string) => attrs.get(i)?.get(k) ?? null,
    removeAttribute: (k: string) => attrs.get(i)?.delete(k),
  }));
  const dispose = vi.fn(async () => undefined);
  const modes: string[] = [];
  let reads = 0;
  type MaskArgs = { mode: string; targets: number[]; attr: string; nonce: string };
  const handleFor = (t: TextTree) => ({
    evaluate: async (fn: (h: unknown, a?: unknown) => unknown, arg?: unknown) => {
      const a = arg as MaskArgs | undefined;
      if (a && typeof a === 'object' && 'mode' in a) {
        modes.push(a.mode);
        if (a.mode === 'cover') {
          for (const i of a.targets) els[i]?.setAttribute(a.attr, a.nonce);
          return cover;
        }
        if (a.mode === 'check') {
          return { ok: a.targets.every((i) => els[i]?.getAttribute(a.attr) === a.nonce) };
        }
        for (const i of a.targets) els[i]?.removeAttribute(a.attr);
        return { ok: true };
      }
      return fn({ els, tree: t }, arg);
    },
    dispose,
  });
  const screenshot = vi.fn(async () => BLACK_PNG);
  const page = {
    evaluateHandle: vi.fn(async () => {
      const t = trees[Math.min(reads, trees.length - 1)] ?? trees[0];
      reads++;
      return handleFor(t as TextTree);
    }),
    screenshot,
  };
  return {
    page: page as unknown as Page,
    raw: page,
    attrs,
    modes,
    handle: { dispose },
    screenshot,
  };
}

type Read = FrozenCapture['drawn'];
/**
 * A frozen capturer for the fake pages: the 10 × 10 viewport's capture is `png` (all black: every
 * masked box painted), the capture with the masked content hidden is `hidden` (the same image by
 * default), the further captures with nothing hidden are `plains` and the areas to paint over
 * `fills`; the reads of the masked boxes are `drawn`, `before` and `after`.
 */
function fakeCapture(
  png: Buffer = BLACK_PNG,
  drawn: Read = [],
  before: Read = drawn,
  after: Read = before,
  more: { hidden?: Buffer; plains?: Buffer[]; fills?: Read } = {},
) {
  return vi.fn<FrozenCapturer>(async (_page, req) => ({
    png,
    hidden: more.hidden ?? png,
    plains: more.plains ?? [],
    fills: more.fills ?? [],
    area: req.clip ?? { x: 0, y: 0, width: 10, height: 10 },
    drawn,
    reads: [before, after],
  }));
}

/** No closed shadow roots on the fake pages (the CDP lookup needs a real browser). */
const noClosedHosts: ClosedShadowHostMarker = async () => ({
  verify: async () => true,
  cleanup: async () => undefined,
});
const masker = (extra: Partial<Parameters<typeof createScreenshotMasking>[0]> = {}) =>
  createScreenshotMasking({
    matchesText: has,
    closedShadowHosts: noClosedHosts,
    frozenCapture: fakeCapture(),
    ...extra,
  });
const unmarked = (fake: ReturnType<typeof fakePage>) =>
  [...fake.attrs.values()].every((m) => m.size === 0);
const FIELD: [number, number, number, number] = [2, 2, 8, 8];

describe('createScreenshotMasking', () => {
  it('marks and covers the elements that show a value, then takes it all off', async () => {
    const t = tree([[['Hello'], [`Signed in as ${SECRET}`]]]);
    const fake = fakePage(t);
    const mask = await masker().prepare(fake.page);
    const marked = fake.attrs.get(3)?.get(SCREENSHOT_MASK_ATTRIBUTE);
    expect(marked).toMatch(/^[0-9a-f]{16}$/);
    expect(fake.modes).toEqual(['cover']);
    // The values never enter the page: only element indexes and a random mark go in.
    expect(JSON.stringify(fake.raw.evaluateHandle.mock.calls)).not.toContain(SECRET);
    await mask.cleanup();
    expect(fake.modes).toEqual(['cover', 'uncover']);
    expect(unmarked(fake)).toBe(true);
    expect(fake.handle.dispose).toHaveBeenCalled();
  });

  it('changes nothing on the page when no text shows a value', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const mask = await masker().prepare(fake.page);
    expect(fake.attrs.size).toBe(0);
    expect(fake.modes).toEqual([]);
    await mask.cleanup();
    expect(fake.handle.dispose).toHaveBeenCalled();
  });

  it('refuses, leaving nothing behind, when text showing a value can not be covered', async () => {
    const fake = fakePage(tree([[[SECRET]]]), { ok: false, reason: 'transformed' });
    await expect(masker().prepare(fake.page)).rejects.toThrow(/can't be masked: transformed/);
    expect(unmarked(fake)).toBe(true);
    expect(fake.handle.dispose).toHaveBeenCalled();
  });

  it('refuses a page with more text than it can check', async () => {
    const t = { ...tree([[['Hello']]]), truncated: true };
    const fake = fakePage(t);
    await expect(masker().prepare(fake.page)).rejects.toThrow(ScreenshotMaskError);
    expect(fake.handle.dispose).toHaveBeenCalled();
  });

  it('refuses when the closed shadow roots can not be marked, and takes the text marks off', async () => {
    const fake = fakePage(tree([[[SECRET]]]));
    const failing: ClosedShadowHostMarker = async () => {
      throw new ScreenshotMaskError('a closed shadow root has no box of its own to mask');
    };
    await expect(masker({ closedShadowHosts: failing }).prepare(fake.page)).rejects.toThrow(
      /closed shadow root/,
    );
    expect(unmarked(fake)).toBe(true);
  });

  it('gives up when finding what to mask takes too long', async () => {
    const page = { evaluateHandle: () => new Promise(() => undefined) };
    await expect(masker({ timeoutMs: 20 }).prepare(page as unknown as Page)).rejects.toThrow(
      /took over 20 ms/,
    );
  });

  it('wraps any other failure as a mask error', async () => {
    const page = {
      evaluateHandle: async () => {
        throw new Error('Execution context was destroyed');
      },
    };
    await expect(masker().prepare(page as unknown as Page)).rejects.toThrow(ScreenshotMaskError);
  });
});

describe('takeScreenshot', () => {
  const shoot = (fake: ReturnType<typeof fakePage>, masking: ScreenshotMasking, options = {}) =>
    takeScreenshot({ page: fake.page, screenshotMasking: masking }, options);

  it('is a plain screenshot off flow steps', async () => {
    const fake = fakePage(tree([[]]));
    const options = { fullPage: true, caret: 'initial' as const };
    await takeScreenshot({ page: fake.page }, options);
    expect(fake.screenshot).toHaveBeenCalledWith(options);
    expect(fake.raw.evaluateHandle).not.toHaveBeenCalled();
  });

  it('captures on the frozen page with the mask, checks it after, and remembers the image', async () => {
    const fake = fakePage(tree([[[SECRET]]]));
    const capture = fakeCapture(BLACK_PNG, [FIELD]);
    const masking = masker({ frozenCapture: capture });
    const png = await shoot(fake, masking, { clip: { x: 0, y: 0, width: 10, height: 10 } });
    const req = capture.mock.calls[0]?.[1];
    expect(req).toMatchObject({
      attr: SCREENSHOT_MASK_ATTRIBUTE,
      color: SCREENSHOT_MASK_COLOR,
      fieldSelector: maskFieldSelector(),
      clip: { x: 0, y: 0, width: 10, height: 10 },
      scale: 'device',
    });
    expect(req?.nonce).toMatch(/^[0-9a-f]{16}$/);
    expect(fake.screenshot).not.toHaveBeenCalled();
    expect(fake.modes).toEqual(['cover', 'check', 'uncover']);
    expect(masking.isMasked(png)).toBe(true);
    expect(masking.stats.masked).toBe(1);
    expect(unmarked(fake)).toBe(true);
  });

  it('passes the scale on, for crops in CSS pixels', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const capture = fakeCapture();
    await shoot(fake, masker({ frozenCapture: capture }), { scale: 'css' });
    expect(capture.mock.calls[0]?.[1]).toMatchObject({ scale: 'css' });
    expect(capture.mock.calls[0]?.[1].clip).toBeUndefined();
  });

  it('drops the screenshot when the page starts showing a value while it is taken', async () => {
    const before = tree([[['Hello'], ['Not signed in']]]);
    const after = tree([[['Hello'], [`Signed in as ${SECRET}`]]]);
    const fake = fakePage([before, after]);
    const masking = masker();
    await expect(shoot(fake, masking)).rejects.toThrow(ScreenshotMaskError);
    expect(masking.stats).toMatchObject({ masked: 0, failed: 1 });
  });

  it('drops the screenshot when a closed shadow root is no longer marked after it', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const masking = masker({
      closedShadowHosts: async () => ({
        verify: async () => false,
        cleanup: async () => undefined,
      }),
    });
    await expect(shoot(fake, masking)).rejects.toThrow(ScreenshotMaskError);
  });

  it('keeps the screenshot when the covered element still shows the value afterwards', async () => {
    const shown = tree([[['Hello'], [`Signed in as ${SECRET}`]]]);
    const fake = fakePage([shown, shown]);
    const masking = masker();
    const png = await shoot(fake, masking);
    expect(masking.isMasked(png)).toBe(true);
    // Two reads of the page: before the shot and after it.
    expect(fake.raw.evaluateHandle).toHaveBeenCalledTimes(2);
  });

  it('refuses a full-page capture without a clip on a masked step', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const masking = masker();
    await expect(shoot(fake, masking, { fullPage: true })).rejects.toThrow(
      /full-page screenshots are not taken/,
    );
    expect(masking.stats.failed).toBe(1);
  });

  it('takes nothing when the mask fails', async () => {
    const screenshot = vi.fn(async () => Buffer.from([1]));
    const masking: ScreenshotMasking = {
      ...masker(),
      prepare: async () => {
        throw new ScreenshotMaskError('no');
      },
    };
    const page = { screenshot } as unknown as Page;
    await expect(takeScreenshot({ page, screenshotMasking: masking })).rejects.toThrow('no');
    expect(screenshot).not.toHaveBeenCalled();
    expect(masking.stats.failed).toBe(1);
  });

  it('drops the screenshot when a masked box is not painted in the image', async () => {
    // The page's CSS hid the mask boxes: the field's box comes back white.
    const fake = fakePage(tree([[['Hello']]]));
    const masking = masker({ frozenCapture: fakeCapture(WHITE_PNG, [FIELD]) });
    const sink = maskedArtifactSink(memoryArtifactSink(), masking);
    await expect(shoot(fake, masking)).rejects.toThrow(
      /a masked area is not painted in the captured image/,
    );
    expect(masking.stats).toMatchObject({ masked: 0, failed: 1 });
    // Nothing was vouched for, so nothing reaches the step's sink.
    expect(await sink.save('shot', WHITE_PNG, 'png')).toBe('');
    expect(unmarked(fake)).toBe(true);
  });

  it('drops the screenshot when a masked box moved during the capture', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const masking = masker({
      frozenCapture: fakeCapture(BLACK_PNG, [FIELD], [FIELD], [[2, 5, 8, 11]]),
    });
    await expect(shoot(fake, masking)).rejects.toThrow(/moved/);
    expect(masking.stats.failed).toBe(1);
  });

  it('drops the screenshot when a masked box moved once the boxes were drawn', async () => {
    // CSS that reacts to the mask layer at once (no transition): the boxes no longer cover it.
    const fake = fakePage(tree([[['Hello']]]));
    const moved: Read = [[2, 302, 8, 308]];
    const masking = masker({ frozenCapture: fakeCapture(BLACK_PNG, [FIELD], moved, moved) });
    await expect(shoot(fake, masking)).rejects.toThrow(/moved/);
  });

  it('drops the screenshot when a masked box went missing or shrank to nothing', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const gone: Read = [[2, 2, 2, 8]];
    const masking = masker({ frozenCapture: fakeCapture(BLACK_PNG, [FIELD], gone, gone) });
    await expect(shoot(fake, masking)).rejects.toThrow(/missing/);
  });

  it('drops the screenshot when a copy of the masked content shows outside the boxes', async () => {
    // A filter, reflection or shadow drew the value at (0, 0): it goes when the value is hidden,
    // and the captures with nothing hidden agree, so it isn't content changing by itself.
    const fake = fakePage(tree([[['Hello']]]));
    const shown = dottedPng([[0, 0]]);
    const masking = masker({
      frozenCapture: fakeCapture(shown, [FIELD], [FIELD], [FIELD], {
        hidden: BLACK_PNG,
        plains: [shown, shown],
      }),
    });
    await expect(shoot(fake, masking)).rejects.toThrow(
      /could not verify the area outside the masked boxes .*\(0, 0\)/,
    );
    expect(masking.stats).toMatchObject({ masked: 0, failed: 1 });
  });

  it('drops the screenshot when the captures differ outside the boxes and no plain captures came', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const masking = masker({
      frozenCapture: fakeCapture(dottedPng([[0, 0]]), [FIELD], [FIELD], [FIELD], {
        hidden: BLACK_PNG,
      }),
    });
    await expect(shoot(fake, masking)).rejects.toThrow(
      /changed when the masked content was hidden/,
    );
  });

  it('paints over content that changes by itself, so a copy under it is covered too', async () => {
    // 100 × 100 image pixels for the 10 × 10 viewport. A changing image at (0..5, 0..5) with a
    // copy of the value under it: every plain capture differs there, so the area is painted over.
    const fake = fakePage(tree([[['Hello']]]));
    const field: Read = [[2, 2, 8, 8]];
    const spot: [number, number][] = [];
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) spot.push([x, y]);
    const frame = (rgb: [number, number, number]) => dottedPng(spot, rgb, 100);
    const masking = masker({
      frozenCapture: fakeCapture(frame([255, 0, 0]), field, field, field, {
        hidden: frame([0, 255, 0]),
        plains: [frame([0, 0, 255]), frame([255, 255, 0])],
      }),
    });
    const png = await shoot(fake, masking);
    expect(masking.isMasked(png)).toBe(true);
    // The changing area, grown by 2 pixels, is the mask colour in the stored image.
    const img = decodePng(png);
    for (const [x, y] of [
      [0, 0],
      [5, 5],
      [7, 7],
    ] as const) {
      expect([...img.data.subarray((y * 100 + x) * 4, (y * 100 + x) * 4 + 4)]).toEqual([
        0, 0, 0, 255,
      ]);
    }
  });

  it('refuses the shot when more than a quarter of the image changes by itself', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    // The masked box covers pixels 20 to 80 and stays black, so the image check passes; the
    // noise (rows 0-15 and 85-99, 35% of the image once grown by 2 px) is all outside it.
    const field: Read = [[2, 2, 8, 8]];
    const rows: [number, number][] = [];
    for (let y = 0; y < 100; y++) {
      if (y >= 16 && y < 85) continue;
      for (let x = 0; x < 100; x++) rows.push([x, y]);
    }
    const frame = (rgb: [number, number, number]) => dottedPng(rows, rgb, 100);
    const masking = masker({
      frozenCapture: fakeCapture(frame([255, 0, 0]), field, field, field, {
        hidden: frame([0, 255, 0]),
        plains: [frame([0, 0, 255]), frame([255, 255, 0])],
      }),
    });
    await expect(shoot(fake, masking)).rejects.toThrow(/changes by itself/);
  });

  it("paints over a masked element's own paint outside its box instead of comparing it", async () => {
    // A select hidden whole loses its shadow at (0, 0) in the second capture; that area is a fill.
    const fake = fakePage(tree([[['Hello']]]));
    const masking = masker({
      frozenCapture: fakeCapture(dottedPng([[0, 0]]), [FIELD], [FIELD], [FIELD], {
        hidden: BLACK_PNG,
        fills: [[0, 0, 0.5, 0.5]],
      }),
    });
    const png = await shoot(fake, masking);
    expect([...decodePng(png).data.subarray(0, 4)]).toEqual([0, 0, 0, 255]);
    expect(masking.stats.masked).toBe(1);
  });

  it('waits for a capture past its backstop to clean up, and stops shooting a page it left frozen', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    // Never finishes: the page may still be frozen or hidden.
    const stuck = vi.fn<FrozenCapturer>(() => new Promise(() => undefined));
    const masking = masker({ frozenCapture: stuck, captureTimeoutMs: 1, cleanupTimeoutMs: 1 });
    await expect(shoot(fake, masking)).rejects.toThrow(/the masked capture took over/);
    await expect(shoot(fake, masking)).rejects.toThrow(/did not finish cleaning up/);
    expect(stuck).toHaveBeenCalledTimes(1);
    expect(masking.stats.failed).toBe(2);
  }, 15_000);

  it('waits for a stalled capture to clean up, then stops shooting that page but not others', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    let calls = 0;
    let cleaned = false;
    const late = vi.fn<FrozenCapturer>(async (page, req) => {
      calls++;
      if (calls === 1) {
        await new Promise((resolve) => setTimeout(resolve, 2_050));
        cleaned = true;
      }
      return fakeCapture()(page, req);
    });
    const masking = masker({ frozenCapture: late, captureTimeoutMs: 1, cleanupTimeoutMs: 5_000 });
    await expect(shoot(fake, masking)).rejects.toThrow(/the masked capture took over/);
    // The stalled capture had finished before the shot was given up.
    expect(cleaned).toBe(true);
    // A stalled page doesn't cost another wait: it gets no more screenshots for the step.
    await expect(shoot(fake, masking)).rejects.toThrow(/did not finish cleaning up/);
    expect(late).toHaveBeenCalledTimes(1);
    const other = await shoot(fakePage(tree([[['Hello']]])), masking);
    expect(masking.isMasked(other)).toBe(true);
  }, 15_000);

  it('stops shooting a page whose capture could not clean up', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const failing = vi.fn<FrozenCapturer>(async () => {
      throw new MaskCleanupError('the masked capture could not clean up the page');
    });
    const masking = masker({ frozenCapture: failing });
    await expect(shoot(fake, masking)).rejects.toThrow(/could not clean up/);
    await expect(shoot(fake, masking)).rejects.toThrow(/did not finish cleaning up/);
    expect(failing).toHaveBeenCalledTimes(1);
  });

  it('keeps shooting a page after an ordinary refusal', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const masking = masker({ frozenCapture: fakeCapture(WHITE_PNG, [FIELD]) });
    await expect(shoot(fake, masking)).rejects.toThrow(/not painted/);
    await expect(shoot(fake, masking)).rejects.toThrow(/not painted/);
  });

  it('keeps the screenshot when every masked box is painted', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const masking = masker({ frozenCapture: fakeCapture(BLACK_PNG, [FIELD]) });
    const png = await shoot(fake, masking);
    expect(masking.isMasked(png)).toBe(true);
  });

  it('refuses an image it can not decode', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const masking = masker({ frozenCapture: fakeCapture(Buffer.from([1, 2, 3])) });
    await expect(shoot(fake, masking)).rejects.toThrow(/can't be decoded/);
    expect(masking.stats.failed).toBe(1);
  });

  it('refuses an image whose size does not fit the captured area', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const masking = masker({ frozenCapture: fakeCapture(solidPng([0, 0, 0], 10, 7)) });
    await expect(shoot(fake, masking)).rejects.toThrow(/size doesn't match/);
  });

  it('refuses options the frozen capture does not take, before preparing the mask', async () => {
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ type: 'jpeg' }, /only PNG/],
      [{ path: 'shot.png' }, /path or a quality/],
      [{ path: 'shot.jpg' }, /path or a quality/],
      [{ quality: 80 }, /path or a quality/],
      [{ style: 'p { color: red }' }, /extra masks, a style or no background/],
      [{ omitBackground: true }, /extra masks, a style or no background/],
      [{ mask: [{}] }, /extra masks, a style or no background/],
    ];
    for (const [extra, message] of cases) {
      const fake = fakePage(tree([[['Hello']]]));
      const capture = fakeCapture();
      const masking = masker({ frozenCapture: capture });
      await expect(shoot(fake, masking, extra)).rejects.toThrow(message);
      expect(capture).not.toHaveBeenCalled();
      expect(fake.raw.evaluateHandle).not.toHaveBeenCalled();
      expect(masking.stats.failed).toBe(1);
    }
  });

  it('grows a fractional clip to whole CSS pixels before the capture', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const capture = fakeCapture();
    await shoot(fake, masker({ frozenCapture: capture }), {
      clip: { x: 0.4, y: 0.6, width: 9.2, height: 9 },
    });
    expect(capture.mock.calls[0]?.[1].clip).toEqual({ x: 0, y: 0, width: 10, height: 10 });
  });

  it('takes the marks off when the capture itself fails', async () => {
    const fake = fakePage(tree([[[SECRET]]]));
    const masking = masker({
      frozenCapture: async () => {
        throw new Error('boom');
      },
    });
    await expect(shoot(fake, masking)).rejects.toThrow('boom');
    expect(masking.stats.failed).toBe(1);
    expect(unmarked(fake)).toBe(true);
    expect(fake.handle.dispose).toHaveBeenCalled();
  });

  it('gives up on a capture that never ends', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const masking = masker({
      // Short waits: the backstop (capture timeout + 2 s) and the clean-up wait after it.
      captureTimeoutMs: 10,
      cleanupTimeoutMs: 10,
      frozenCapture: () => new Promise(() => undefined),
    });
    await expect(shoot(fake, masking)).rejects.toThrow(/took over/);
    expect(unmarked(fake)).toBe(true);
  });
});

describe('scrollToShow and viewportClip', () => {
  const view = { width: 800, height: 600 };

  it('scrolls a clip to the middle of the viewport, never before the page starts', () => {
    expect(scrollToShow({ x: 0, y: 2000, width: 200, height: 100 }, view)).toEqual({
      x: 0,
      y: 1750,
    });
    expect(scrollToShow({ x: 10, y: 20, width: 100, height: 50 }, view)).toEqual({ x: 0, y: 0 });
  });

  it('turns a page clip into a viewport clip once scrolled, or refuses one that does not fit', () => {
    const clip = { x: 10, y: 2000, width: 200, height: 100 };
    expect(viewportClip(clip, { x: 0, y: 1750 }, view)).toEqual({
      x: 10,
      y: 250,
      width: 200,
      height: 100,
    });
    // Taller than the viewport.
    expect(viewportClip({ ...clip, height: 700 }, { x: 0, y: 1900 }, view)).toBeUndefined();
    // The page couldn't scroll far enough.
    expect(viewportClip(clip, { x: 0, y: 1000 }, view)).toBeUndefined();
    // Half a pixel of rounding is cut off, not refused.
    expect(viewportClip({ x: -0.4, y: 0, width: 100, height: 50 }, { x: 0, y: 0 }, view)).toEqual({
      x: 0,
      y: 0,
      width: 99.6,
      height: 50,
    });
  });
});

describe('maskedArtifactSink', () => {
  const ctxWith = (masking: ScreenshotMasking) =>
    ({ screenshotMasking: masking }) as Pick<PageContext, 'screenshotMasking'>;

  it('stores images taken with the mask and drops anything else', async () => {
    const masking = createScreenshotMasking({ matchesText: has });
    const inner = memoryArtifactSink();
    const sink = maskedArtifactSink(inner, masking);
    const masked = new Uint8Array([1]);
    masking.vouch(masked);
    expect(await sink.save('shot', masked)).toBe('memory:shot.png');
    // Same bytes, different capture: not vouched for, so not stored.
    expect(await sink.save('raw', new Uint8Array([1]))).toBe('');
    expect([...inner.files.keys()]).toEqual(['memory:shot.png']);
    expect(masking.stats.dropped).toEqual(['raw']);
  });

  it('stores a copy made from a masked capture, never one made from an unmasked capture', async () => {
    const masking = createScreenshotMasking({ matchesText: has });
    const sink = maskedArtifactSink(memoryArtifactSink(), masking);
    const masked = new Uint8Array([1]);
    masking.vouch(masked);
    const copy = new Uint8Array([2]);
    markMaskedCopy(ctxWith(masking), masked, copy);
    expect(await sink.save('copy', copy)).toBe('memory:copy.png');
    const other = new Uint8Array([3]);
    markMaskedCopy(ctxWith(masking), new Uint8Array([9]), other);
    expect(await sink.save('other', other)).toBe('');
  });

  it('does nothing for a copy off flow steps', () => {
    expect(() => markMaskedCopy({}, new Uint8Array([1]), new Uint8Array([2]))).not.toThrow();
  });
});
