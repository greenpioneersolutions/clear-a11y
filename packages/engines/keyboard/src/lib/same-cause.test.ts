import {
  describeCause,
  focusRemovedCauses,
  groupSameCause,
  MAX_CAUSE_LENGTH,
  type CausedStop,
} from './same-cause.js';

const stop = (selector: string, cause: string | null, variant = 'control'): CausedStop => ({
  selector,
  cause,
  variant,
});

describe('groupSameCause', () => {
  it('folds stops with the same cause into the first of them', () => {
    // W3C BAD before/home: every link has onFocus="blur();".
    const blur = 'attr:onfocus:blur();';
    const groups = groupSameCause([stop('#a', blur), stop('#b', blur), stop('#c', blur)]);
    expect(groups).toEqual([{ lead: 0, others: [1, 2] }]);
  });

  it('keeps each stop with an unknown cause as its own finding', () => {
    expect(groupSameCause([stop('#a', null), stop('#b', null)])).toEqual([
      { lead: 0, others: [] },
      { lead: 1, others: [] },
    ]);
  });

  it('keeps different causes apart, in walk order of their first stop', () => {
    const groups = groupSameCause([
      stop('#a', 'attr:onfocus:this.blur()'),
      stop('#b', null),
      stop('#c', 'attr:onfocus:blur();'),
      stop('#d', 'attr:onfocus:this.blur()'),
    ]);
    expect(groups).toEqual([
      { lead: 0, others: [3] },
      { lead: 1, others: [] },
      { lead: 2, others: [] },
    ]);
  });

  it('never folds stops with different variants (a control and a plain focusable element)', () => {
    const blur = 'attr:onfocus:blur();';
    const groups = groupSameCause([stop('#a', blur, 'control'), stop('#b', blur, 'plain')]);
    expect(groups).toEqual([
      { lead: 0, others: [] },
      { lead: 1, others: [] },
    ]);
  });

  it('returns nothing for no stops', () => {
    expect(groupSameCause([])).toEqual([]);
  });
});

describe('describeCause', () => {
  it('writes an inline handler as the attribute', () => {
    expect(describeCause('attr:onfocus:blur();')).toBe('onfocus="blur();"');
    expect(describeCause('attr:onfocusin:this.blur()')).toBe('onfocusin="this.blur()"');
  });

  it('writes a property handler as an assignment', () => {
    expect(describeCause('prop:onfocus:function () { this.blur(); }')).toBe(
      'onfocus = function () { this.blur(); }',
    );
  });

  it('cuts long handlers and replaces backticks', () => {
    const text = describeCause(`attr:onfocus:${'`x`'.repeat(100)}`, 20) as string;
    expect(text).toHaveLength(20);
    expect(text).not.toContain('`');
    expect(text.endsWith('…')).toBe(true);
  });

  it('gives null for an unknown cause', () => {
    expect(describeCause(null)).toBeNull();
  });
});

describe('focusRemovedCauses', () => {
  // A stand-in for the page: elements with attributes and an `onfocus` property.
  type FakeEl = { attrs: Record<string, string>; onfocus?: unknown };
  const run = (els: Record<string, FakeEl>, selectors: string[]) => {
    const g = globalThis as { window?: unknown };
    const before = g.window;
    g.window = {
      __clearA11y: {
        query: (s: string) => {
          const el = els[s];
          return el
            ? { getAttribute: (n: string) => el.attrs[n] ?? null, onfocus: el.onfocus }
            : null;
        },
      },
    };
    try {
      return focusRemovedCauses(selectors);
    } finally {
      g.window = before;
    }
  };

  it('reads the inline handler, spaces collapsed, so the same code is one cause', () => {
    const causes = run(
      {
        '#a': { attrs: { onfocus: 'blur();' } },
        '#b': { attrs: { onfocus: '  blur();\n' } },
        '#c': { attrs: { onfocusin: 'this.blur()' } },
      },
      ['#a', '#b', '#c'],
    );
    expect(causes).toEqual([
      'attr:onfocus:blur();',
      'attr:onfocus:blur();',
      'attr:onfocusin:this.blur()',
    ]);
  });

  it('reads a function set as the onfocus property', () => {
    const causes = run(
      {
        '#a': {
          attrs: {},
          onfocus: function () {
            return 1;
          },
        },
      },
      ['#a'],
    );
    expect(causes[0]).toMatch(/^prop:onfocus:function/);
  });

  it('gives null for a missing element, an empty handler or no handler', () => {
    const causes = run({ '#a': { attrs: { onfocus: '   ' } }, '#b': { attrs: {} } }, [
      '#a',
      '#b',
      '#gone',
    ]);
    expect(causes).toEqual([null, null, null]);
  });

  it('bounds a very long handler', () => {
    const long = `blur();${' \t x'.repeat(50_000)}`;
    const [cause] = run({ '#a': { attrs: { onfocus: long } } }, ['#a']);
    expect(cause).toMatch(/^attr:onfocus:blur\(\); x/);
    expect((cause as string).length).toBeLessThanOrEqual('attr:onfocus:'.length + MAX_CAUSE_LENGTH);
  });

  it('gives null for a handler of nothing but spaces, however long', () => {
    const [cause] = run({ '#a': { attrs: { onfocus: ' \t\n'.repeat(50_000) } } }, ['#a']);
    expect(cause).toBeNull();
  });
});
