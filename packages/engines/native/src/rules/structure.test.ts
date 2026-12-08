import { RuleMetaSchema } from '@clear-a11y/core';
import type { NativeNode } from '@clear-a11y/device';
import { createNativeEngine } from '../lib/engine.js';
import { context, node, screenOf, snapshot } from '../test/helpers.js';
import {
  checkDuplicateLabel,
  checkLabelInName,
  checkMissingLabel,
  checkMissingRole,
  checkSwipeOrder,
  controlText,
  hasExplicitLabel,
  MAX_SWIPE_ORDER_FINDINGS,
  readsUpward,
  structureChecks,
  structureRules,
} from './structure.js';

/** An accessible, tappable control (Android unless overridden). */
const control = (
  path: string,
  over: Partial<NativeNode> = {},
  children: NativeNode[] = [],
): NativeNode =>
  node(
    path,
    { accessible: true, actionable: true, focusable: true, role: 'button', ...over },
    children,
  );

/** An Android button whose label comes from content-desc. */
const described = (path: string, label: string, over: Partial<NativeNode> = {}): NativeNode =>
  control(path, { label, attributes: { 'content-desc': label }, ...over });

/** A visible text element a screen reader stops on. */
const textAt = (
  path: string,
  text: string,
  y: number,
  over: Partial<NativeNode> = {},
): NativeNode =>
  node(path, {
    accessible: true,
    role: 'text',
    label: text,
    text,
    bounds: { x: 16, y, width: 200, height: 24 },
    ...over,
  });

const root = (children: NativeNode[]): NativeNode =>
  node(
    '0',
    { type: 'android.widget.FrameLayout', bounds: { x: 0, y: 0, width: 400, height: 800 } },
    children,
  );

describe('structureRules', () => {
  it('declares the five rules with the binding criteria and tiers', () => {
    expect(structureRules.map((r) => [r.id, r.wcag, r.tier])).toEqual([
      ['native/missing-label', ['1.1.1', '4.1.2'], 'violation'],
      ['native/label-in-name', ['2.5.3'], 'likely'],
      ['native/duplicate-label', ['2.4.6'], 'needs-review'],
      ['native/missing-role', ['4.1.2'], 'likely'],
      ['native/swipe-order', ['1.3.2'], 'needs-review'],
    ]);
    for (const r of structureRules) {
      expect(RuleMetaSchema.parse(r)).toEqual(r);
      expect(r.engine).toBe('engine-native');
    }
  });

  it('exports one check per rule', () => {
    expect(structureChecks).toHaveLength(5);
  });

  it('runs through the native engine on the default snapshot only', async () => {
    const bad = root([control('0/0', { id: 'cart_button' })]);
    const good = root([control('0/0', { id: 'cart_button', label: 'Cart' })]);
    const ctx = context({
      default: snapshot(good),
      fontScaled: [snapshot(bad, { fontScale: 2 })],
      landscape: snapshot(bad, { orientation: 'landscape' }),
    });
    await expect(createNativeEngine(structureChecks).run(ctx)).resolves.toEqual([]);
  });
});

describe('native/missing-label', () => {
  it('reports an icon-only button with no label as a violation on 4.1.2', () => {
    const ctx = screenOf(
      root([
        control('0/0', { id: 'cart_button' }, [
          node('0/0/0', { type: 'android.widget.ImageView' }),
        ]),
      ]),
    );
    const [f, ...rest] = checkMissingLabel(ctx);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      ruleId: 'native/missing-label',
      tier: 'violation',
      confidence: 0.95,
      wcag: ['4.1.2'],
      engine: 'engine-native',
      page: {
        url: 'app://org.example.app/home',
        state: 'default',
        viewport: 'Pixel 8 (Android 15)',
      },
      target: { selector: 'id=cart_button', role: 'button' },
    });
    expect(f?.target.name).toBeUndefined();
    expect(f?.message).toMatch(/no accessibility label/);
    expect(f?.evidence.axTree).toContain('role=button');
  });

  it('adds 1.1.1 for image buttons, by role or by platform class', () => {
    const ctx = screenOf(
      root([
        control('0/0', { id: 'by_role', role: 'image' }),
        control('0/1', { id: 'by_type', type: 'android.widget.ImageButton' }),
        control('0/2', { id: 'ios_image', type: 'XCUIElementTypeImage', role: 'none' }),
      ]),
    );
    expect(checkMissingLabel(ctx).map((f) => [f.target.selector, f.wcag])).toEqual([
      ['id=by_role', ['1.1.1', '4.1.2']],
      ['id=by_type', ['1.1.1', '4.1.2']],
      ['id=ios_image', ['1.1.1', '4.1.2']],
    ]);
  });

  it('reports an accessible, non-actionable image with no label as likely on 1.1.1', () => {
    const ctx = screenOf(root([node('0/0', { id: 'hero', accessible: true, role: 'image' })]));
    const [f, ...rest] = checkMissingLabel(ctx);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ tier: 'likely', confidence: 0.7, wcag: ['1.1.1'] });
    expect(f?.target.selector).toBe('id=hero');
  });

  it('ignores labeled images and images hidden from screen readers', () => {
    const ctx = screenOf(
      root([
        node('0/0', { accessible: true, role: 'image', label: 'Team photo' }),
        node('0/1', { accessible: false, role: 'image' }),
      ]),
    );
    expect(checkMissingLabel(ctx)).toEqual([]);
  });

  it('does not report non-actionable, non-image elements', () => {
    const ctx = screenOf(root([node('0/0', { accessible: true, role: 'none' })]));
    expect(checkMissingLabel(ctx)).toEqual([]);
  });

  it('does not flag a container labeled by the text inside it', () => {
    const ctx = screenOf(
      root([
        control('0/0', { role: 'none', type: 'android.view.ViewGroup' }, [
          node('0/0/0', { type: 'android.widget.TextView', text: 'Continue', label: 'Continue' }),
        ]),
        control('0/1', { type: 'XCUIElementTypeButton' }, [node('0/1/0', { label: 'Settings' })]),
      ]),
    );
    expect(checkMissingLabel(ctx)).toEqual([]);
  });

  it('still flags a container whose only text is hidden or an icon-font glyph', () => {
    const ctx = screenOf(
      root([
        control('0/0', { id: 'hidden_text' }, [node('0/0/0', { text: 'Cart', visible: false })]),
        control('0/1', { id: 'glyph' }, [node('0/1/0', { text: '', label: '' })]),
        control('0/2', { id: 'glyph_label', label: '', text: '' }),
      ]),
    );
    expect(checkMissingLabel(ctx).map((f) => f.target.selector)).toEqual([
      'id=hidden_text',
      'id=glyph',
      'id=glyph_label',
    ]);
  });

  it('ignores disabled, invisible and non-accessible controls', () => {
    const ctx = screenOf(
      root([
        control('0/0', { enabled: false }),
        control('0/1', { visible: false }),
        control('0/2', { accessible: false }),
      ]),
    );
    expect(checkMissingLabel(ctx)).toEqual([]);
    expect(ctx.passes).toEqual([]);
  });

  it('records a pass for each labeled control, with the matching criteria', () => {
    const ctx = screenOf(
      root([
        control('0/0', { id: 'buy', label: 'Buy' }),
        control('0/1', { label: 'Close', type: 'android.widget.ImageButton' }),
        control('0/2', { id: 'unlabeled' }),
      ]),
    );
    const findings = checkMissingLabel(ctx);
    expect(findings.map((f) => f.target.selector)).toEqual(['id=unlabeled']);
    expect(ctx.passes).toEqual([
      {
        ruleId: 'native/missing-label',
        wcag: ['4.1.2'],
        selector: 'id=buy',
        evidence: { axTree: expect.stringContaining('label="Buy"') },
      },
      {
        ruleId: 'native/missing-label',
        wcag: ['1.1.1', '4.1.2'],
        selector: 'android.widget.ImageButton@0/1',
        evidence: { axTree: expect.stringContaining('label="Close"') },
      },
    ]);
  });

  it('works without a pass recorder', () => {
    const ctx = screenOf(root([control('0/0', { label: 'Buy' })]));
    delete ctx.recordPass;
    expect(checkMissingLabel(ctx)).toEqual([]);
  });
});

describe('native/label-in-name', () => {
  it('flags an Android button whose content-desc does not contain its text', () => {
    const ctx = screenOf(
      root([described('0/0', 'Submit form', { id: 'send_button', text: 'Send' })]),
    );
    const [f, ...rest] = checkLabelInName(ctx);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      ruleId: 'native/label-in-name',
      tier: 'likely',
      confidence: 0.85,
      wcag: ['2.5.3'],
      target: { selector: 'id=send_button', name: 'Submit form' },
      evidence: { data: { label: 'Submit form', visibleText: 'Send' } },
    });
    expect(f?.message).toContain('"Send"');
    expect(f?.message).toContain('"Submit form"');
  });

  it('reads the visible text from children', () => {
    const ctx = screenOf(
      root([
        control('0/0', { label: 'Submit form', attributes: { 'content-desc': 'Submit form' } }, [
          node('0/0/0', { text: 'Send', label: 'Send' }),
        ]),
      ]),
    );
    const findings = checkLabelInName(ctx);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.evidence.data).toEqual({ label: 'Submit form', visibleText: 'Send' });
  });

  it('passes when the label contains the visible text, ignoring case and punctuation', () => {
    const ctx = screenOf(
      root([
        described('0/0', 'Send message', { text: 'Send' }),
        described('0/1', 'add to cart, blue shoes', { text: 'Add to cart!' }),
        described('0/2', 'Send', { text: 'SEND' }),
      ]),
    );
    expect(checkLabelInName(ctx)).toEqual([]);
  });

  it('does not treat a label derived from the text as explicit (Android, no content-desc)', () => {
    const ctx = screenOf(root([control('0/0', { label: 'Send', text: 'Send now' })]));
    expect(checkLabelInName(ctx)).toEqual([]);
  });

  it('on iOS, flags a label that differs from the drawn text and does not contain it', () => {
    const ios = (children: NativeNode[]): NativeNode =>
      node(
        '0',
        { type: 'XCUIElementTypeWindow', bounds: { x: 0, y: 0, width: 400, height: 800 } },
        children,
      );
    const ctx = screenOf(
      ios([
        control('0/0', { id: 'send_button', type: 'XCUIElementTypeButton', label: 'Submit form' }, [
          node('0/0/0', { type: 'XCUIElementTypeStaticText', text: 'Send' }),
        ]),
        control('0/1', { id: 'same', type: 'XCUIElementTypeButton', label: 'Save' }, [
          node('0/1/0', { type: 'XCUIElementTypeStaticText', text: 'Save' }),
        ]),
      ]),
      'ios',
    );
    expect(checkLabelInName(ctx).map((f) => f.target.selector)).toEqual(['id=send_button']);
  });

  it('skips controls with no visible text or only symbols and icon glyphs', () => {
    const ctx = screenOf(
      root([
        described('0/0', 'Close'),
        described('0/1', 'Close', { text: '×' }),
        described('0/2', 'Cart', { children: [node('0/2/0', { text: '' })] }),
      ]),
    );
    expect(checkLabelInName(ctx)).toEqual([]);
  });

  it('ignores text inside nested controls', () => {
    const ctx = screenOf(
      root([
        described('0/0', 'Blue shoes', {
          role: 'cell',
          children: [
            node('0/0/0', { text: 'Blue shoes' }),
            described('0/0/1', 'Buy blue shoes', { text: 'Buy' }),
          ],
        }),
      ]),
    );
    expect(checkLabelInName(ctx)).toEqual([]);
  });

  it('still flags a nested control whose own label misses its text', () => {
    const ctx = screenOf(
      root([
        described('0/0', 'Blue shoes', {
          role: 'cell',
          children: [
            node('0/0/0', { text: 'Blue shoes' }),
            described('0/0/1', 'Purchase', { id: 'buy', text: 'Buy' }),
          ],
        }),
      ]),
    );
    expect(checkLabelInName(ctx).map((f) => f.target.selector)).toEqual(['id=buy']);
  });

  it('ignores disabled, invisible and non-actionable elements', () => {
    const ctx = screenOf(
      root([
        described('0/0', 'Submit form', { text: 'Send', enabled: false }),
        described('0/1', 'Submit form', { text: 'Send', visible: false }),
        described('0/2', 'Submit form', { text: 'Send', actionable: false }),
      ]),
    );
    expect(checkLabelInName(ctx)).toEqual([]);
  });
});

describe('controlText', () => {
  it('joins visible text of the control and its children, skipping nested controls', () => {
    const n = control('0', { text: 'Card' }, [
      node('0/0', { text: ' Title ' }),
      node('0/1', { text: 'Hidden', visible: false }),
      control('0/2', { text: 'Buy' }, [node('0/2/0', { text: 'now' })]),
      node('0/3', {}, [node('0/3/0', { text: '$5' })]),
    ]);
    expect(controlText(n)).toBe('Card Title $5');
  });
});

describe('hasExplicitLabel', () => {
  it('uses content-desc on Android', () => {
    expect(hasExplicitLabel(described('0', 'Send'), 'android')).toBe(true);
    expect(hasExplicitLabel(control('0', { label: 'Send', text: 'Send' }), 'android')).toBe(false);
    expect(
      hasExplicitLabel(
        control('0', { label: 'Send', attributes: { 'content-desc': '  ' } }),
        'android',
      ),
    ).toBe(false);
  });

  it('compares the label with the drawn text on iOS', () => {
    expect(hasExplicitLabel(control('0', { label: 'Submit', text: 'Send' }), 'ios')).toBe(true);
    expect(hasExplicitLabel(control('0', { label: 'Send', text: 'Send' }), 'ios')).toBe(false);
  });

  it('is false without a label', () => {
    expect(hasExplicitLabel(control('0', { attributes: { 'content-desc': 'x' } }), 'android')).toBe(
      false,
    );
    expect(hasExplicitLabel(control('0', { text: 'Send' }), 'ios')).toBe(false);
  });
});

describe('native/duplicate-label', () => {
  const more = (i: number, label = 'More'): NativeNode =>
    control(`0/${i}`, {
      id: `more_${i + 1}`,
      label,
      bounds: { x: 300, y: 100 + i * 60, width: 48, height: 48 },
    });

  it('reports one needs-review finding per group, on the first control', () => {
    const ctx = screenOf(root([more(0), more(1), more(2, 'more!')]));
    const [f, ...rest] = checkDuplicateLabel(ctx);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      ruleId: 'native/duplicate-label',
      tier: 'needs-review',
      confidence: 0.5,
      wcag: ['2.4.6'],
      target: { selector: 'id=more_1', name: 'More' },
      question: 'Do all 3 controls labeled "More" do the same thing?',
      evidence: { data: { count: 3, others: ['id=more_2', 'id=more_3'] } },
    });
  });

  it('reports each group separately', () => {
    const ctx = screenOf(
      root([more(0), more(1, 'Edit'), more(2), more(3, 'Edit'), more(4, 'Delete')]),
    );
    expect(
      checkDuplicateLabel(ctx).map((f) => [f.target.selector, f.evidence.data?.['others']]),
    ).toEqual([
      ['id=more_1', ['id=more_3']],
      ['id=more_2', ['id=more_4']],
    ]);
  });

  it('passes distinct labels and ignores unlabeled, non-actionable, disabled and hidden nodes', () => {
    const ctx = screenOf(
      root([
        more(0, 'More about Blue shoes'),
        more(1, 'More about Red shoes'),
        control('0/2'),
        control('0/3'),
        node('0/4', { accessible: true, label: 'More about Blue shoes' }),
        more(5, 'More about Red shoes'),
      ]),
    );
    const disabled = more(6, 'More about Blue shoes');
    disabled.enabled = false;
    const hidden = more(7, 'More about Blue shoes');
    hidden.visible = false;
    ctx.capture.default.root.children.push(disabled, hidden);
    // Only the two "More about Red shoes" controls share a usable label.
    expect(checkDuplicateLabel(ctx).map((f) => f.target.selector)).toEqual(['id=more_2']);
  });
});

describe('native/missing-role', () => {
  it('flags an accessible, tappable element with no role', () => {
    const ctx = screenOf(
      root([
        control('0/0', { id: 'continue_pressable', role: 'none', type: 'android.view.ViewGroup' }, [
          node('0/0/0', { text: 'Continue', label: 'Continue' }),
        ]),
      ]),
    );
    const [f, ...rest] = checkMissingRole(ctx);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      ruleId: 'native/missing-role',
      tier: 'likely',
      confidence: 0.8,
      wcag: ['4.1.2'],
      target: { selector: 'id=continue_pressable', role: 'none' },
    });
  });

  it('asks for review instead on an Android plain View, which may carry a role the page source hides', () => {
    // React Native reports accessibilityRole="link" as a clickable android.view.View.
    const ctx = screenOf(
      root([
        control('0/0', {
          id: 'home_link',
          role: 'none',
          type: 'android.view.View',
          label: 'Pressable without a role',
        }),
      ]),
    );
    const [f, ...rest] = checkMissingRole(ctx);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      ruleId: 'native/missing-role',
      tier: 'needs-review',
      confidence: 0.4,
      target: { selector: 'id=home_link' },
      question:
        'Does TalkBack announce a role (such as "button" or "link") for "Pressable without a role"?',
    });
    expect(f?.evidence.data).toBeUndefined();
    const unnamed = screenOf(
      root([control('0/0', { id: 'unnamed', role: 'none', type: 'android.view.View', label: '' })]),
    );
    expect(checkMissingRole(unnamed)[0]?.question).toBe(
      'Does TalkBack announce a role (such as "button" or "link") for this control?',
    );
  });

  it('asks one question for all the plain Views on a screen, naming the first three', () => {
    const links = ['Contrast', 'Keyboard', 'Missing label', 'Missing role', 'Target size'];
    const ctx = screenOf(
      root([
        ...links.map((label, i) =>
          control(`0/${i}`, { id: `link_${i}`, role: 'none', type: 'android.view.View', label }),
        ),
        control('0/9', { id: 'group', role: 'none', type: 'android.view.ViewGroup' }),
      ]),
    );
    const findings = checkMissingRole(ctx);
    expect(findings.map((f) => [f.target.selector, f.tier])).toEqual([
      ['id=group', 'likely'],
      ['id=link_0', 'needs-review'],
    ]);
    const grouped = findings[1];
    expect(grouped?.question).toBe(
      'Does TalkBack announce a role (such as "button" or "link") for each of these 5 controls: "Contrast", "Keyboard", "Missing label" and 2 more?',
    );
    expect(grouped?.message).toMatch(/^5 elements on this screen/);
    expect(grouped?.evidence.data).toEqual({
      count: 5,
      others: ['id=link_1', 'id=link_2', 'id=link_3', 'id=link_4'],
    });
  });

  it('counts unnamed plain Views in a grouped question without quoting them', () => {
    const ctx = screenOf(
      root([
        control('0/0', { id: 'a', role: 'none', type: 'android.view.View', label: '' }),
        control('0/1', { id: 'b', role: 'none', type: 'android.view.View', label: '' }),
      ]),
    );
    expect(checkMissingRole(ctx)[0]?.question).toBe(
      'Does TalkBack announce a role (such as "button" or "link") for each of these 2 controls?',
    );
  });

  it('keeps the likely tier for other Android classes and on iOS', () => {
    const ctx = screenOf(
      root([
        control('0/0', { id: 'custom', role: 'none', type: 'com.example.TapView' }),
        control('0/1', { id: 'group', role: 'none', type: 'android.view.ViewGroup' }),
      ]),
    );
    expect(checkMissingRole(ctx).map((f) => [f.target.selector, f.tier])).toEqual([
      ['id=custom', 'likely'],
      ['id=group', 'likely'],
    ]);
    const ios = screenOf(
      root([control('0/0', { id: 'other', role: 'none', type: 'android.view.View' })]),
      'ios',
    );
    expect(checkMissingRole(ios).map((f) => f.tier)).toEqual(['likely']);
  });

  it('passes controls with a role and ignores non-actionable, disabled and invisible ones', () => {
    const ctx = screenOf(
      root([
        control('0/0', { role: 'button' }),
        control('0/1', { role: 'link' }),
        node('0/2', { accessible: true, role: 'none' }),
        control('0/3', { role: 'none', enabled: false }),
        control('0/4', { role: 'none', visible: false }),
        control('0/5', { role: 'none', accessible: false }),
      ]),
    );
    expect(checkMissingRole(ctx)).toEqual([]);
  });
});

describe('readsUpward', () => {
  const r = (x: number, y: number, width = 100, height = 20) => ({ x, y, width, height });

  it('is true when the next box ends at least 8pt above the previous one and they overlap horizontally', () => {
    expect(readsUpward(r(0, 100), r(50, 72))).toBe(true); // bottom 92 = 100 - 8
  });

  it('allows small vertical overlaps and gaps under 8pt', () => {
    expect(readsUpward(r(0, 100), r(0, 73))).toBe(false); // bottom 93
    expect(readsUpward(r(0, 100), r(0, 150))).toBe(false); // below
  });

  it('is false for side-by-side columns', () => {
    expect(readsUpward(r(0, 300), r(100, 0))).toBe(false); // touching edges do not overlap
    expect(readsUpward(r(200, 300), r(0, 0))).toBe(false);
  });
});

describe('native/swipe-order', () => {
  it('flags the stop that is read after one drawn below it', () => {
    const ctx = screenOf(
      root([
        textAt('0/0', 'Step 1', 100, { id: 'step_1' }),
        textAt('0/1', 'Step 2', 40, { id: 'step_2' }),
      ]),
    );
    const [f, ...rest] = checkSwipeOrder(ctx);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      ruleId: 'native/swipe-order',
      tier: 'needs-review',
      confidence: 0.55,
      wcag: ['1.3.2'],
      target: { selector: 'id=step_2', name: 'Step 2' },
      question:
        'Is it right that the screen reader reads "Step 2" after "Step 1", although it is above it on screen?',
      evidence: { data: { previous: 'id=step_1' } },
    });
    expect(f?.evidence.focusPath).toEqual([
      {
        index: 0,
        selector: 'id=step_1',
        role: 'text',
        name: 'Step 1',
        rect: { x: 16, y: 100, width: 200, height: 24 },
      },
      {
        index: 1,
        selector: 'id=step_2',
        role: 'text',
        name: 'Step 2',
        rect: { x: 16, y: 40, width: 200, height: 24 },
        backward: true,
      },
    ]);
  });

  it('passes when reading order follows the visual order', () => {
    const ctx = screenOf(
      root([
        textAt('0/0', 'Step 1', 40),
        textAt('0/1', 'Step 2', 100),
        textAt('0/2', 'Step 3', 160),
      ]),
    );
    expect(checkSwipeOrder(ctx)).toEqual([]);
  });

  it('does not flag a column read after the bottom of the column beside it', () => {
    const ctx = screenOf(
      root([
        textAt('0/0', 'Left top', 40, { bounds: { x: 0, y: 40, width: 180, height: 24 } }),
        textAt('0/1', 'Left bottom', 300, { bounds: { x: 0, y: 300, width: 180, height: 24 } }),
        textAt('0/2', 'Right top', 40, { bounds: { x: 200, y: 40, width: 180, height: 24 } }),
      ]),
    );
    expect(checkSwipeOrder(ctx)).toEqual([]);
  });

  it('skips stops screen readers do not reach or that are disabled', () => {
    const ctx = screenOf(
      root([
        textAt('0/0', 'Step 1', 100),
        textAt('0/1', 'Hidden', 10, { visible: false }),
        textAt('0/2', 'Not a stop', 10, { accessible: false }),
        textAt('0/3', 'Disabled', 10, { enabled: false }),
        textAt('0/4', 'Step 2', 200),
      ]),
    );
    expect(checkSwipeOrder(ctx)).toEqual([]);
  });

  it('names stops by label, then visible text, then selector', () => {
    const ctx = screenOf(
      root([
        textAt('0/0', '', 300),
        node('0/1', { accessible: true, bounds: { x: 16, y: 200, width: 200, height: 24 } }, [
          node('0/1/0', { text: 'Drawn text' }),
        ]),
      ]),
    );
    const [f] = checkSwipeOrder(ctx);
    expect(f?.question).toBe(
      'Is it right that the screen reader reads "Drawn text" after "android.view.View@0/0", although it is above it on screen?',
    );
  });

  it('reports at most five reversals per screen', () => {
    const stops = Array.from({ length: 12 }, (_, i) => textAt(`0/${i}`, `Item ${i}`, 700 - i * 50));
    const findings = checkSwipeOrder(screenOf(root(stops)));
    expect(MAX_SWIPE_ORDER_FINDINGS).toBe(5);
    expect(findings.map((f) => f.target.name)).toEqual([
      'Item 1',
      'Item 2',
      'Item 3',
      'Item 4',
      'Item 5',
    ]);
  });
});
