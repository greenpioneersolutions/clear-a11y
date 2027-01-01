import { createFinding, resolveConfig, resolveWithPasses, type Finding } from '@clear-a11y/core';
import {
  dropStateDuplicates,
  finalizeFindings,
  groupDefaultSizeTargets,
  mergeOverlappingRules,
  settleOverlapsWithPasses,
} from './dedupe.js';
import { createEngines, ENGINE_REGISTRY } from './engines.js';
import { withTimeout } from './timeout.js';

const f = (
  selector: string,
  tier: 'violation' | 'likely',
  engine = 'engine-static',
  confidence = 0.9,
) =>
  createFinding({
    ruleId: 'x/y',
    wcag: ['1.1.1'],
    tier,
    confidence,
    engine,
    page: { url: 'u' },
    target: { selector },
    message: 'm',
  });

describe('finalizeFindings', () => {
  it('dedupes by id keeping the most confident, applies tier policy, sorts by severity', () => {
    const out = finalizeFindings([
      f('b', 'likely'),
      f('a', 'violation', 'engine-static', 0.5),
      f('a', 'violation', 'engine-static', 0.9),
      f('c', 'violation', 'ai-alt'),
    ]);
    expect(out.map((x) => [x.target.selector, x.tier, x.confidence])).toEqual([
      ['a', 'violation', 0.9],
      ['b', 'likely', 0.9],
      ['c', 'likely', 0.9],
    ]);
  });
});

describe('dropStateDuplicates', () => {
  const at = (selector: string, state: string, ruleId = 'static/label', viewport = 'desktop') =>
    createFinding({
      ruleId,
      wcag: ['4.1.2'],
      tier: 'violation',
      confidence: 0.9,
      engine: 'engine-static',
      page: { url: 'u', state, viewport },
      target: { selector },
      message: 'm',
    });

  it('drops state findings already reported in the default state (same rule and selector)', () => {
    const out = dropStateDuplicates([
      at('#a', 'default'),
      at('#a', 'menu:open#nav'),
      at('#b', 'menu:open#nav'),
      at('#a', 'menu:open#nav', 'static/color-contrast'),
      at('#a', 'menu:open#nav', 'static/label', 'mobile'),
    ]);
    expect(
      out.map((f) => `${f.page.state} ${f.ruleId} ${f.target.selector} ${f.page.viewport}`),
    ).toEqual([
      'default static/label #a desktop',
      'menu:open#nav static/label #b desktop',
      'menu:open#nav static/color-contrast #a desktop',
      'menu:open#nav static/label #a mobile',
    ]);
  });

  it('keeps dark colour-scheme findings for dropSchemeDuplicates to compare (#504)', () => {
    const out = dropStateDuplicates([at('#a', 'default'), at('#a', 'color-scheme:dark')]);
    expect(out.map((f) => f.page.state)).toEqual(['default', 'color-scheme:dark']);
  });
});

describe('mergeOverlappingRules', () => {
  const make = (
    ruleId: string,
    tier: 'violation' | 'likely' | 'needs-review',
    o: { selector?: string; state?: string; engine?: string; confidence?: number } = {},
  ) =>
    createFinding({
      ruleId,
      wcag: ['2.5.3'],
      tier,
      confidence: o.confidence ?? 0.8,
      engine: o.engine ?? (ruleId.startsWith('static/') ? 'engine-static' : 'engine-at'),
      page: { url: 'u', state: o.state ?? 'default' },
      target: { selector: o.selector ?? '#search' },
      message: ruleId,
      evidence: ruleId.startsWith('at/')
        ? { axTree: 'button "Find products"', data: { visibleLabel: 'Search' } }
        : { html: '<button>', data: { axeRule: 'label-content-name-mismatch' } },
      ...(tier === 'needs-review' ? { question: 'q?' } : {}),
    });

  it('keeps one finding per barrier when overlapping rules hit the same element', () => {
    const out = mergeOverlappingRules([
      make('at/label-in-name', 'likely'),
      make('static/label-content-name-mismatch', 'violation', { confidence: 0.95 }),
    ]);
    expect(out).toHaveLength(1);
    const [kept] = out;
    expect(kept!.ruleId).toBe('static/label-content-name-mismatch');
    expect(kept!.tier).toBe('violation');
    // Evidence from the dropped finding is kept, and the report says who else saw it.
    expect(kept!.evidence.axTree).toBe('button "Find products"');
    expect(kept!.evidence.html).toBe('<button>');
    expect(kept!.evidence.data).toEqual({
      axeRule: 'label-content-name-mismatch',
      visibleLabel: 'Search',
      alsoReportedBy: ['at/label-in-name'],
    });
  });

  it('prefers the more severe tier, then the higher confidence', () => {
    const out = mergeOverlappingRules([
      make('static/label-content-name-mismatch', 'needs-review', { confidence: 0.5 }),
      make('at/label-in-name', 'likely'),
    ]);
    expect(out.map((f) => `${f.ruleId} ${f.tier}`)).toEqual(['at/label-in-name likely']);
    expect(out[0]!.question).toBeUndefined();
  });

  it('leaves findings on other elements, states and rules alone', () => {
    const findings = [
      make('at/label-in-name', 'likely'),
      make('static/label-content-name-mismatch', 'violation', { selector: '#other' }),
      make('static/label-content-name-mismatch', 'violation', { state: 'menu:open' }),
      make('static/image-alt', 'violation'),
    ];
    expect(mergeOverlappingRules(findings)).toEqual(findings);
  });

  it('folds the voice engine into the same 2.5.3 barrier', () => {
    const out = mergeOverlappingRules([
      make('voice/no-match', 'likely', { engine: 'engine-voice', confidence: 0.85 }),
      make('static/label-content-name-mismatch', 'violation', { confidence: 0.95 }),
      make('at/label-in-name', 'likely'),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]!.ruleId).toBe('static/label-content-name-mismatch');
    expect(out[0]!.evidence.data?.['alsoReportedBy']).toEqual([
      'voice/no-match',
      'at/label-in-name',
    ]);
  });

  it('merges a color-only link found by axe and by engine-visual, keeping the axe finding', () => {
    const out = mergeOverlappingRules([
      make('visual/link-color-only', 'violation', { engine: 'engine-visual', confidence: 0.95 }),
      make('static/link-in-text-block', 'violation', { confidence: 0.95 }),
    ]);
    expect(out.map((f) => f.ruleId)).toEqual(['static/link-in-text-block']);
    expect(out[0]!.evidence.data?.['alsoReportedBy']).toEqual(['visual/link-color-only']);
  });

  it('merges a clickable element without a role found by engine-at and by voice control', () => {
    const out = mergeOverlappingRules([
      make('voice/non-actionable-match', 'likely', { engine: 'engine-voice' }),
      make('at/role-missing', 'likely'),
    ]);
    expect(out.map((f) => f.ruleId)).toEqual(['at/role-missing']);
    expect(out[0]!.evidence.data?.['alsoReportedBy']).toEqual(['voice/non-actionable-match']);
    const icon = mergeOverlappingRules([
      make('at/role-missing', 'likely', { selector: '#favourite' }),
      make('voice/hidden-from-numbers', 'likely', {
        selector: '#favourite',
        engine: 'engine-voice',
      }),
    ]);
    expect(icon.map((f) => f.ruleId)).toEqual(['at/role-missing']);
  });

  it("folds axe's non-text-characters contrast question into a measured symbol finding (#188)", () => {
    const symbol = (tier: 'likely' | 'needs-review') =>
      createFinding({
        ruleId: 'visual/symbol-contrast',
        wcag: ['1.4.11'],
        tier,
        confidence: tier === 'likely' ? 0.8 : 0.6,
        engine: 'engine-visual',
        page: { url: 'u', state: 'default' },
        target: { selector: '#next-offers' },
        message: 'arrow at 1.7:1',
        evidence: { data: { ratio: 1.7, required: 3 } },
        ...(tier === 'needs-review' ? { question: 'q?' } : {}),
      });
    const question = createFinding({
      ruleId: 'static/color-contrast',
      wcag: ['1.4.3'],
      tier: 'needs-review',
      confidence: 0.5,
      engine: 'engine-static',
      page: { url: 'u', state: 'default' },
      target: { selector: '#next-offers' },
      message: 'Element content contains only non-text characters',
      evidence: { html: '<a id="next-offers">→</a>' },
      question: 'q?',
    });
    for (const tier of ['likely', 'needs-review'] as const) {
      const out = mergeOverlappingRules([question, symbol(tier)]);
      expect(out.map((f) => f.ruleId)).toEqual(['visual/symbol-contrast']);
      expect(out[0]!.wcag).toEqual(['1.4.11', '1.4.3']);
      expect(out[0]!.evidence.html).toBe('<a id="next-offers">→</a>');
      expect(out[0]!.evidence.data?.['alsoReportedBy']).toEqual(['static/color-contrast']);
    }
    // A contrast question about another element stays.
    const other = { ...question, target: { selector: '#other' } };
    expect(mergeOverlappingRules([other, symbol('likely')])).toHaveLength(2);
  });

  describe('inline !important spacing (1.4.12) found by axe and by engine-visual', () => {
    const visual = (selector = '#promo') =>
      createFinding({
        ruleId: 'visual/text-spacing-inline-important',
        wcag: ['1.4.12'],
        tier: 'likely',
        confidence: 0.85,
        engine: 'engine-visual',
        page: { url: 'u', state: 'default' },
        target: { selector },
        message: 'letter-spacing: 0px !important is under 0.12em',
        evidence: {
          html: '<p id="promo">',
          data: { failures: [{ property: 'letter-spacing', used: 0, required: 1.92 }] },
        },
      });
    const axe = (selector = '#promo') =>
      createFinding({
        ruleId: 'static/avoid-inline-spacing',
        wcag: ['1.4.12'],
        tier: 'violation',
        confidence: 0.95,
        engine: 'engine-static',
        page: { url: 'u', state: 'default' },
        target: { selector },
        message: 'Inline text spacing must be adjustable with custom stylesheets',
        evidence: { html: '<p id="promo">', data: { axeRule: 'avoid-inline-spacing' } },
      });

    it('keeps one finding: the axe violation, with the measured values folded in', () => {
      const out = mergeOverlappingRules([visual(), axe()]);
      expect(out).toHaveLength(1);
      expect(out[0]!.ruleId).toBe('static/avoid-inline-spacing');
      expect(out[0]!.tier).toBe('violation');
      expect(out[0]!.evidence.data).toMatchObject({
        axeRule: 'avoid-inline-spacing',
        failures: [{ property: 'letter-spacing' }],
        alsoReportedBy: ['visual/text-spacing-inline-important'],
      });
    });

    it('keeps the visual finding where axe passed (line height), and other elements apart', () => {
      const findings = [visual('#promo'), axe('#footer-note')];
      expect(mergeOverlappingRules(findings)).toEqual(findings);
      expect(mergeOverlappingRules([visual()])).toEqual([visual()]);
    });
  });

  describe('target size (2.5.8) found by axe and by engine-visual', () => {
    const visual = (tier: 'violation' | 'needs-review', selector = '#page-1') =>
      createFinding({
        ruleId: 'visual/target-size',
        wcag: ['2.5.8'],
        tier,
        confidence: tier === 'violation' ? 0.95 : 0.5,
        engine: 'engine-visual',
        page: { url: 'u', state: 'default' },
        target: { selector },
        message: 'This target is 12 x 14 CSS px',
        evidence: { html: '<a id="page-1">', data: { width: 12, height: 14 } },
        ...(tier === 'needs-review' ? { question: 'Is there another control?' } : {}),
      });
    const axe = (tier: 'violation' | 'needs-review', selector = '#page-1') =>
      createFinding({
        ruleId: 'static/target-size',
        wcag: ['2.5.8'],
        tier,
        confidence: tier === 'violation' ? 0.95 : 0.5,
        engine: 'engine-static',
        page: { url: 'u', state: 'default' },
        target: { selector },
        message: 'All touch targets must be 24px large, or leave sufficient space',
        evidence: { html: '<a id="page-1">', data: { axeRule: 'target-size', impact: 'serious' } },
        ...(tier === 'needs-review' ? { question: 'Does this target meet 2.5.8?' } : {}),
      });

    it('keeps the engine-visual finding, with its measured size, when both are violations', () => {
      const out = mergeOverlappingRules([axe('violation'), visual('violation')]);
      expect(out).toHaveLength(1);
      expect(out[0]!.ruleId).toBe('visual/target-size');
      expect(out[0]!.tier).toBe('violation');
      expect(out[0]!.evidence.data).toEqual({
        axeRule: 'target-size',
        impact: 'serious',
        width: 12,
        height: 14,
        alsoReportedBy: ['static/target-size'],
      });
    });

    it('keeps the visual violation when axe is unsure', () => {
      const out = mergeOverlappingRules([axe('needs-review'), visual('violation')]);
      expect(out.map((f) => `${f.ruleId} ${f.tier}`)).toEqual(['visual/target-size violation']);
      expect(out[0]!.question).toBeUndefined();
    });

    it('keeps the visual tier, which settles the group: needs-review beats an axe violation (ADR 0034)', () => {
      const out = mergeOverlappingRules([axe('violation'), visual('needs-review')]);
      expect(out.map((f) => `${f.ruleId} ${f.tier}`)).toEqual(['visual/target-size needs-review']);
      expect(out[0]!.question).toBe('Is there another control?');
      expect(out[0]!.evidence.data).toMatchObject({
        axeRule: 'target-size',
        width: 12,
        alsoReportedBy: ['static/target-size'],
      });
    });

    it('without a settling rule, still never lowers a tier', () => {
      const out = mergeOverlappingRules([visual('needs-review'), axe('violation')], undefined, []);
      expect(out.map((f) => `${f.ruleId} ${f.tier}`)).toEqual(['static/target-size violation']);
    });

    describe('settleOverlapsWithPasses', () => {
      const pass = (
        selector = '#page-1',
        engine = 'engine-visual',
        ruleId = 'visual/target-size',
      ) => ({
        ruleId,
        wcag: ['2.5.8'],
        engine,
        page: { url: 'u', state: 'default', viewport: 'desktop' },
        selector,
        evidence: {
          data: { width: 16, height: 16, hitWidth: 44, hitHeight: 44, reason: 'hit-area' },
        },
      });

      it('resolves an axe violation on a target engine-visual measured and passed', () => {
        const out = settleOverlapsWithPasses([axe('violation')], [pass()]);
        expect(out.findings).toEqual([]);
        expect(out.resolved).toHaveLength(1);
        expect(out.resolved[0]!.finding.ruleId).toBe('static/target-size');
        expect(out.resolved[0]!.resolvedBy.evidence?.data).toMatchObject({ reason: 'hit-area' });
      });

      it('leaves other targets, other page views and other rules alone', () => {
        const other = axe('violation', '#page-2');
        expect(settleOverlapsWithPasses([other], [pass()]).findings).toEqual([other]);
        const elsewhere = {
          ...pass(),
          page: { url: 'u', state: 'menu-open', viewport: 'desktop' },
        };
        expect(settleOverlapsWithPasses([axe('violation')], [elsewhere]).findings).toHaveLength(1);
        const contrast = createFinding({
          ruleId: 'static/color-contrast',
          wcag: ['1.4.3'],
          tier: 'violation',
          confidence: 0.95,
          engine: 'engine-static',
          page: { url: 'u', state: 'default' },
          target: { selector: '#page-1' },
          message: 'm',
        });
        expect(settleOverlapsWithPasses([contrast], [pass()]).findings).toEqual([contrast]);
      });

      it('never takes a pass from an AI engine, or a pass under another rule', () => {
        expect(
          settleOverlapsWithPasses([axe('violation')], [pass('#page-1', 'ai-judge')]).findings,
        ).toHaveLength(1);
        expect(
          settleOverlapsWithPasses(
            [axe('violation')],
            [pass('#page-1', 'engine-visual', 'visual/non-text-contrast')],
          ).findings,
        ).toHaveLength(1);
      });

      it("never resolves the settling rule's own findings", () => {
        expect(settleOverlapsWithPasses([visual('violation')], [pass()]).findings).toHaveLength(1);
      });
    });

    it('leaves targets the two engines report on different elements alone', () => {
      const findings = [visual('violation', '#page-1'), axe('violation', '#page-2')];
      expect(mergeOverlappingRules(findings)).toEqual(findings);
    });
  });

  it('keeps a keyboard barrier and a voice barrier on the same element apart', () => {
    const findings = [
      make('keyboard/click-not-focusable', 'likely', { engine: 'engine-keyboard' }),
      make('voice/non-actionable-match', 'likely', { engine: 'engine-voice' }),
    ];
    expect(mergeOverlappingRules(findings)).toEqual(findings);
  });
});

describe('createEngines', () => {
  it('honours config toggles and --only', () => {
    expect(createEngines(resolveConfig()).map((e) => e.name)).toContain('engine-static');
    expect(
      createEngines(resolveConfig({ engines: { static: false } })).map((e) => e.name),
    ).not.toContain('engine-static');
    expect(createEngines(resolveConfig(), ['static'])).toHaveLength(1);
    expect(ENGINE_REGISTRY.map((r) => r.key)).toContain('static');
  });

  it('runs the PDF checks only when asked: engines.pdf or --only pdf', () => {
    const names = (config: Parameters<typeof resolveConfig>[0], only?: string[]) =>
      createEngines(resolveConfig(config), only).map((e) => e.name);
    expect(names({})).not.toContain('engine-pdf');
    expect(names({ engines: { pdf: true } })).toContain('engine-pdf');
    expect(names({}, ['pdf'])).toEqual(['engine-pdf']);
    expect(createEngines(resolveConfig(), ['pdf'])[0]?.mutatesPage).toBe(false);
  });

  it('registers the AI judges only when a provider is configured (default none sends nothing)', () => {
    const names = (config: Parameters<typeof resolveConfig>[0], only?: string[]) =>
      createEngines(resolveConfig(config), only).map((e) => e.name);
    expect(names({})).not.toContain('ai-judges');
    expect(names({}, ['ai'])).toEqual([]);
    expect(names({ ai: { provider: 'mock' } })).toContain('ai-judges');
    expect(names({ ai: { provider: 'mock' } }, ['ai'])).toEqual(['ai-judges']);
    expect(
      createEngines(resolveConfig({ ai: { provider: 'mock' } })).find((e) => e.name === 'ai-judges')
        ?.mutatesPage,
    ).toBe(false);
  });

  it('registers the persona engine only when persona tasks are configured', () => {
    const personas = {
      tasks: [
        {
          id: 'pay',
          goal: 'Pay',
          match: 'checkout',
          constraint: 'keyboard-only',
          steps: [{ name: 'Pay now' }],
          success: { text: 'Paid' },
        },
      ],
    };
    const names = (config: Parameters<typeof resolveConfig>[0], only?: string[]) =>
      createEngines(resolveConfig(config), only).map((e) => e.name);
    expect(names({})).not.toContain('persona');
    expect(names({ personas: { tasks: [] } })).not.toContain('persona');
    expect(names({ personas })).toContain('persona');
    expect(names({ personas }, ['personas'])).toEqual(['persona']);
    const engine = createEngines(resolveConfig({ personas }), ['personas'])[0]!;
    expect(engine.mutatesPage).toBe(true);
    expect(() =>
      createEngines(resolveConfig({ personas: { tasks: [{ id: 'x' }] } }), ['personas']),
    ).toThrow(/Invalid personas config/);
  });

  it('fails fast with the env var name when a remote provider has no key', () => {
    expect(() =>
      createEngines(
        resolveConfig({
          ai: { provider: 'anthropic', apiKeyEnv: 'CLEAR_A11Y_TEST_KEY_THAT_IS_NOT_SET' },
        }),
      ),
    ).toThrow(/CLEAR_A11Y_TEST_KEY_THAT_IS_NOT_SET/);
  });
});

describe('tier policy for AI engines', () => {
  it('never lets an ai-* engine produce a violation on its own', () => {
    const forged = f('#team-photo', 'violation', 'ai-alt-text');
    expect(finalizeFindings([forged])[0]!.tier).toBe('likely');
    // A deterministic violation on the same target, page and SC confirms it.
    const confirmed = finalizeFindings([forged, { ...f('#team-photo', 'violation'), id: 'd' }]);
    expect(confirmed.find((x) => x.engine === 'ai-alt-text')!.tier).toBe('violation');
  });
});

describe('withTimeout', () => {
  it('rejects slow work', async () => {
    await expect(withTimeout(new Promise(() => undefined), 10, 'slow')).rejects.toThrow(
      /slow timed out/,
    );
    await expect(withTimeout(Promise.resolve(1), 10, 'fast')).resolves.toBe(1);
  });

  it('waits longer by the time spent waiting for flow replays (ADR 0035, Amendment 2)', async () => {
    vi.useFakeTimers();
    try {
      let waited = 0;
      let settled = false;
      const run = withTimeout(new Promise(() => undefined), 100, 'engine', () => waited).catch(
        (err: unknown) => {
          settled = true;
          throw err;
        },
      );
      run.catch(() => undefined);
      waited = 50;
      await vi.advanceTimersByTimeAsync(100);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(50);
      expect(settled).toBe(true);
      await expect(run).rejects.toThrow(/engine timed out after 100ms/);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('groupDefaultSizeTargets (one default-size question per page view, #207)', () => {
  const question =
    "This plain link or button is drawn at the browser's default size for its text. Did the page make it this small some other way?";
  const visual = (
    selector: string,
    opts: {
      tier?: 'violation' | 'needs-review';
      reason?: string;
      state?: string;
      url?: string;
      data?: Record<string, unknown>;
    } = {},
  ): Finding => {
    const tier = opts.tier ?? 'needs-review';
    return createFinding({
      ruleId: 'visual/target-size',
      wcag: ['2.5.8'],
      tier,
      confidence: tier === 'violation' ? 0.95 : 0.5,
      engine: 'engine-visual',
      page: { url: opts.url ?? 'u', state: opts.state ?? 'default' },
      target: { selector },
      message: `This target ${selector} is 40 x 18 CSS px`,
      evidence: {
        html: `<a id="${selector.slice(1)}">`,
        data: {
          width: 40,
          height: 18,
          neighbor: '#next',
          authorSized: tier === 'violation',
          reason: opts.reason ?? (tier === 'violation' ? 'measured' : 'default-size'),
          ...opts.data,
        },
      },
      ...(tier === 'needs-review' ? { question } : {}),
    });
  };
  const axe = (selector: string): Finding =>
    createFinding({
      ruleId: 'static/target-size',
      wcag: ['2.5.8'],
      tier: 'violation',
      confidence: 0.95,
      engine: 'engine-static',
      page: { url: 'u', state: 'default' },
      target: { selector },
      message: 'All touch targets must be 24px large, or leave sufficient space',
      evidence: { data: { axeRule: 'target-size' } },
    });

  it('folds default-size questions on one page view into one finding on the first target', () => {
    const links = ['#a', '#b', '#c'].map((s) => visual(s));
    const out = groupDefaultSizeTargets(links);
    expect(out).toHaveLength(1);
    const [one] = out;
    expect(one!.id).toBe(links[0]!.id);
    expect(one!.target.selector).toBe('#a');
    expect(one!.tier).toBe('needs-review');
    expect(one!.evidence.html).toBe('<a id="a">');
    expect(one!.evidence.data).toMatchObject({
      reason: 'default-size',
      targetCount: 3,
      targets: [
        { selector: '#a', width: 40, height: 18, neighbor: '#next' },
        { selector: '#b', width: 40, height: 18, neighbor: '#next' },
        { selector: '#c', width: 40, height: 18, neighbor: '#next' },
      ],
    });
    expect(one!.message).toContain('3 plain links or buttons');
    expect(one!.message).toContain('#a, #b, #c');
    expect(one!.question).toMatch(/^3 plain links or buttons on this page/);
    expect(one!.question!.endsWith('?')).toBe(true);
  });

  it('caps the listed targets and gives the total', () => {
    const links = Array.from({ length: 26 }, (_, i) => visual(`#link-${i}`));
    const [one, ...rest] = groupDefaultSizeTargets(links, 20);
    expect(rest).toEqual([]);
    expect(one!.evidence.data?.['targetCount']).toBe(26);
    expect(one!.evidence.data?.['targets']).toHaveLength(20);
    expect(one!.message).toContain('#link-0, #link-1, #link-2, #link-3, #link-4 and 21 more');
    expect(one!.question).toMatch(/^26 plain links/);
  });

  it('keeps author-sized violations and equivalent-control questions one per target', () => {
    const findings = [
      visual('#a'),
      visual('#b'),
      visual('#icon-1', { tier: 'violation' }),
      visual('#icon-2', { tier: 'violation' }),
      visual('#arrow', { reason: 'equivalent-name' }),
    ];
    const out = groupDefaultSizeTargets(findings);
    expect(out.map((f) => `${f.target.selector} ${f.tier} ${f.evidence.data?.['reason']}`)).toEqual(
      [
        '#a needs-review default-size',
        '#icon-1 violation measured',
        '#icon-2 violation measured',
        '#arrow needs-review equivalent-name',
      ],
    );
  });

  it('groups per page URL, state and viewport', () => {
    const findings = [
      visual('#a'),
      visual('#b'),
      visual('#a', { state: 'menu-open' }),
      visual('#a', { url: 'v' }),
      visual('#b', { url: 'v' }),
    ];
    const out = groupDefaultSizeTargets(findings);
    expect(out.map((f) => [f.page.url, f.page.state, f.evidence.data?.['targetCount']])).toEqual([
      ['u', 'default', 2],
      ['u', 'menu-open', undefined],
      ['v', 'default', 2],
    ]);
  });

  it('leaves a lone question alone and is idempotent', () => {
    const lone = [visual('#a')];
    expect(groupDefaultSizeTargets(lone)).toEqual(lone);
    const once = groupDefaultSizeTargets([visual('#a'), visual('#b')]);
    expect(groupDefaultSizeTargets(once)).toEqual(once);
  });

  it('counts a target the phone-width pass reported again once', () => {
    const out = groupDefaultSizeTargets([
      visual('#a'),
      visual('#b'),
      visual('#a', { data: { viewportWidth: 375 } }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]!.evidence.data?.['targetCount']).toBe(2);
  });

  it('runs after the overlap merge and settle, so axe findings on every grouped target stay settled', () => {
    const pass = {
      ruleId: 'visual/target-size',
      wcag: ['2.5.8'],
      engine: 'engine-visual',
      page: { url: 'u', state: 'default', viewport: 'desktop' },
      selector: '#inline',
      evidence: { data: { reason: 'inline' } },
    };
    const findings = [
      axe('#a'),
      visual('#a'),
      axe('#b'),
      visual('#b'),
      axe('#c'),
      visual('#c'),
      axe('#inline'),
    ];
    const merged = mergeOverlappingRules(findings);
    const settled = settleOverlapsWithPasses(merged, [pass]);
    const { findings: kept } = resolveWithPasses(settled.findings, [pass]);
    const out = groupDefaultSizeTargets(kept);
    expect(settled.resolved.map((r) => r.finding.target.selector)).toEqual(['#inline']);
    expect(out.map((f) => `${f.ruleId} ${f.tier}`)).toEqual(['visual/target-size needs-review']);
    expect(out[0]!.evidence.data).toMatchObject({
      targetCount: 3,
      alsoReportedBy: ['static/target-size'],
    });
  });

  it('never folds a finding from an AI engine', () => {
    const ai = { ...visual('#b'), engine: 'ai-judge' };
    expect(groupDefaultSizeTargets([visual('#a'), ai])).toHaveLength(2);
  });
});
