import { clipCause, describeDeclaration, type Declarations } from './clip-cause.js';

const rule = (value: string, selector = '#note', source = 'shop.css line 14') => ({
  value,
  selector,
  source,
});

describe('clipCause', () => {
  it('names a fixed height and the overflow that hides the rest, and suggests min-height (C36)', () => {
    const declared: Declarations = {
      height: rule('1.2em'),
      overflow: rule('hidden'),
      'overflow-y': rule('hidden'),
    };
    const c = clipCause({ x: 0, y: 6 }, declared);
    expect(c?.declarations.map((d) => `${d.property}: ${d.value}`)).toEqual([
      'height: 1.2em',
      'overflow: hidden',
    ]);
    expect(c?.fix).toContain('`min-height: 1.2em`');
    expect(c?.fix).toContain('C36');
    expect(c?.fix).toContain('`#note` in shop.css line 14');
  });

  it('falls back to max-height when the height follows the content', () => {
    const c = clipCause(
      { x: 0, y: 30 },
      { height: rule('auto'), 'max-height': rule('3em'), 'overflow-y': rule('clip') },
    );
    expect(c?.declarations.map((d) => d.property)).toEqual(['max-height', 'overflow-y']);
    expect(c?.fix).toMatch(/Remove `max-height: 3em`/);
  });

  it('names nowrap and a fixed width for horizontal clipping (C35)', () => {
    const c = clipCause(
      { x: 40, y: 0 },
      {
        'white-space': rule('nowrap', '.tag'),
        width: rule('120px', '.tag'),
        overflow: rule('hidden', '.tag'),
      },
    );
    expect(c?.declarations.map((d) => d.property)).toEqual(['white-space', 'width', 'overflow']);
    expect(c?.fix).toContain('C35');
  });

  it('names the longhand when it was written apart from the shorthand', () => {
    const c = clipCause(
      { x: 0, y: 10 },
      {
        height: rule('40px'),
        overflow: rule('visible', 'body *'),
        'overflow-y': rule('hidden', '.card'),
      },
    );
    expect(c?.declarations.map((d) => d.property)).toEqual(['height', 'overflow-y']);
  });

  it('gives no cause when no declaration fixes the size', () => {
    expect(clipCause({ x: 0, y: 10 }, { height: rule('auto'), overflow: rule('hidden') })).toBe(
      undefined,
    );
    expect(clipCause({ x: 0, y: 10 }, {})).toBe(undefined);
  });

  it('describes inline and important declarations', () => {
    expect(
      describeDeclaration({
        property: 'height',
        value: '20px',
        important: true,
        selector: 'style attribute',
      }),
    ).toBe('`height: 20px !important` (set by the style attribute)');
  });

  it('words the fix for enlarged text when the change is a text resize (F69, C28)', () => {
    const c = clipCause(
      { x: 0, y: 12 },
      { height: rule('3em', '.card p'), overflow: rule('hidden', '.card p') },
      { change: 'resize' },
    );
    expect(c?.fix).toContain('`min-height: 3em`');
    expect(c?.fix).toContain('enlarged text');
    expect(c?.fix).toContain('F69');
    expect(c?.fix).not.toContain('spac');
    const w = clipCause(
      { x: 30, y: 0 },
      { width: rule('24vw', '.button'), overflow: rule('hidden', '.button') },
      { change: 'resize' },
    );
    expect(w?.fix).toContain('C28');
  });

  it('words the fix for reflow: grow in height, max-width instead of a fixed width (F102)', () => {
    const c = clipCause(
      { x: 0, y: 40 },
      { height: rule('48px', '.promo'), overflow: rule('hidden', '.promo') },
      { change: 'reflow' },
    );
    expect(c?.fix).toContain('`min-height: 48px`');
    expect(c?.fix).toContain('narrow widths');
    expect(c?.fix).toContain('F102');
    const w = clipCause(
      { x: 30, y: 0 },
      { width: rule('400px', '.badge'), overflow: rule('hidden', '.badge') },
      { change: 'reflow' },
    );
    expect(w?.fix).toContain('`max-width: 100%`');
    expect(w?.fix).not.toContain('`min-width`');
  });
});
