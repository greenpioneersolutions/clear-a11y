import { isRigidLength, reflowCause, type CulpritStyle } from './reflow-cause.js';

const rule = (value: string, selector = '.promo', source = 'site.css line 8') => ({
  value,
  selector,
  source,
});

const style = (over: Partial<CulpritStyle> = {}): CulpritStyle => ({
  width: '600px',
  minWidth: 'auto',
  nowrap: false,
  media: false,
  formField: false,
  layout: 'other',
  ...over,
});

describe('isRigidLength', () => {
  it('is true for lengths that do not shrink with the screen', () => {
    for (const v of ['600px', '40rem', '30em', '12.5cm', 'calc(20rem + 40px)', 'max(600px, 20em)'])
      expect(isRigidLength(v)).toBe(true);
  });

  it('is false for fluid sizes, keywords and zero', () => {
    for (const v of [
      '100%',
      'auto',
      'calc(100% - 2rem)',
      'min(100%, 600px)',
      '100vw',
      'fit-content(20rem)',
      '0',
      '0px',
      'max-content',
      '',
    ])
      expect(isRigidLength(v)).toBe(false);
    expect(isRigidLength(undefined)).toBe(false);
  });

  it('does not read digits inside names as lengths', () => {
    expect(isRigidLength('var(--size-3px)')).toBe(false);
  });

  it('stays fast on a long adversarial value', () => {
    const long = `${'1.'.repeat(50_000)}x ${'9'.repeat(50_000)}`;
    const start = Date.now();
    expect(isRigidLength(long)).toBe(false);
    expect(Date.now() - start).toBeLessThan(500);
  });
});

describe('reflowCause', () => {
  it('names a fixed width and suggests max-width instead', () => {
    const c = reflowCause(style(), { width: rule('600px') });
    expect(c?.kind).toBe('fixed-width');
    expect(c?.declarations.map((d) => `${d.property}: ${d.value}`)).toEqual(['width: 600px']);
    expect(c?.fix).toContain('`.promo` in site.css line 8');
    expect(c?.fix).toContain('Replace `width: 600px` with `max-width: 600px`');
    expect(c?.fix).not.toContain('C38');
  });

  it('cites C38 for a form field with a fixed width', () => {
    const c = reflowCause(style({ formField: true }), { width: rule('30em', '#search') });
    expect(c?.fix).toContain('C38');
  });

  it('names a fixed min-width, declared or computed', () => {
    const c = reflowCause(style(), { 'min-width': rule('500px') });
    expect(c?.kind).toBe('fixed-width');
    expect(c?.fix).toContain('Remove `min-width: 500px`');
    const computed = reflowCause(style({ minWidth: '480px' }));
    expect(computed?.kind).toBe('fixed-width');
    expect(computed?.declarations).toEqual([]);
    expect(computed?.fix).toContain('`min-width: 480px`');
  });

  it('does not blame a fluid width', () => {
    expect(reflowCause(style(), { width: rule('100%') })).toBeUndefined();
  });

  it('tells an image to scale down (C37)', () => {
    const c = reflowCause(style({ media: true }), { width: rule('800px', '.hero img') });
    expect(c?.kind).toBe('media');
    expect(c?.fix).toContain('`max-width: 100%`');
    expect(c?.fix).toContain('C37');
  });

  it('names nowrap text', () => {
    const c = reflowCause(style({ nowrap: true }), { 'white-space': rule('nowrap', '.tagline') });
    expect(c?.kind).toBe('nowrap');
    expect(c?.declarations.map((d) => d.property)).toEqual(['white-space']);
    expect(c?.fix).toContain('overflow-wrap: anywhere');
  });

  it("names a parent flex row that doesn't wrap (C31)", () => {
    const c = reflowCause(
      style({ parent: { id: 2, selector: '.cards', layout: 'flex-row-nowrap' } }),
      {},
      { display: rule('flex', '.cards') },
    );
    expect(c?.kind).toBe('flex-row');
    expect(c?.declarations.map((d) => `${d.property}: ${d.value}`)).toEqual(['display: flex']);
    expect(c?.fix).toContain('Add `flex-wrap: wrap` to `.cards`');
    expect(c?.fix).toContain('C31');
  });

  it("names the element's own flex row before its parent's grid", () => {
    const c = reflowCause(
      style({
        layout: 'flex-row-nowrap',
        parent: { id: 2, selector: '.page', layout: 'grid' },
      }),
    );
    expect(c?.kind).toBe('flex-row');
    expect(c?.fix).toContain('Add `flex-wrap: wrap` to it');
  });

  it('names grid columns that do not stack (C32)', () => {
    const c = reflowCause(
      style({ parent: { id: 2, selector: '.columns', layout: 'grid' } }),
      {},
      { 'grid-template-columns': rule('repeat(3, 200px)', '.columns') },
    );
    expect(c?.kind).toBe('grid-columns');
    expect(c?.fix).toContain('C32');
    expect(c?.fix).toContain('`grid-template-columns: repeat(3, 200px)`');
  });

  it('gives no cause when nothing explains the width', () => {
    expect(reflowCause(style())).toBeUndefined();
  });
});
