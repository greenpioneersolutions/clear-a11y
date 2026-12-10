import type { PageContext } from '@clear-a11y/browser';
import type { IncompletePageReason } from '@clear-a11y/core';
import { focusOrderBackwardRule } from '../rules/focus-order-backward.js';
import { keyboardTrapRule } from '../rules/keyboard-trap.js';
import {
  createKeyboardEngine,
  ENGINE_NAME,
  Findings,
  reportWalkCap,
  type Draft,
} from './engine.js';
import { parseKeyboardOptions } from './options.js';
import { clipAround } from './screenshot.js';
import { toFocusStop } from './walker.js';

describe('createKeyboardEngine', () => {
  it('exposes the engine name and needs its own page load', () => {
    const engine = createKeyboardEngine();
    expect(engine.name).toBe(ENGINE_NAME);
    expect(engine.mutatesPage).toBe(true);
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

  it('reports nothing under the cap', async () => {
    const { out, reports } = setup(2);
    await out.add(draft(focusOrderBackwardRule, '#a'), undefined);
    await out.add(draft(focusOrderBackwardRule, '#b'), undefined);
    expect(out.list).toHaveLength(2);
    expect(reports).toEqual([]);
  });
});

describe('reportWalkCap', () => {
  function setup() {
    const reports: { reason: IncompletePageReason; ruleId?: string }[] = [];
    const ctx = {
      reportIncomplete: (reason: IncompletePageReason, options?: { ruleId?: string }) =>
        reports.push({ reason, ...options }),
    };
    return { ctx, reports };
  }

  it('reports one engine-wide cap when the walk used every press', () => {
    const { ctx, reports } = setup();
    reportWalkCap(ctx, 'max');
    expect(reports).toEqual([{ reason: 'cap' }]);
  });

  it.each(['wrapped', 'cycle', 'frame'] as const)('reports nothing when the walk %s', (end) => {
    const { ctx, reports } = setup();
    reportWalkCap(ctx, end);
    expect(reports).toEqual([]);
  });

  it('tolerates a context without reportIncomplete', () => {
    expect(() => reportWalkCap({}, 'max')).not.toThrow();
  });
});

describe('parseKeyboardOptions', () => {
  it('fills defaults and validates', () => {
    expect(parseKeyboardOptions({})).toMatchObject({ maxStops: 150, focusVisibleMaxStops: 40 });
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
