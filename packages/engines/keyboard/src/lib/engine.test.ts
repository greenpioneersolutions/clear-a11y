import type { PageContext } from '@clear-a11y/browser';
import type { IncompletePageReason } from '@clear-a11y/core';
import { focusOrderBackwardRule } from '../rules/focus-order-backward.js';
import { keyboardTrapRule } from '../rules/keyboard-trap.js';
import {
  createKeyboardEngine,
  cycleInOneModal,
  ENGINE_NAME,
  Findings,
  reportWalkGap,
  runsDefaultStateChecks,
  walkGap,
  type Draft,
} from './engine.js';
import { parseKeyboardOptions } from './options.js';
import { clipAround } from './screenshot.js';
import { toFocusStop, type WalkStop } from './walker.js';

describe('createKeyboardEngine', () => {
  it('exposes the engine name and needs its own page load', () => {
    const engine = createKeyboardEngine();
    expect(engine.name).toBe(ENGINE_NAME);
    expect(engine.mutatesPage).toBe(true);
  });

  it('runs on recorded flow steps (ADR 0035)', () => {
    expect(createKeyboardEngine().runsOnFlowSteps).toBe(true);
  });

  it('keeps the checks that load the page again off flow steps, so it never resets one', () => {
    expect(runsDefaultStateChecks(undefined)).toBe(true);
    expect(runsDefaultStateChecks({ kind: 'default' })).toBe(true);
    // A recorded flow's step: the walk and its checks run, the reloading probes and F52 don't,
    // so the engine never calls ctx.restore there today.
    expect(runsDefaultStateChecks({ kind: 'flow' })).toBe(false);
    expect(runsDefaultStateChecks({ kind: 'dialog' })).toBe(false);
  });
});

describe('Findings cap', () => {
  const page = { url: 'http://localhost/', state: 'default', viewport: 'desktop' };
  function setup(maxPerRule: number) {
    const reports: { reason: IncompletePageReason; ruleId?: string }[] = [];
    // Only the fields Findings reads; a full PageContext needs a browser.
    const ctx = {
      config: { output: { screenshots: false } },
      reportIncomplete: (reason: IncompletePageReason, options?: { ruleId?: string }) =>
        reports.push({ reason, ...options }),
    } as unknown as PageContext;
    return { out: new Findings(ctx, page, maxPerRule), reports };
  }
  const draft = (rule: Draft['rule'], selector: string): Draft => ({
    rule,
    selector,
    message: 'm',
    confidence: 1,
    evidence: {},
  });

  it('reports the rule once when the cap drops a finding', async () => {
    const { out, reports } = setup(1);
    await out.add(draft(focusOrderBackwardRule, '#a'), undefined);
    await out.add(draft(focusOrderBackwardRule, '#b'), undefined);
    await out.add(draft(focusOrderBackwardRule, '#c'), undefined);
    await out.add(draft(keyboardTrapRule, 'body'), undefined);
    expect(out.list.map((f) => f.target.selector)).toEqual(['#a', 'body']);
    expect(reports).toEqual([{ reason: 'cap', ruleId: focusOrderBackwardRule.id }]);
  });

  it('saves no screenshot for null, and reports a masked flow step', async () => {
    const saved: string[] = [];
    const ctx = {
      config: { output: { screenshots: true } },
      artifacts: { save: async (name: string) => (saved.push(name), `memory:${name}`) },
      screenshotMasking: {},
    } as unknown as PageContext;
    const out = new Findings(ctx, page, 5);
    expect(out.masked).toBe(true);
    await out.add(draft(focusOrderBackwardRule, '#a'), null);
    expect(saved).toEqual([]);
    expect(out.list[0]?.evidence.screenshot).toBeUndefined();
    await out.add(draft(focusOrderBackwardRule, '#b'), Buffer.from('masked crop'));
    expect(saved).toEqual(['keyboard-focus-order-backward']);
    expect(setup(1).out.masked).toBe(false);
  });

  it('reports nothing under the cap', async () => {
    const { out, reports } = setup(2);
    await out.add(draft(focusOrderBackwardRule, '#a'), undefined);
    await out.add(draft(focusOrderBackwardRule, '#b'), undefined);
    expect(out.list).toHaveLength(2);
    expect(reports).toEqual([]);
  });
});

describe('walkGap', () => {
  const stop = (selector: string, index: number, inOverlay = false): WalkStop =>
    ({ selector, index, inOverlay }) as WalkStop;
  const stopsOf = (names: string[], inOverlay = false) =>
    names.map((n, i) => stop(n, i, inOverlay));
  const noDialog = { tabbable: null, dialogOverlay: false };
  const listed = (selectors: string[], inShadow = false) => ({ selectors, inShadow });
  const othersUnvisited = listed(['x', 'y', 'z', 'w', 'v', 'u', 't', 's', 'r']);

  it('gives no gap when the walk wrapped', () => {
    const walk = { end: 'wrapped' as const, stops: stopsOf(['a']), sequence: ['a', null] };
    expect(walkGap(walk, noDialog)).toBeNull();
  });

  it.each(['max', 'frame'] as const)('gives cap when the walk ended %s', (end) => {
    expect(walkGap({ end, stops: [], sequence: [] }, noDialog)).toBe('cap');
  });

  describe('cycle', () => {
    const walk = {
      end: 'cycle' as const,
      stops: stopsOf(['a', 'b', 'c']),
      sequence: ['a', 'b', 'c', 'a'],
    };

    it('gives no gap when the walk visited every listed tabbable element', () => {
      expect(walkGap(walk, { tabbable: listed(['a', 'b', 'c']), dialogOverlay: false })).toBeNull();
      expect(walkGap(walk, { tabbable: listed(['c', 'a']), dialogOverlay: false })).toBeNull();
      expect(walkGap(walk, { tabbable: listed([]), dialogOverlay: false })).toBeNull();
    });

    it('gives incomplete when listed tabbable elements were left unvisited', () => {
      const tabbable = listed(['a', 'b', 'c', 'd', 'e']);
      expect(walkGap(walk, { tabbable, dialogOverlay: false })).toBe('incomplete');
    });

    it('gives incomplete when one listed element is unvisited, even with more stops than listed', () => {
      // Extra stops (an opacity-0 input, a scroller) must not make up for an unvisited one.
      expect(walkGap(walk, { tabbable: listed(['a', 'd']), dialogOverlay: false })).toBe(
        'incomplete',
      );
    });

    it('gives incomplete when an open shadow root holds a tabbable element', () => {
      const tabbable = listed(['a', 'b', 'c'], true);
      expect(walkGap(walk, { tabbable, dialogOverlay: false })).toBe('incomplete');
    });

    it('counts a named radio group as seen when any one of its radios was a stop', () => {
      // Tab stops on one radio per group: `b` stands for the group, `r2` and `r3` are skipped.
      const radioGroups = [['b', 'r2', 'r3']];
      const tabbable = { selectors: ['a', 'c'], radioGroups, inShadow: false };
      expect(walkGap(walk, { tabbable, dialogOverlay: false })).toBeNull();
    });

    it('gives incomplete when no radio of a named group was a stop', () => {
      const radioGroups = [['r1', 'r2']];
      const tabbable = { selectors: ['a', 'b', 'c'], radioGroups, inShadow: false };
      expect(walkGap(walk, { tabbable, dialogOverlay: false })).toBe('incomplete');
    });

    it('gives incomplete when the tabbable list is unknown', () => {
      expect(walkGap(walk, noDialog)).toBe('incomplete');
    });

    it('gives no gap in a dialog when every cycle member is inside the overlay', () => {
      const w = { ...walk, stops: stopsOf(['a', 'b', 'c'], true) };
      expect(walkGap(w, { tabbable: othersUnvisited, dialogOverlay: true })).toBeNull();
    });

    it('gives incomplete in a dialog when one cycle member is outside the overlay', () => {
      const w = { ...walk, stops: [stop('a', 0, true), stop('b', 1, true), stop('c', 2, false)] };
      expect(walkGap(w, { tabbable: othersUnvisited, dialogOverlay: true })).toBe('incomplete');
    });

    it('gives incomplete without a dialog overlay, even when all members are inside', () => {
      const w = { ...walk, stops: stopsOf(['a', 'b', 'c'], true) };
      expect(walkGap(w, { tabbable: othersUnvisited, dialogOverlay: false })).toBe('incomplete');
    });

    it('only checks the members of the cycle, not stops before it', () => {
      const w = {
        end: 'cycle' as const,
        stops: [stop('a', 0), stop('b', 1), stop('c', 2, true), stop('d', 3, true)],
        sequence: ['a', 'b', 'c', 'd', 'c'],
      };
      expect(walkGap(w, { tabbable: othersUnvisited, dialogOverlay: true })).toBeNull();
    });

    it('gives incomplete when the sequence has no cycle', () => {
      const w = { end: 'cycle' as const, stops: stopsOf(['a']), sequence: ['a', 'b'] };
      expect(walkGap(w, { tabbable: othersUnvisited, dialogOverlay: true })).toBe('incomplete');
    });

    // A modal dialog open when the page loads (modal-contained-ok.html, #196): the default state
    // has no overlay selector, but Tab stays in the open aria-modal dialog on purpose.
    const modalOf = (entries: [string, number | null][]) => new Map(entries);

    it('gives no gap when every cycle member is in one open modal dialog', () => {
      const facts = {
        tabbable: othersUnvisited,
        dialogOverlay: false,
        modalOf: modalOf([
          ['a', 0],
          ['b', 0],
          ['c', 0],
        ]),
      };
      expect(walkGap(walk, facts)).toBeNull();
    });

    it('gives incomplete when a cycle member is outside every open modal dialog', () => {
      const facts = {
        tabbable: othersUnvisited,
        dialogOverlay: false,
        modalOf: modalOf([
          ['a', 0],
          ['b', 0],
          ['c', null],
        ]),
      };
      expect(walkGap(walk, facts)).toBe('incomplete');
    });

    it('gives incomplete when the cycle spans two open modal dialogs', () => {
      const facts = {
        tabbable: othersUnvisited,
        dialogOverlay: false,
        modalOf: modalOf([
          ['a', 0],
          ['b', 1],
          ['c', 1],
        ]),
      };
      expect(walkGap(walk, facts)).toBe('incomplete');
    });

    it('gives no gap for a modal open on load that the trap check closed with Escape (#196)', () => {
      // modal-contained-ok.html: Tab loops in the open aria-modal dialog. The modal read is taken
      // when the walk first loops, before the trap check's Escape closes the dialog; the
      // tabbable list, read after the walk, holds only the page behind it, never visited.
      const loopInModal = {
        end: 'cycle' as const,
        stops: stopsOf(['#email', '#subscribe', '#close']),
        sequence: ['#email', '#subscribe', '#close', '#email'],
      };
      const facts = {
        tabbable: listed(['#article', '#archive']),
        dialogOverlay: false,
        modalOf: modalOf([
          ['#email', 0],
          ['#subscribe', 0],
          ['#close', 0],
        ]),
      };
      expect(walkGap(loopInModal, facts)).toBeNull();
    });

    it('gives incomplete when the modal dialogs were not read', () => {
      expect(
        walkGap(walk, { tabbable: othersUnvisited, dialogOverlay: false, modalOf: null }),
      ).toBe('incomplete');
    });

    // overlay-beside-trigger-ok.html in its disclosure state (#196): Tab loops in the photo panel
    // the state opened, and Escape closed it. The page behind is walked in the default state.
    it('gives no gap when the loop sat in content the state opened and Escape closed it', () => {
      const facts = { tabbable: othersUnvisited, dialogOverlay: false, heldByOpenedContent: true };
      expect(walkGap(walk, facts)).toBeNull();
    });

    it('gives incomplete when the loop was not held by opened content', () => {
      const facts = { tabbable: othersUnvisited, dialogOverlay: false, heldByOpenedContent: false };
      expect(walkGap(walk, facts)).toBe('incomplete');
    });

    it('still gives incomplete for held content when the sequence has no cycle', () => {
      const w = { end: 'cycle' as const, stops: stopsOf(['a']), sequence: ['a', 'b'] };
      const facts = { tabbable: othersUnvisited, dialogOverlay: false, heldByOpenedContent: true };
      expect(walkGap(w, facts)).toBe('incomplete');
    });
  });

  it('ignores held opened content once the walk went on past a loop', () => {
    const resumed = {
      end: 'wrapped' as const,
      stops: stopsOf(['a', 'b', 'c']),
      sequence: ['a', 'b', 'a', 'c', null],
      resumed: { at: 2, sequenceAt: 3, target: 'c' },
    };
    const facts = { tabbable: listed(['a', 'b', 'c', 'd']), dialogOverlay: false };
    expect(walkGap(resumed, { ...facts, heldByOpenedContent: true })).toBe('incomplete');
  });
});

describe('walkGap after the walk went on past a Tab loop (#196)', () => {
  const stop = (selector: string, index: number): WalkStop => ({ selector, index }) as WalkStop;
  // #b and #c loop; the walk moved past them to #d and wrapped out of the page.
  const walk = {
    end: 'wrapped' as const,
    stops: ['a', 'b', 'c', 'd'].map(stop),
    sequence: ['a', 'b', 'c', 'b', 'd', null],
    resumed: { at: 3, sequenceAt: 4, target: 'd' },
  };
  const listed = (selectors: string[], inShadow = false) => ({ selectors, inShadow });

  it('gives no gap when the two parts together visited every tabbable element', () => {
    expect(walkGap(walk, { tabbable: listed(['a', 'b', 'c', 'd']), dialogOverlay: false })).toBe(
      null,
    );
  });

  it('gives incomplete when a tabbable element was left between the loop and the rest', () => {
    // `x` sits among the loop's members in the page, and Tab never reached it.
    expect(
      walkGap(walk, { tabbable: listed(['a', 'b', 'x', 'c', 'd']), dialogOverlay: false }),
    ).toBe('incomplete');
  });

  it('gives incomplete when the tabbable list is unknown or a shadow root holds more', () => {
    expect(walkGap(walk, { tabbable: null, dialogOverlay: false })).toBe('incomplete');
    expect(
      walkGap(walk, { tabbable: listed(['a', 'b', 'c', 'd'], true), dialogOverlay: false }),
    ).toBe('incomplete');
  });

  it.each(['max', 'frame'] as const)('gives cap when the second part ended %s', (end) => {
    expect(
      walkGap({ ...walk, end }, { tabbable: listed(['a', 'b', 'c', 'd']), dialogOverlay: false }),
    ).toBe('cap');
  });

  it('gives incomplete when a second loop ends the walk with elements unvisited', () => {
    const second = {
      ...walk,
      end: 'cycle' as const,
      sequence: [...walk.sequence.slice(0, 5), 'd'],
    };
    const tabbable = listed(['a', 'b', 'c', 'd', 'e']);
    expect(walkGap(second, { tabbable, dialogOverlay: false })).toBe('incomplete');
    expect(walkGap(second, { tabbable: listed(['a', 'b', 'c', 'd']), dialogOverlay: false })).toBe(
      null,
    );
  });

  it('never clears the gap from the loop being in a modal: the walk only goes on outside one', () => {
    const modalOf = new Map([
      ['b', 0],
      ['c', 0],
    ]);
    expect(
      walkGap(walk, { tabbable: listed(['a', 'b', 'c', 'd', 'e']), dialogOverlay: false, modalOf }),
    ).toBe('incomplete');
  });
});

describe('cycleInOneModal', () => {
  it('is false for an empty cycle and for members the map does not hold', () => {
    expect(cycleInOneModal([], new Map())).toBe(false);
    expect(cycleInOneModal(['a'], new Map())).toBe(false);
  });

  it('is true only when every member has the same modal', () => {
    const map = new Map<string, number | null>([
      ['a', 2],
      ['b', 2],
      ['c', null],
    ]);
    expect(cycleInOneModal(['a', 'b'], map)).toBe(true);
    expect(cycleInOneModal(['a', 'b', 'c'], map)).toBe(false);
    expect(cycleInOneModal(['c'], map)).toBe(false);
  });
});

describe('reportWalkGap', () => {
  function setup() {
    const reports: { reason: IncompletePageReason; ruleId?: string }[] = [];
    const ctx = {
      reportIncomplete: (reason: IncompletePageReason, options?: { ruleId?: string }) =>
        reports.push({ reason, ...options }),
    };
    return { ctx, reports };
  }

  it('reports one engine-wide cap', () => {
    const { ctx, reports } = setup();
    reportWalkGap(ctx, 'cap');
    expect(reports).toEqual([{ reason: 'cap' }]);
  });

  it('reports one engine-wide incomplete', () => {
    const { ctx, reports } = setup();
    reportWalkGap(ctx, 'incomplete');
    expect(reports).toEqual([{ reason: 'incomplete' }]);
  });

  it('reports nothing without a gap', () => {
    const { ctx, reports } = setup();
    reportWalkGap(ctx, null);
    expect(reports).toEqual([]);
  });

  it('tolerates a context without reportIncomplete', () => {
    expect(() => reportWalkGap({}, 'cap')).not.toThrow();
  });
});

describe('parseKeyboardOptions', () => {
  it('fills defaults and validates', () => {
    expect(parseKeyboardOptions({})).toMatchObject({ maxStops: 150, focusVisibleMaxStops: 100 });
    expect(parseKeyboardOptions(undefined).maxFindingsPerRule).toBe(10);
    expect(() => parseKeyboardOptions({ maxStops: -1 })).toThrow();
  });
});

describe('clipAround', () => {
  const viewport = { width: 1280, height: 800 };
  it('pads and clamps to the viewport', () => {
    expect(clipAround({ x: 4, y: 10, width: 50, height: 20 }, 8, viewport)).toEqual({
      x: 0,
      y: 2,
      width: 62,
      height: 36,
    });
  });
  it('returns null off screen', () => {
    expect(clipAround({ x: -9999, y: 10, width: 50, height: 20 }, 8, viewport)).toBeNull();
    expect(clipAround({ x: 10, y: 900, width: 50, height: 20 }, 8, viewport)).toBeNull();
  });
});

describe('toFocusStop', () => {
  it('keeps only evidence fields and marks backward stops', () => {
    const stop = toFocusStop(
      {
        index: 2,
        selector: '#last-name',
        name: 'Last name',
        role: 'textbox',
        tag: 'input',
        rect: { x: 336.4, y: 100.2, width: 300, height: 40 },
        client: { x: 336.4, y: 100.2, width: 300, height: 40 },
        visible: true,
        tiny: false,
        fixed: false,
        region: '',
        rtl: false,
        frame: false,
        inOverlay: false,
        hits: [],
      },
      true,
    );
    expect(stop).toEqual({
      index: 2,
      selector: '#last-name',
      name: 'Last name',
      role: 'textbox',
      rect: { x: 336, y: 100, width: 300, height: 40 },
      backward: true,
    });
  });
});
