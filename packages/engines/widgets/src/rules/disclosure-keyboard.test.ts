import {
  disclosureKeyboardRule,
  evaluateDisclosure,
  isOffCanvas,
  type DisclosureState,
  type RegionPlacement,
} from './disclosure-keyboard.js';

const closed: DisclosureState = { expanded: 'false', regionVisible: false };
const opened: DisclosureState = { expanded: 'true', regionVisible: true };
const obs = (
  after: Partial<Record<'Enter' | 'Space' | 'click', DisclosureState>>,
  tabbable = true,
) => ({
  button: '#toggle',
  region: '#panel',
  tabbable,
  initial: closed,
  after: { Enter: closed, Space: closed, click: closed, ...after },
});

describe('widgets/disclosure-keyboard', () => {
  it('has rule metadata', () => {
    expect(disclosureKeyboardRule.id).toBe('widgets/disclosure-keyboard');
    expect(disclosureKeyboardRule.wcag).toEqual(['2.1.1', '4.1.2']);
  });

  it('does not flag a native button disclosure', () => {
    expect(evaluateDisclosure(obs({ Enter: opened, Space: opened, click: opened }))).toEqual([]);
  });

  it('flags a toggle that only works with the mouse', () => {
    const [p] = evaluateDisclosure(obs({ click: opened }));
    expect(p).toMatchObject({ tier: 'violation', wcag: ['2.1.1'], selector: '#toggle' });
  });

  it('mentions when the toggle is not even focusable', () => {
    expect(evaluateDisclosure(obs({ click: opened }, false))[0]?.message).toMatch(/Tab sequence/);
  });

  it('asks for review when only Enter (or only Space) works', () => {
    const [p] = evaluateDisclosure(obs({ Enter: opened, click: opened }));
    expect(p).toMatchObject({ tier: 'needs-review', wcag: ['2.1.1'] });
    expect(p?.question).toContain('Space');
  });

  it('flags aria-expanded that disagrees with the shown content', () => {
    const stale = { expanded: 'false', regionVisible: true };
    const [p] = evaluateDisclosure(obs({ Enter: stale, Space: stale, click: stale }));
    expect(p).toMatchObject({ tier: 'violation', wcag: ['4.1.2'] });
  });

  it('flags a mismatch at load', () => {
    const [p] = evaluateDisclosure({
      ...obs({}),
      initial: { expanded: 'true', regionVisible: false },
      after: {
        Enter: { expanded: 'true', regionVisible: false },
        Space: { expanded: 'true', regionVisible: false },
        click: { expanded: 'true', regionVisible: false },
      },
    });
    expect(p).toMatchObject({ tier: 'violation', wcag: ['4.1.2'] });
    expect(p?.message).toMatch(/^At load/);
  });

  it('ignores a control that does nothing at all', () => {
    expect(evaluateDisclosure(obs({}))).toEqual([]);
  });
});

describe('isOffCanvas', () => {
  // A 1280x720 viewport on a page that scrolls to 2000px.
  const at = (box: Partial<RegionPlacement>): RegionPlacement => ({
    left: 0,
    top: 0,
    right: 260,
    bottom: 720,
    fixed: false,
    viewport: { width: 1280, height: 720 },
    scroll: { x: 0, y: 0 },
    page: { width: 1280, height: 2000 },
    ...box,
  });

  it('treats a fixed drawer moved past the right edge as not shown', () => {
    expect(isOffCanvas(at({ fixed: true, left: 1280, right: 1540 }))).toBe(true);
  });

  it('treats a fixed drawer moved past the left edge as not shown', () => {
    expect(isOffCanvas(at({ fixed: true, left: -260, right: 0 }))).toBe(true);
  });

  it('treats an open fixed drawer as shown', () => {
    expect(isOffCanvas(at({ fixed: true, left: 1020, right: 1280 }))).toBe(false);
  });

  it('treats content parked at -9999px as not shown', () => {
    expect(isOffCanvas(at({ left: -9999, right: -9739 }))).toBe(true);
  });

  it('treats content below the fold as shown, since scrolling reaches it', () => {
    expect(isOffCanvas(at({ top: 1200, bottom: 1400 }))).toBe(false);
  });

  it('treats a fixed box below the viewport as not shown, since scrolling never reaches it', () => {
    expect(isOffCanvas(at({ fixed: true, top: 720, bottom: 1000 }))).toBe(true);
  });

  it('lets evaluateDisclosure accept aria-expanded="false" on an off-canvas drawer', () => {
    const regionVisible = !isOffCanvas(at({ fixed: true, left: 1280, right: 1540 }));
    const shut: DisclosureState = { expanded: 'false', regionVisible };
    expect(
      evaluateDisclosure({
        button: '#menu',
        region: '#drawer',
        tabbable: true,
        initial: shut,
        after: { Enter: opened, Space: opened, click: opened },
      }),
    ).toEqual([]);
  });
});
