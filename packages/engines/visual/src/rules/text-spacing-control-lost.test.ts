import {
  clickableAtRest,
  confirmLostControls,
  findLostControls,
  lostControlMessage,
  textSpacingControlLostRule,
  type ControlHit,
  type HitOutcome,
} from './text-spacing-control-lost.js';

const nine = (o: HitOutcome): HitOutcome[] => Array.from({ length: 9 }, () => o);

const control = (outcomes: HitOutcome[], extra: Partial<ControlHit> = {}): ControlHit => ({
  id: 1,
  selector: '#add-to-cart',
  html: '<button id="add-to-cart">Add to cart</button>',
  outcomes,
  ...extra,
});

const card = { id: 7, selector: '#product-body', truncates: false };

describe('visual/text-spacing-control-lost', () => {
  it('has rule metadata', () => {
    expect(textSpacingControlLostRule.id).toBe('visual/text-spacing-control-lost');
    expect(textSpacingControlLostRule.wcag).toEqual(['1.4.12']);
    expect(textSpacingControlLostRule.tier).toBe('violation');
  });

  describe('clickableAtRest', () => {
    it('needs a hit and no clipped, covered or through point', () => {
      expect(clickableAtRest(control(nine('hit')))).toBe(true);
      expect(clickableAtRest(control(['hit', 'hit', 'covered']))).toBe(false);
      expect(clickableAtRest(control(['hit', 'clipped']))).toBe(false);
      expect(clickableAtRest(control(['hit', 'through']))).toBe(false);
      expect(clickableAtRest(control(nine('out')))).toBe(false);
      expect(clickableAtRest(control([]))).toBe(false);
    });

    it('ignores points off screen, in a scroller or under an overlay', () => {
      expect(clickableAtRest(control(['overlay', 'scrolls', 'out', 'hit']))).toBe(true);
    });
  });

  describe('findLostControls', () => {
    it('reports a control pushed fully outside a clipping box as a violation', () => {
      const [lost] = findLostControls(
        [control(nine('hit'))],
        [control(nine('clipped'), { clippedBy: card })],
      );
      expect(lost).toMatchObject({
        selector: '#add-to-cart',
        tier: 'violation',
        how: 'clipped',
        hit: 0,
        lost: 9,
        sampled: 9,
        clippedBy: card,
      });
    });

    it('reports a control fully covered by other content as a violation', () => {
      const [lost] = findLostControls(
        [control(nine('hit'))],
        [control(nine('covered'), { coveredBy: '#promo' })],
      );
      expect(lost).toMatchObject({ tier: 'violation', how: 'covered', coveredBy: '#promo' });
    });

    it('reports a control still hit in places but partly covered as likely', () => {
      const after = control([...nine('hit').slice(0, 6), 'covered', 'covered', 'covered'], {
        coveredBy: '#promo',
      });
      const [lost] = findLostControls([control(nine('hit'))], [after]);
      expect(lost).toMatchObject({ tier: 'likely', how: 'covered', hit: 6, lost: 3 });
    });

    it('leaves out a control that is only partly clipped: it still works where it shows', () => {
      const after = control([...nine('hit').slice(0, 6), 'clipped', 'clipped', 'clipped']);
      expect(findLostControls([control(nine('hit'))], [after])).toEqual([]);
    });

    it('leaves out a single lost point (a hairline at the edge)', () => {
      const after = control([...nine('hit').slice(0, 8), 'covered']);
      expect(findLostControls([control(nine('hit'))], [after])).toEqual([]);
      expect(findLostControls([control(['hit'])], [control(['clipped'])])).toEqual([]);
    });

    it('makes it likely when nothing hits but fewer than half the points could be judged', () => {
      const after = control(['clipped', 'clipped', ...nine('out')], { clippedBy: card });
      const [lost] = findLostControls([control(nine('hit'))], [after]);
      expect(lost?.tier).toBe('likely');
    });

    it('does not judge points under overlays, in scrollers or off screen', () => {
      for (const o of ['overlay', 'scrolls', 'out', 'through'] as const)
        expect(findLostControls([control(nine('hit'))], [control(nine(o))])).toEqual([]);
    });

    it('skips controls that were not clickable at rest', () => {
      const before = control(['hit', 'covered', ...nine('hit')]);
      expect(findLostControls([before], [control(nine('covered'))])).toEqual([]);
      // Not measured before at all (a control that only appears with the spacing).
      expect(findLostControls([], [control(nine('covered'))])).toEqual([]);
    });

    it('matches controls by id', () => {
      const other = control(nine('hit'), { id: 2, selector: '#other' });
      const lost = findLostControls(
        [control(nine('hit')), other],
        [{ ...other, outcomes: nine('clipped') }, control(nine('hit'))],
      );
      expect(lost.map((l) => l.selector)).toEqual(['#other']);
    });
  });

  describe('confirmLostControls', () => {
    const lost = findLostControls(
      [control(nine('hit'))],
      [control(nine('clipped'), { clippedBy: card })],
    );

    it('keeps a loss when the control is clickable again without the spacing', () => {
      expect(confirmLostControls(lost, [control(nine('hit'))], new Set())).toEqual(lost);
    });

    it('drops a loss the spacing did not cause (still hidden without it: an animation)', () => {
      expect(confirmLostControls(lost, [control(nine('clipped'))], new Set())).toEqual([]);
      expect(confirmLostControls(lost, [], new Set())).toEqual([]);
    });

    it('lowers to likely when the clipping box already hid content without the spacing', () => {
      const [l] = confirmLostControls(lost, [control(nine('hit'))], new Set([card.id]));
      expect(l?.tier).toBe('likely');
    });

    it('lowers to likely when the clipping box shortens its content with an ellipsis', () => {
      const truncating = findLostControls(
        [control(nine('hit'))],
        [control(nine('clipped'), { clippedBy: { ...card, truncates: true } })],
      );
      const [l] = confirmLostControls(truncating, [control(nine('hit'))], new Set());
      expect(l?.tier).toBe('likely');
    });
  });

  describe('lostControlMessage', () => {
    it('names the clipping box', () => {
      const [l] = findLostControls(
        [control(nine('hit'))],
        [control(nine('clipped'), { clippedBy: card })],
      );
      expect(l && lostControlMessage(l)).toBe(
        "With WCAG text spacing applied, #add-to-cart is pushed outside #product-body, which hides its overflow (9 of 9 points tested on it can't be clicked). People who need extra spacing can't see or use this control.",
      );
    });

    it('names what covers the control', () => {
      const [l] = findLostControls(
        [control(nine('hit'))],
        [control(nine('covered'), { coveredBy: '#promo' })],
      );
      expect(l && lostControlMessage(l)).toContain('#add-to-cart is covered by #promo');
    });
  });
});
