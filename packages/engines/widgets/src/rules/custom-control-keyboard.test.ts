import {
  activationVerdict,
  customControlKeyboardRule,
  type ActivationObservation,
} from './custom-control-keyboard.js';

const obs = (o: Partial<ActivationObservation>): ActivationObservation => ({
  selector: '#ctl',
  role: 'button',
  click: true,
  enter: true,
  space: true,
  ...o,
});

describe('widgets/custom-control-keyboard', () => {
  it('has rule metadata', () => {
    expect(customControlKeyboardRule.id).toBe('widgets/custom-control-keyboard');
    expect(customControlKeyboardRule.wcag).toEqual(['2.1.1', '4.1.2']);
  });

  describe('activationVerdict', () => {
    it('accepts a custom button that works with click, Enter and Space', () => {
      expect(activationVerdict(obs({}))).toEqual([]);
    });

    it('reports nothing when the click changes nothing either', () => {
      expect(activationVerdict(obs({ click: false, enter: false, space: false }))).toEqual([]);
    });

    it('is a violation when a click works and neither key does (retest/after.html #notify)', () => {
      const [p, ...rest] = activationVerdict(obs({ enter: false, space: false }));
      expect(rest).toEqual([]);
      expect(p).toMatchObject({
        ruleId: 'widgets/custom-control-keyboard',
        wcag: ['2.1.1'],
        tier: 'violation',
        selector: '#ctl',
      });
      expect(p?.message).toContain('role="button"');
    });

    it('is a violation for a focusable element with no role and dead keys', () => {
      const [p] = activationVerdict(obs({ role: null, enter: false, space: false }));
      expect(p).toMatchObject({ tier: 'violation', wcag: ['2.1.1'] });
      expect(p?.message).toMatch(/^This focusable element/);
    });

    it('leaves a role-less element that works with one key to at/role-missing', () => {
      expect(activationVerdict(obs({ role: null, space: false }))).toEqual([]);
      expect(activationVerdict(obs({ role: null, enter: false }))).toEqual([]);
    });

    it('asks about a button that ignores Space (GDS: link with role=button)', () => {
      const [p] = activationVerdict(obs({ link: true, space: false }));
      expect(p).toMatchObject({ tier: 'needs-review', wcag: ['2.1.1', '4.1.2'] });
      expect(p?.message).toContain('This link with role="button"');
      expect(p?.message).toContain('Space does nothing');
      expect(p?.question).toMatch(/Space/);
    });

    it('asks about a button that ignores Enter', () => {
      const [p] = activationVerdict(obs({ enter: false }));
      expect(p).toMatchObject({ tier: 'needs-review' });
      expect(p?.question).toMatch(/Enter/);
    });

    it('expects Enter, not Space, from a custom link', () => {
      expect(activationVerdict(obs({ role: 'link', space: false }))).toEqual([]);
      const [p] = activationVerdict(obs({ role: 'link', enter: false }));
      expect(p).toMatchObject({ tier: 'needs-review' });
      expect(p?.message).toContain('follow a link');
    });

    it('expects Space, not Enter, from a custom checkbox or switch', () => {
      expect(activationVerdict(obs({ role: 'checkbox', enter: false }))).toEqual([]);
      expect(activationVerdict(obs({ role: 'switch', enter: false }))).toEqual([]);
      const [p] = activationVerdict(obs({ role: 'switch', space: false }));
      expect(p).toMatchObject({ tier: 'needs-review' });
      expect(p?.message).toContain('toggle a switch');
    });

    it('treats tabs and menu items like buttons', () => {
      expect(activationVerdict(obs({ role: 'tab', space: false }))[0]?.tier).toBe('needs-review');
      expect(activationVerdict(obs({ role: 'menuitem', enter: false }))[0]?.tier).toBe(
        'needs-review',
      );
    });

    it('never reports a violation when either key works', () => {
      for (const role of ['button', 'link', 'checkbox', 'switch', 'tab', null]) {
        for (const [enter, space] of [
          [true, false],
          [false, true],
        ] as const) {
          for (const p of activationVerdict(obs({ role, enter, space })))
            expect(p.tier).not.toBe('violation');
        }
      }
    });
  });
});
