import { delegatedSelectors, MAX_HANDLER_SOURCE } from './delegation.js';

describe('delegatedSelectors', () => {
  it('reads the selector a document listener tests targets with', () => {
    const src = `(event) => {
      const card = event.target.closest('.product-card');
      if (!card) return;
      openLightbox(card.dataset.full);
    }`;
    expect(delegatedSelectors(src)).toEqual(['.product-card']);
  });

  it('reads matches, prefixed matches and class tests, in source order, once each', () => {
    const src = `function (e) {
      if (e.target.matches("td.editable")) edit(e.target);
      if (e.target.classList.contains('todo-label')) rename(e.target);
      if (e.target.webkitMatchesSelector( 'li > label' )) rename(e.target);
      if (e.target.closest(\`.row\`)) select();
      if (e.target.matches("td.editable")) again();
    }`;
    expect(delegatedSelectors(src)).toEqual(['td.editable', '.todo-label', 'li > label', '.row']);
  });

  it('skips selectors built at run time and class names that are not plain', () => {
    const src = `e => {
      e.target.closest(sel);
      e.target.closest(\`.item-\${id}\`);
      e.target.closest('a\\\\b');
      e.target.classList.contains('has space');
      e.target.classList.contains(name);
      e.target.closest('');
    }`;
    expect(delegatedSelectors(src)).toEqual([]);
  });

  it('returns nothing for a handler that tests no selector (direct listeners, React roots)', () => {
    expect(delegatedSelectors('function () { this.classList.toggle("open"); }')).toEqual([]);
  });

  it('keeps at most 20 selectors', () => {
    const src = Array.from({ length: 40 }, (_, i) => `t.closest('.c${i}');`).join('\n');
    expect(delegatedSelectors(src)).toHaveLength(20);
  });

  it('reads only the start of a very long source', () => {
    const src = `${' '.repeat(MAX_HANDLER_SOURCE)} t.closest('.late')`;
    expect(delegatedSelectors(src)).toEqual([]);
  });

  it('stays fast on long adversarial input', () => {
    const start = Date.now();
    delegatedSelectors('.closest('.repeat(20_000));
    delegatedSelectors(`.closest('${'a'.repeat(100_000)}`);
    delegatedSelectors(`.classList.contains('${'-'.repeat(100_000)}')`);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
