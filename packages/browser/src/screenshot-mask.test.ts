import type { Page } from 'playwright';
import { memoryArtifactSink } from './artifacts.js';
import {
  createScreenshotMasking,
  isMaskedInputType,
  markMaskedCopy,
  maskedArtifactSink,
  maskFieldSelector,
  ScreenshotMaskError,
  SCREENSHOT_MASK_ATTRIBUTE,
  SCREENSHOT_MASK_COLOR,
  takeScreenshot,
  textMaskTargets,
  UNMASKED_INPUT_TYPES,
  type TextTree,
} from './screenshot-mask.js';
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

  it('masks an unusual spelling, the safe side', () => {
    expect(isMaskedInputType('BUTTON')).toBe(true);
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
 * A fake page whose `evaluateHandle` runs the real in-page callbacks on fake elements. With several
 * trees, each read of the page gets the next one (the last one repeats): the page changing.
 */
function fakePage(
  texts: TextTree | TextTree[],
  screenshot: (options?: unknown) => Promise<Buffer> = vi.fn(async () => Buffer.from([1, 2, 3])),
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
  let reads = 0;
  const handleFor = (t: TextTree) => ({
    evaluate: async (fn: (h: unknown, a?: unknown) => unknown, arg?: unknown) =>
      fn({ els, tree: t }, arg),
    dispose,
  });
  const locator = vi.fn((selector: string) => ({ selector }));
  const page = {
    evaluateHandle: vi.fn(async () => {
      const t = trees[Math.min(reads, trees.length - 1)] ?? trees[0];
      reads++;
      return handleFor(t as TextTree);
    }),
    locator,
    screenshot,
  };
  return {
    page: page as unknown as Page,
    raw: page,
    attrs,
    handle: { dispose },
    locator,
    screenshot,
  };
}

describe('createScreenshotMasking', () => {
  it('masks the fields and marks the elements that show a value, then takes the marks off', async () => {
    const t = tree([[['Hello'], [`Signed in as ${SECRET}`]]]);
    const fake = fakePage(t);
    const masking = createScreenshotMasking({ matchesText: has });
    const mask = await masking.prepare(fake.page);
    expect(fake.locator).toHaveBeenCalledWith(maskFieldSelector());
    const marked = fake.attrs.get(3)?.get(SCREENSHOT_MASK_ATTRIBUTE);
    expect(marked).toMatch(/^[0-9a-f]{16}$/);
    expect(fake.locator).toHaveBeenCalledWith(`[${SCREENSHOT_MASK_ATTRIBUTE}="${marked}"]`);
    expect(mask.locators).toHaveLength(2);
    // The values never enter the page: only element indexes and a random mark go in.
    expect(JSON.stringify(fake.raw.evaluateHandle.mock.calls)).not.toContain(SECRET);
    await mask.cleanup();
    expect(fake.attrs.get(3)?.has(SCREENSHOT_MASK_ATTRIBUTE)).toBe(false);
    expect(fake.handle.dispose).toHaveBeenCalled();
  });

  it('masks only the fields, and changes nothing on the page, when no text shows a value', async () => {
    const fake = fakePage(tree([[['Hello']]]));
    const mask = await createScreenshotMasking({ matchesText: has }).prepare(fake.page);
    expect(mask.locators).toHaveLength(1);
    expect(fake.attrs.size).toBe(0);
    expect(fake.handle.dispose).toHaveBeenCalled();
  });

  it('refuses a page with more text than it can check', async () => {
    const t = { ...tree([[['Hello']]]), truncated: true };
    const fake = fakePage(t);
    await expect(createScreenshotMasking({ matchesText: has }).prepare(fake.page)).rejects.toThrow(
      ScreenshotMaskError,
    );
    expect(fake.handle.dispose).toHaveBeenCalled();
  });

  it('gives up when finding what to mask takes too long', async () => {
    const page = { evaluateHandle: () => new Promise(() => undefined), locator: () => ({}) };
    const masking = createScreenshotMasking({ matchesText: has, timeoutMs: 20 });
    await expect(masking.prepare(page as unknown as Page)).rejects.toThrow(/took over 20 ms/);
  });

  it('wraps any other failure as a mask error', async () => {
    const page = {
      evaluateHandle: async () => {
        throw new Error('Execution context was destroyed');
      },
      locator: () => ({}),
    };
    await expect(
      createScreenshotMasking({ matchesText: has }).prepare(page as unknown as Page),
    ).rejects.toThrow(ScreenshotMaskError);
  });
});

describe('takeScreenshot', () => {
  it('is a plain screenshot off flow steps', async () => {
    const fake = fakePage(tree([[]]));
    const options = { fullPage: true, caret: 'initial' as const };
    await takeScreenshot({ page: fake.page }, options);
    expect(fake.screenshot).toHaveBeenCalledWith(options);
    expect(fake.raw.evaluateHandle).not.toHaveBeenCalled();
  });

  it('adds the mask and its colour on a flow step, and remembers the image as masked', async () => {
    const fake = fakePage(tree([[[SECRET]]]));
    const masking = createScreenshotMasking({ matchesText: has });
    const png = await takeScreenshot(
      { page: fake.page, screenshotMasking: masking },
      { clip: { x: 0, y: 0, width: 10, height: 10 } },
    );
    expect(fake.screenshot).toHaveBeenCalledWith(
      expect.objectContaining({
        clip: { x: 0, y: 0, width: 10, height: 10 },
        maskColor: SCREENSHOT_MASK_COLOR,
        mask: [expect.objectContaining({ selector: maskFieldSelector() }), expect.anything()],
      }),
    );
    expect(masking.isMasked(png)).toBe(true);
    expect(masking.stats.masked).toBe(1);
    // The marks are off again after the screenshot.
    expect([...fake.attrs.values()].every((m) => m.size === 0)).toBe(true);
  });

  it('drops the screenshot when the page starts showing a value while it is taken', async () => {
    const before = tree([[['Hello'], ['Not signed in']]]);
    const after = tree([[['Hello'], [`Signed in as ${SECRET}`]]]);
    const fake = fakePage([before, after]);
    const masking = createScreenshotMasking({ matchesText: has });
    await expect(takeScreenshot({ page: fake.page, screenshotMasking: masking })).rejects.toThrow(
      ScreenshotMaskError,
    );
    expect(fake.screenshot).toHaveBeenCalled();
    expect(masking.stats).toMatchObject({ masked: 0, failed: 1 });
  });

  it('keeps the screenshot when the marked element still shows the value afterwards', async () => {
    const shown = tree([[['Hello'], [`Signed in as ${SECRET}`]]]);
    const fake = fakePage([shown, shown]);
    const masking = createScreenshotMasking({ matchesText: has });
    const png = await takeScreenshot({ page: fake.page, screenshotMasking: masking });
    expect(masking.isMasked(png)).toBe(true);
    // Two reads of the page: before the shot and after it.
    expect(fake.raw.evaluateHandle).toHaveBeenCalledTimes(2);
  });

  it('takes nothing when the mask fails', async () => {
    const screenshot = vi.fn(async () => Buffer.from([1]));
    const masking: ScreenshotMasking = {
      ...createScreenshotMasking({ matchesText: has }),
      prepare: async () => {
        throw new ScreenshotMaskError('no');
      },
    };
    const page = { screenshot } as unknown as Page;
    await expect(takeScreenshot({ page, screenshotMasking: masking })).rejects.toThrow('no');
    expect(screenshot).not.toHaveBeenCalled();
    expect(masking.stats.failed).toBe(1);
  });

  it('takes the marks off when the screenshot itself fails', async () => {
    const fake = fakePage(
      tree([[[SECRET]]]),
      vi.fn(async () => {
        throw new Error('boom');
      }),
    );
    const masking = createScreenshotMasking({ matchesText: has });
    await expect(takeScreenshot({ page: fake.page, screenshotMasking: masking })).rejects.toThrow(
      'boom',
    );
    expect([...fake.attrs.values()].every((m) => m.size === 0)).toBe(true);
    expect(fake.handle.dispose).toHaveBeenCalled();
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
