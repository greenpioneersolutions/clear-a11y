import { compositeMove, intersect, sameRect } from './composite.js';
import type { CompositeFacts } from './page-scripts.js';

const facts = (over: Partial<CompositeFacts>): CompositeFacts => ({
  tag: 'button',
  role: '',
  inputType: '',
  containerRole: '',
  container: '',
  orientation: '',
  rtl: false,
  activeDescendant: false,
  controls: false,
  expanded: null,
  ...over,
});

describe('compositeMove (#192: focus inside widgets)', () => {
  it('moves along a tab list with Right Arrow, and back with Left Arrow', () => {
    expect(
      compositeMove(facts({ role: 'tab', containerRole: 'tablist', container: '#tabs' })),
    ).toEqual({ kind: 'roving', key: 'ArrowRight', back: 'ArrowLeft', container: '#tabs' });
  });

  it('follows aria-orientation and right-to-left text', () => {
    expect(
      compositeMove(
        facts({ role: 'tab', containerRole: 'tablist', container: '#t', orientation: 'vertical' }),
      ),
    ).toMatchObject({ key: 'ArrowDown', back: 'ArrowUp' });
    expect(
      compositeMove(facts({ role: 'tab', containerRole: 'tablist', container: '#t', rtl: true })),
    ).toMatchObject({ key: 'ArrowLeft', back: 'ArrowRight' });
  });

  it('moves down a menu, a tree, a listbox and a radio group', () => {
    for (const [role, containerRole] of [
      ['menuitem', 'menu'],
      ['treeitem', 'tree'],
      ['option', 'listbox'],
      ['radio', 'radiogroup'],
    ]) {
      expect(
        compositeMove(facts({ tag: 'li', role, containerRole, container: '#w' })),
      ).toMatchObject({ kind: 'roving', key: 'ArrowDown' });
    }
  });

  it('moves along grid cells and toolbar buttons with Right Arrow', () => {
    expect(
      compositeMove(facts({ tag: 'td', role: 'gridcell', containerRole: 'grid', container: '#g' })),
    ).toMatchObject({ key: 'ArrowRight' });
    expect(compositeMove(facts({ containerRole: 'toolbar', container: '#tb' }))).toMatchObject({
      kind: 'roving',
      key: 'ArrowRight',
    });
    // A date picker: the day buttons sit in grid cells.
    expect(compositeMove(facts({ containerRole: 'grid', container: '#month' }))).toMatchObject({
      kind: 'roving',
      key: 'ArrowRight',
    });
  });

  it('reads aria-activedescendant on a listbox and on a combobox input', () => {
    expect(
      compositeMove(
        facts({
          tag: 'ul',
          role: 'listbox',
          containerRole: 'listbox',
          container: '#list',
          activeDescendant: true,
        }),
      ),
    ).toEqual({ kind: 'activedescendant', key: 'ArrowDown', back: 'ArrowUp', container: '#list' });
    // A combobox sets aria-activedescendant only once its list is open.
    expect(
      compositeMove(
        facts({
          tag: 'input',
          inputType: 'text',
          role: 'combobox',
          containerRole: 'combobox',
          container: '#country',
          controls: true,
        }),
      ),
    ).toMatchObject({ kind: 'activedescendant', key: 'ArrowDown' });
  });

  it('leaves native controls whose value an arrow key would change alone', () => {
    expect(
      compositeMove(facts({ tag: 'select', activeDescendant: true, container: '#s' })),
    ).toBeNull();
    expect(
      compositeMove(facts({ tag: 'textarea', activeDescendant: true, container: '#s' })),
    ).toBeNull();
    expect(
      compositeMove(
        facts({ tag: 'input', inputType: 'range', containerRole: 'toolbar', container: '#t' }),
      ),
    ).toBeNull();
    expect(
      compositeMove(
        facts({
          tag: 'input',
          inputType: 'radio',
          role: 'radio',
          containerRole: 'radiogroup',
          container: '#r',
        }),
      ),
    ).toBeNull();
  });

  it('leaves plain controls and items without a container alone', () => {
    expect(compositeMove(facts({}))).toBeNull();
    expect(compositeMove(facts({ role: 'tab' }))).toBeNull();
    expect(
      compositeMove(facts({ tag: 'a', role: 'link', containerRole: 'menu', container: '#m' })),
    ).toBeNull();
  });
});

describe('rect helpers', () => {
  it('treats rects within a pixel as the same', () => {
    expect(
      sameRect({ x: 0, y: 0, width: 10, height: 10 }, { x: 1, y: 0.5, width: 10, height: 9 }),
    ).toBe(true);
    expect(
      sameRect({ x: 0, y: 0, width: 10, height: 10 }, { x: 0, y: 12, width: 10, height: 10 }),
    ).toBe(false);
  });

  it('intersects two rects', () => {
    expect(
      intersect({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5, width: 10, height: 10 }),
    ).toEqual({
      x: 5,
      y: 5,
      width: 5,
      height: 5,
    });
    expect(
      intersect({ x: 0, y: 0, width: 4, height: 4 }, { x: 5, y: 5, width: 1, height: 1 }),
    ).toBeNull();
  });
});
