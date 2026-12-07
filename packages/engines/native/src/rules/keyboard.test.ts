import { RuleMetaSchema } from '@clear-a11y/core';
import type { NativeNode } from '@clear-a11y/device';
import { createNativeEngine } from '../lib/engine.js';
import {
  button,
  keyboardContext,
  node,
  rect,
  screenRoot,
  stop,
  walkOf,
} from '../test/keyboard-helpers.js';
import {
  boundsClose,
  checkFocusOrder,
  checkFocusVisible,
  checkKeyboardTrap,
  checkKeyboardUnreachable,
  isBackwardJump,
  isSameNode,
  keyboardChecks,
  keyboardRules,
  matchNode,
  type CropDifference,
} from './keyboard.js';

const first = button('0/0', 'first', rect(0, 0));
const second = button('0/1', 'second', rect(0, 100));
const third = button('0/2', 'third', rect(0, 200));
const threeButtons = (): NativeNode => screenRoot([first, second, third]);

describe('keyboard rule metadata', () => {
  it('matches the binding rule table', () => {
    expect(keyboardRules.map((r) => [r.id, r.wcag, r.tier])).toEqual([
      ['native/keyboard-unreachable', ['2.1.1'], 'likely'],
      ['native/keyboard-trap', ['2.1.2'], 'likely'],
      ['native/focus-order', ['2.4.3'], 'needs-review'],
      ['native/focus-visible', ['2.4.7'], 'likely'],
    ]);
    for (const r of keyboardRules) {
      expect(() => RuleMetaSchema.parse(r)).not.toThrow();
      expect(r.engine).toBe('engine-native');
    }
  });
});

describe('boundsClose', () => {
  it('accepts every edge within 2pt and rejects more', () => {
    expect(boundsClose(rect(0, 0), rect(2, -2, 100, 40))).toBe(true);
    expect(boundsClose(rect(0, 0), rect(0, 0, 102.5, 40))).toBe(false);
    expect(boundsClose(rect(0, 0), rect(0, 3))).toBe(false);
  });
});

describe('matchNode', () => {
  const nodes = [first, second, third];

  it('matches by id even when the path differs', () => {
    expect(matchNode({ ...second, path: '0/9', bounds: rect(300, 300) }, nodes)).toBe(second);
  });

  it('prefers the same path among nodes that share an id', () => {
    const rowA = button('0/0', 'row', rect(0, 0));
    const rowB = button('0/1', 'row', rect(0, 100));
    expect(matchNode({ ...rowB }, [rowA, rowB])).toBe(rowB);
    expect(matchNode({ ...rowB, path: '9' }, [rowA, rowB])).toBe(rowB);
  });

  it('falls back to the path, then to bounds within 2pt', () => {
    const plain = node('0/3', { bounds: rect(0, 300) });
    const all = [...nodes, plain];
    expect(matchNode(node('0/3', { bounds: rect(50, 50) }), all)).toBe(plain);
    expect(matchNode(node('7/7', { bounds: rect(1.5, 301) }), all)).toBe(plain);
    expect(matchNode(node('7/7', { bounds: rect(0, 303) }), all)).toBeUndefined();
  });

  it('does not match a path or bounds that belong to a node with another id', () => {
    expect(matchNode(button('0/1', 'other', rect(0, 100)), nodes)).toBeUndefined();
  });
});

describe('isSameNode', () => {
  it('needs the same id and the same path or bounds', () => {
    expect(isSameNode(first, { ...first, focused: true })).toBe(true);
    expect(isSameNode(first, { ...first, path: '0/5' })).toBe(true);
    expect(isSameNode(first, { ...first, id: 'x' })).toBe(false);
    expect(isSameNode(first, { ...first, path: '0/5', bounds: rect(0, 50) })).toBe(false);
  });
});

describe('isBackwardJump', () => {
  const prev = rect(0, 100);
  it('is true when the next stop ends at least 8pt above the previous one and overlaps it', () => {
    expect(isBackwardJump(prev, rect(0, 52))).toBe(true); // bottom 92 = 100 - 8
    expect(isBackwardJump(prev, rect(50, 0))).toBe(true);
  });
  it('is false when the next stop is barely above, below, or beside the previous one', () => {
    expect(isBackwardJump(prev, rect(0, 53))).toBe(false); // bottom 93
    expect(isBackwardJump(prev, rect(0, 200))).toBe(false);
    expect(isBackwardJump(prev, rect(100, 0))).toBe(false); // touches, does not overlap
    expect(isBackwardJump(prev, rect(200, 0))).toBe(false);
  });
});

describe('native/keyboard-unreachable', () => {
  it('reports nothing when the capture has no keyboard walk', () => {
    const { ctx } = keyboardContext(threeButtons());
    expect(checkKeyboardUnreachable(ctx)).toEqual([]);
  });

  it('reports nothing when a full cycle reaches every control', () => {
    const { ctx } = keyboardContext(threeButtons(), {
      keyboard: walkOf([first, second, third, first], true),
    });
    expect(checkKeyboardUnreachable(ctx)).toEqual([]);
  });

  it('reports each control a full cycle never focuses', () => {
    const { ctx } = keyboardContext(threeButtons(), {
      keyboard: walkOf([first, third, first], true),
    });
    const findings = checkKeyboardUnreachable(ctx);
    expect(findings).toHaveLength(1);
    const [f] = findings;
    expect(f).toMatchObject({
      ruleId: 'native/keyboard-unreachable',
      tier: 'likely',
      confidence: 0.8,
      wcag: ['2.1.1'],
      engine: 'engine-native',
      page: { url: 'app://org.cleara11y.fixture/keyboard', state: 'default', viewport: 'Pixel 8' },
      target: { selector: 'id=second', role: 'button', name: 'second' },
    });
    expect(f?.message).toContain('"second"');
    expect(f?.evidence.focusPath?.map((s) => s.selector)).toEqual([
      'id=first',
      'id=third',
      'id=first',
    ]);
  });

  it('does not report unreached controls when the walk did not complete a cycle', () => {
    const { ctx } = keyboardContext(threeButtons(), {
      keyboard: walkOf([first, third], false),
    });
    expect(checkKeyboardUnreachable(ctx)).toEqual([]);
  });

  it('reports one screen-level finding when nothing ever had keyboard focus', () => {
    const { ctx } = keyboardContext(threeButtons(), {
      keyboard: walkOf([undefined, undefined, undefined], false),
    });
    const findings = checkKeyboardUnreachable(ctx);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'native/keyboard-unreachable',
      tier: 'likely',
      confidence: 0.7,
      target: { selector: 'screen' },
      message: 'No control on this screen receives keyboard focus.',
    });
    expect(findings[0]?.evidence.data?.['controls']).toEqual(['id=first', 'id=second', 'id=third']);
  });

  it('reports nothing for an empty walk or a screen without controls', () => {
    const empty = keyboardContext(threeButtons(), { keyboard: { stops: [], cycled: false } });
    expect(checkKeyboardUnreachable(empty.ctx)).toEqual([]);
    const textOnly = keyboardContext(screenRoot([node('0/0', { accessible: true, text: 'Hi' })]), {
      keyboard: walkOf([undefined, undefined], false),
    });
    expect(checkKeyboardUnreachable(textOnly.ctx)).toEqual([]);
  });

  it('only expects accessible, actionable, visible and enabled controls to be reachable', () => {
    const disabled = { ...button('0/3', 'disabled', rect(0, 300)), enabled: false };
    const hidden = { ...button('0/4', 'hidden', rect(0, 400)), visible: false };
    const notExposed = { ...button('0/5', 'not_exposed', rect(0, 500)), accessible: false };
    const label = node('0/6', { accessible: true, label: 'Title', text: 'Title', id: 'title' });
    const root = screenRoot([first, second, third, disabled, hidden, notExposed, label]);
    const { ctx } = keyboardContext(root, {
      keyboard: walkOf([first, second, third, first], true),
    });
    expect(checkKeyboardUnreachable(ctx)).toEqual([]);
  });

  it('matches walk stops to the default snapshot by path or bounds when there is no id', () => {
    const plainA = node('0/0', {
      role: 'button',
      accessible: true,
      actionable: true,
      focusable: true,
      bounds: rect(0, 0),
    });
    const plainB = { ...plainA, path: '0/1', bounds: rect(0, 100) };
    const plainC = { ...plainA, path: '0/2', bounds: rect(0, 200) };
    const root = screenRoot([plainA, plainB, plainC]);
    const keyboard = walkOf(
      [
        { ...plainA, bounds: rect(0, 1) }, // same path, slightly moved
        { ...plainB, path: '3/3', bounds: rect(1, 101) }, // other path, bounds within 2pt
        { ...plainC, path: '3/4', bounds: rect(0, 205) }, // neither: not matched
        plainA,
      ],
      true,
    );
    const findings = checkKeyboardUnreachable(keyboardContext(root, { keyboard }).ctx);
    expect(findings.map((f) => f.target.selector)).toEqual(['android.view.View@0/2']);
  });

  it('counts focus on a focusable child as reaching the clickable row around it', () => {
    const child = button('0/1/0', 'row_checkbox', rect(10, 110, 20, 20));
    const row = node('0/1', {
      accessible: true,
      actionable: true,
      id: 'row',
      bounds: rect(0, 100, 400, 60),
      children: [child],
    });
    const root = screenRoot([first, row]);
    const { ctx } = keyboardContext(root, { keyboard: walkOf([first, child, first], true) });
    expect(checkKeyboardUnreachable(ctx)).toEqual([]);
  });
});

describe('native/keyboard-trap', () => {
  it('reports a node that keeps focus for 5 Tab presses in a row', () => {
    const { ctx } = keyboardContext(threeButtons(), {
      keyboard: walkOf([first, second, second, second, second, second], false),
    });
    const findings = checkKeyboardTrap(ctx);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'native/keyboard-trap',
      tier: 'likely',
      confidence: 0.85,
      wcag: ['2.1.2'],
      target: { selector: 'id=second' },
      evidence: { data: { consecutiveStops: 5, firstStop: 2 } },
    });
  });

  it('does not report 4 presses in a row', () => {
    const { ctx } = keyboardContext(threeButtons(), {
      keyboard: walkOf([first, second, second, second, second, third], false),
    });
    expect(checkKeyboardTrap(ctx)).toEqual([]);
  });

  it('reports a node only once, however long or often it traps focus', () => {
    const run = (n: NativeNode, times: number): NativeNode[] => Array<NativeNode>(times).fill(n);
    const { ctx } = keyboardContext(threeButtons(), {
      keyboard: walkOf([...run(second, 8), first, ...run(second, 6)], false),
    });
    expect(checkKeyboardTrap(ctx)).toHaveLength(1);
  });

  it('restarts the count when a press leaves nothing focused', () => {
    const { ctx } = keyboardContext(threeButtons(), {
      keyboard: walkOf([second, second, undefined, second, second, second], false),
    });
    expect(checkKeyboardTrap(ctx)).toEqual([]);
  });

  it('does not report the only control on the screen', () => {
    const { ctx } = keyboardContext(screenRoot([first]), {
      keyboard: walkOf([first, first, first, first, first], false),
    });
    expect(checkKeyboardTrap(ctx)).toEqual([]);
  });
});

describe('native/focus-order', () => {
  // "Step 2" is drawn above "Step 1" but comes after it in the tree and in the Tab order.
  const step1 = button('0/0', 'step_1', rect(0, 200), 'Step 1');
  const step2 = button('0/1', 'step_2', rect(0, 100), 'Step 2');

  it('asks about a stop clearly above the previous one', () => {
    const { ctx } = keyboardContext(screenRoot([step1, step2]), {
      keyboard: walkOf([step1, step2], false),
    });
    const findings = checkFocusOrder(ctx);
    expect(findings).toHaveLength(1);
    const [f] = findings;
    expect(f).toMatchObject({
      ruleId: 'native/focus-order',
      tier: 'needs-review',
      confidence: 0.55,
      wcag: ['2.4.3'],
      target: { selector: 'id=step_2', name: 'Step 2' },
    });
    expect(f?.question).toMatch(/\?$/);
    expect(f?.question).toContain('"Step 2"');
    expect(f?.evidence.focusPath).toEqual([
      { index: 1, selector: 'id=step_1', name: 'Step 1', role: 'button', rect: rect(0, 200) },
      {
        index: 2,
        selector: 'id=step_2',
        name: 'Step 2',
        role: 'button',
        rect: rect(0, 100),
        backward: true,
      },
    ]);
  });

  it('ignores the wrap from the last stop back to the first', () => {
    const { ctx } = keyboardContext(threeButtons(), {
      keyboard: walkOf([first, second, third, first], true),
    });
    expect(checkFocusOrder(ctx)).toEqual([]);
  });

  it('ignores stops side by side, below, or less than 8pt above', () => {
    const left = button('0/0', 'left', rect(0, 100));
    const right = button('0/1', 'right', rect(150, 60));
    const near = button('0/2', 'near', rect(0, 53));
    const { ctx } = keyboardContext(screenRoot([left, right, near]), {
      keyboard: walkOf([left, right, near, near], false),
    });
    expect(checkFocusOrder(ctx)).toEqual([]);
  });

  it('skips stops where nothing had focus', () => {
    const { ctx } = keyboardContext(screenRoot([step1, step2]), {
      keyboard: walkOf([step1, undefined, step2], false),
    });
    expect(checkFocusOrder(ctx)).toEqual([]);
  });

  it('reports at most 5 jumps per screen', () => {
    // Each stop is 100pt above the one before: 11 backward jumps.
    const ladder = Array.from({ length: 12 }, (_, i) =>
      button(`0/${i}`, `rung_${i}`, rect(0, 1200 - i * 100)),
    );
    const { ctx } = keyboardContext(screenRoot(ladder), { keyboard: walkOf(ladder, false) });
    const findings = checkFocusOrder(ctx);
    expect(findings).toHaveLength(5);
    expect(findings.map((f) => f.target.selector)).toEqual([
      'id=rung_1',
      'id=rung_2',
      'id=rung_3',
      'id=rung_4',
      'id=rung_5',
    ]);
  });
});

describe('native/focus-visible', () => {
  const same = { focused: new Uint8Array([1]), unfocused: new Uint8Array([1]) };
  const changed = { focused: new Uint8Array([1]), unfocused: new Uint8Array([2]) };
  /** Fake pixel comparison: crops with the same first byte are identical. */
  const byFirstByte: CropDifference = (a, b) => (a[0] === b[0] ? 0 : 0.4);

  it('reports a stop whose focused crop looks like the unfocused one', async () => {
    const { ctx, saved } = keyboardContext(threeButtons(), {
      keyboard: { stops: [stop(1, first, changed), stop(2, second, same)], cycled: false },
    });
    const findings = await checkFocusVisible(ctx, byFirstByte);
    expect(findings).toHaveLength(1);
    const [f] = findings;
    expect(f).toMatchObject({
      ruleId: 'native/focus-visible',
      tier: 'likely',
      confidence: 0.8,
      wcag: ['2.4.7'],
      target: { selector: 'id=second' },
      evidence: { data: { changedPixels: 0, tabStop: 2 } },
    });
    expect(saved).toEqual([{ name: `focus-visible-${f?.id}`, ext: 'png' }]);
    expect(f?.evidence.screenshot).toBe(`evidence/focus-visible-${f?.id}.png`);
  });

  it('uses a 1% threshold of changed pixels', async () => {
    const keyboard = { stops: [stop(1, first, same)], cycled: false };
    const below = await checkFocusVisible(
      keyboardContext(threeButtons(), { keyboard }).ctx,
      () => 0.0099,
    );
    const at = await checkFocusVisible(
      keyboardContext(threeButtons(), { keyboard }).ctx,
      () => 0.01,
    );
    expect(below).toHaveLength(1);
    expect(at).toEqual([]);
  });

  it('skips text fields and stops without both crops', async () => {
    const field = { ...button('0/3', 'email', rect(0, 300)), role: 'textfield' as const };
    const { ctx } = keyboardContext(screenRoot([first, second, field]), {
      keyboard: {
        stops: [
          stop(1, field, same),
          stop(2, first, { focused: same.focused }),
          stop(3, second, { unfocused: same.unfocused }),
          stop(4, undefined, same),
        ],
        cycled: false,
      },
    });
    expect(await checkFocusVisible(ctx, byFirstByte)).toEqual([]);
  });

  it('reports a node once even when the walk passes it twice', async () => {
    const { ctx } = keyboardContext(threeButtons(), {
      keyboard: {
        stops: [stop(1, first, same), stop(2, second, changed), stop(3, first, same)],
        cycled: true,
      },
    });
    const findings = await checkFocusVisible(ctx, byFirstByte);
    expect(findings.map((f) => f.target.selector)).toEqual(['id=first']);
  });

  it('skips a stop whose crops cannot be compared, and logs it', async () => {
    const { ctx, debug } = keyboardContext(threeButtons(), {
      keyboard: { stops: [stop(1, first, same)], cycled: false },
    });
    const broken: CropDifference = () => {
      throw new Error('bad PNG');
    };
    expect(await checkFocusVisible(ctx, broken)).toEqual([]);
    expect(debug.some((m) => m.includes('bad PNG'))).toBe(true);
  });

  it('skips crops that are not valid PNGs with the default pixel comparison', async () => {
    const { ctx, debug } = keyboardContext(threeButtons(), {
      keyboard: {
        stops: [
          stop(1, first, {
            focused: new Uint8Array([1, 2, 3]),
            unfocused: new Uint8Array([1, 2, 3]),
          }),
        ],
        cycled: false,
      },
    });
    expect(await checkFocusVisible(ctx)).toEqual([]);
    expect(debug).toHaveLength(1);
  });

  it('still reports when the evidence crop cannot be saved', async () => {
    const { ctx } = keyboardContext(threeButtons(), {
      keyboard: { stops: [stop(1, first, same)], cycled: false },
    });
    ctx.artifacts = {
      save: async () => {
        throw new Error('disk full');
      },
    };
    const findings = await checkFocusVisible(ctx, byFirstByte);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.evidence.screenshot).toBeUndefined();
  });
});

describe('keyboard checks in the engine', () => {
  it('report nothing without a keyboard walk', async () => {
    const { ctx } = keyboardContext(threeButtons());
    await expect(createNativeEngine(keyboardChecks).run(ctx)).resolves.toEqual([]);
  });

  it('run together on a captured walk', async () => {
    const { ctx } = keyboardContext(threeButtons(), {
      keyboard: walkOf([first, third, first], true),
    });
    const findings = await createNativeEngine(keyboardChecks).run(ctx);
    expect(findings.map((f) => f.ruleId)).toEqual(['native/keyboard-unreachable']);
  });
});
