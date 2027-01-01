import type { PageContext } from '@clear-a11y/browser';
import { createFinding, type Finding } from '@clear-a11y/core';
import {
  createNarrowReadingOrderCheck,
  dropNarrowDuplicates,
  markNarrow,
  narrowPassApplies,
  narrowReadingOrderCheckEnabled,
  narrowReadingOrderOn,
  NARROW_VIEWPORT,
  NARROW_VIEWPORT_NAME,
  READING_ORDER_RULE_ID,
  type NarrowReadingOrderDeps,
} from './narrow-reading-order.js';

const DESKTOP = { name: 'desktop', width: 1280, height: 800 };
const TABLET = { name: 'tablet', width: 768, height: 1024 };
const PHONE = { name: 'phone', width: 320, height: 640 };
const CONFORMANCE =
  /\b(the (page|site) (passes|conforms|is accessible|is compliant)|(passes|conforms to|compliant with|meets) (wcag|the success criterion|\d\.\d))/i;

const finding = (
  over: {
    ruleId?: string;
    selector?: string;
    viewport?: string;
    state?: string;
    url?: string;
    question?: string | null;
  } = {},
): Finding =>
  createFinding({
    ruleId: over.ruleId ?? READING_ORDER_RULE_ID,
    wcag: ['1.3.2'],
    tier: over.question === null ? 'likely' : 'needs-review',
    confidence: 0.6,
    engine: 'engine-at',
    page: {
      url: over.url ?? 'https://a.test/',
      state: over.state ?? 'default',
      viewport: over.viewport ?? NARROW_VIEWPORT_NAME,
    },
    target: { selector: over.selector ?? '#guide' },
    message:
      'A screen reader reads these items as "What to do", "Before you start", but the page shows them as "Before you start", "What to do" (order).',
    ...(over.question === null
      ? {}
      : {
          question:
            over.question ??
            'Does reading these items in the order "What to do", "Before you start" change their meaning compared with the order on screen?',
        }),
    evidence: {
      announcement: 'What to do / Before you start',
      data: { reorderedBy: 'order', spokenOrder: ['What to do', 'Before you start'] },
    },
  });

const ctxWith = (
  over: {
    viewport?: typeof DESKTOP;
    viewports?: (typeof DESKTOP)[];
    state?: string;
    stateMeta?: { kind: string };
    at?: Record<string, unknown>;
    flowStep?: boolean;
  } = {},
) =>
  ({
    url: 'https://a.test/',
    state: over.state ?? 'default',
    ...(over.stateMeta ? { stateMeta: over.stateMeta } : {}),
    ...(over.flowStep ? { flowStep: true } : {}),
    viewport: over.viewport ?? DESKTOP,
    config: {
      viewports: over.viewports ?? [DESKTOP],
      timeoutMs: 30_000,
      at: over.at ?? {},
    },
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  }) as unknown as PageContext;

describe('narrowReadingOrderOn', () => {
  it('is on by default and off with at.narrowReadingOrder or at.virtualScreenReader false', () => {
    expect(narrowReadingOrderOn({ at: {} } as never)).toBe(true);
    expect(narrowReadingOrderOn({} as never)).toBe(true);
    expect(narrowReadingOrderOn({ at: { narrowReadingOrder: false } } as never)).toBe(false);
    expect(narrowReadingOrderOn({ at: { virtualScreenReader: false } } as never)).toBe(false);
    // Only `false` turns it off: an invalid value keeps the default.
    expect(narrowReadingOrderOn({ at: { narrowReadingOrder: 'no' } } as never)).toBe(true);
  });
});

describe('narrowPassApplies', () => {
  it('runs in the default state at the first viewport when it is wider than 320 px', () => {
    expect(narrowPassApplies(ctxWith())).toBe(true);
    expect(narrowPassApplies(ctxWith({ viewports: [DESKTOP, TABLET] }))).toBe(true);
    expect(narrowPassApplies(ctxWith({ viewport: TABLET, viewports: [DESKTOP, TABLET] }))).toBe(
      false,
    );
    expect(narrowPassApplies(ctxWith({ state: 'menu:open#nav' }))).toBe(false);
    expect(
      narrowPassApplies(ctxWith({ state: 'menu:open#nav', stateMeta: { kind: 'menu' } })),
    ).toBe(false);
  });

  it('is skipped when the scan already reads a layout 320 px wide or narrower', () => {
    expect(narrowPassApplies(ctxWith({ viewports: [DESKTOP, PHONE] }))).toBe(false);
    expect(narrowPassApplies(ctxWith({ viewport: PHONE, viewports: [PHONE] }))).toBe(false);
  });

  it('is skipped on a recorded flow step', () => {
    expect(
      narrowPassApplies(
        ctxWith({ state: 'shop/basket', stateMeta: { kind: 'flow' }, flowStep: true }),
      ),
    ).toBe(false);
  });
});

describe('narrowReadingOrderCheckEnabled', () => {
  it('needs engine-at', () => {
    expect(narrowReadingOrderCheckEnabled([{ name: 'engine-at' }])).toBe(true);
    expect(narrowReadingOrderCheckEnabled([{ name: 'engine-keyboard' }])).toBe(false);
  });
});

describe('markNarrow', () => {
  it('says the order differs at 320 px and records the layout, keeping the tier and id', () => {
    const f = finding();
    const marked = markNarrow(f, DESKTOP);
    expect(marked.id).toBe(f.id);
    expect(marked.tier).toBe('needs-review');
    expect(marked.page.viewport).toBe(NARROW_VIEWPORT_NAME);
    expect(marked.message).toMatch(
      /^At 320 CSS px wide .*not at 1280 px \(desktop\): a screen reader/,
    );
    expect(marked.question).toMatch(/^At 320 CSS px wide .*: does reading these items/);
    expect(marked.question?.endsWith('?')).toBe(true);
    expect(marked.evidence.data).toMatchObject({
      reorderedBy: 'order',
      layout: { width: 320, height: 256, scanViewport: 'desktop', scanWidth: 1280 },
    });
    expect(marked.evidence.announcement).toBe(f.evidence.announcement);
    // The original is left as it was.
    expect(f.message.startsWith('A screen reader')).toBe(true);
    expect(f.evidence.data?.['layout']).toBeUndefined();
  });

  it('leaves a likely finding without a question', () => {
    const marked = markNarrow(finding({ question: null }), DESKTOP);
    expect(marked.tier).toBe('likely');
    expect(marked.question).toBeUndefined();
  });

  it('never claims the page passes or conforms', () => {
    const marked = markNarrow(finding(), DESKTOP);
    expect(`${marked.message} ${marked.question ?? ''}`).not.toMatch(CONFORMANCE);
  });
});

describe('dropNarrowDuplicates', () => {
  it('drops a narrow finding whose container is already reported at a scan viewport', () => {
    const desktop = finding({ viewport: 'desktop' });
    const narrow = finding();
    expect(dropNarrowDuplicates([desktop, narrow])).toEqual([desktop]);
    expect(dropNarrowDuplicates([narrow, desktop])).toEqual([desktop]);
  });

  it('keeps a narrow finding on another container, page or state', () => {
    const desktop = finding({ viewport: 'desktop', selector: '#other' });
    const narrow = finding();
    const otherPage = finding({ url: 'https://a.test/b', viewport: 'desktop' });
    const otherState = finding({ state: 'menu:open#nav', viewport: 'desktop' });
    expect(dropNarrowDuplicates([desktop, otherPage, otherState, narrow])).toEqual([
      desktop,
      otherPage,
      otherState,
      narrow,
    ]);
  });

  it('only looks at at/reading-order', () => {
    const otherRule = finding({ ruleId: 'at/announcement-order', viewport: 'desktop' });
    const narrow = finding();
    expect(dropNarrowDuplicates([otherRule, narrow])).toEqual([otherRule, narrow]);
    const narrowOther = finding({ ruleId: 'at/announcement-order' });
    const desktop = finding({ viewport: 'desktop' });
    expect(dropNarrowDuplicates([desktop, narrowOther])).toEqual([desktop, narrowOther]);
  });

  it('returns the list unchanged when nothing is reported at a scan viewport', () => {
    const narrow = finding();
    expect(dropNarrowDuplicates([narrow])).toEqual([narrow]);
    expect(dropNarrowDuplicates([])).toEqual([]);
  });
});

describe('createNarrowReadingOrderCheck', () => {
  const deps = (over: Partial<NarrowReadingOrderDeps> = {}): NarrowReadingOrderDeps => ({
    precheck: vi.fn(async () => true),
    inNarrowLayout: vi.fn(<T>(_ctx: PageContext, fn: () => Promise<T>) =>
      fn(),
    ) as NarrowReadingOrderDeps['inNarrowLayout'],
    read: vi.fn(async (ctx: PageContext) => [finding({ viewport: ctx.viewport.name })]),
    now: (() => {
      let t = 1_000;
      return () => (t += 250);
    })(),
    ...over,
  });

  it('reads the page at 320 × 256 and names the findings after that layout', async () => {
    const d = deps();
    const step = createNarrowReadingOrderCheck(d);
    const ctx = ctxWith();
    expect(step.name).toBe('engine-at');
    expect(step.mutatesPage).toBe(true);
    expect(step.runsOnFlowSteps).toBeUndefined();
    expect(step.ruleIds).toEqual([READING_ORDER_RULE_ID]);
    const found = await step.run(ctx);
    expect(d.inNarrowLayout).toHaveBeenCalledTimes(1);
    const readCtx = (d.read as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as PageContext;
    expect(readCtx.viewport).toEqual(NARROW_VIEWPORT);
    expect(readCtx.page).toBe(ctx.page);
    expect(found).toHaveLength(1);
    expect(found[0]?.page.viewport).toBe('320px');
    expect(found[0]?.message.startsWith('At 320 CSS px wide')).toBe(true);
    // The pass's time is logged for each page view it runs on.
    expect(ctx.log.info).toHaveBeenCalledWith(
      expect.stringMatching(/reading order at 320 CSS px on https:\/\/a\.test\/ took 250 ms/),
    );
  });

  it('asks the pre-check only where it applies', async () => {
    const d = deps();
    const step = createNarrowReadingOrderCheck(d);
    expect(await step.worthRunning(ctxWith())).toBe(true);
    expect(await step.worthRunning(ctxWith({ viewports: [DESKTOP, PHONE] }))).toBe(false);
    expect(await step.worthRunning(ctxWith({ at: { narrowReadingOrder: false } }))).toBe(false);
    expect(d.precheck).toHaveBeenCalledTimes(1);
    const no = createNarrowReadingOrderCheck(deps({ precheck: vi.fn(async () => false) }));
    expect(await no.worthRunning(ctxWith())).toBe(false);
  });

  it('reports nothing where it does not apply, or when the layout could not be made', async () => {
    const d = deps();
    const step = createNarrowReadingOrderCheck(d);
    expect(await step.run(ctxWith({ at: { virtualScreenReader: false } }))).toEqual([]);
    expect(await step.run(ctxWith({ viewport: TABLET, viewports: [DESKTOP, TABLET] }))).toEqual([]);
    expect(d.read).not.toHaveBeenCalled();
    const none = createNarrowReadingOrderCheck(
      deps({ inNarrowLayout: vi.fn(async () => undefined) }),
    );
    expect(await none.run(ctxWith())).toEqual([]);
  });
});
