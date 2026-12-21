import {
  evaluateTree,
  staleSelection,
  treeKeyboardRule,
  type TreeItemState,
  type TreeObservation,
} from './tree-keyboard.js';

const obs = (over: Partial<TreeObservation>): TreeObservation => ({
  tree: '#files',
  items: 4,
  tabbable: true,
  allItemsTabbable: false,
  nav: [
    { key: 'start', active: '#docs' },
    { key: 'ArrowDown', active: '#photos' },
  ],
  branch: '#docs',
  keys: [
    { key: 'start', expanded: 'false', visibleItems: 2 },
    { key: 'ArrowRight', expanded: 'true', visibleItems: 4 },
  ],
  ...over,
});

describe('widgets/tree-keyboard', () => {
  it('has rule metadata', () => {
    expect(treeKeyboardRule.id).toBe('widgets/tree-keyboard');
    expect(treeKeyboardRule.wcag).toEqual(['2.1.1', '4.1.2']);
  });

  it('accepts the APG tree view', () => {
    expect(evaluateTree(obs({}))).toEqual([]);
  });

  it('reports a tree outside the Tab sequence', () => {
    expect(evaluateTree(obs({ tabbable: false }))).toMatchObject([
      { tier: 'violation', wcag: ['2.1.1'], selector: '#files' },
    ]);
  });

  it('reports items Down Arrow cannot reach', () => {
    const nav = [
      { key: 'start', active: '#docs' },
      { key: 'ArrowDown', active: '#docs' },
    ];
    expect(evaluateTree(obs({ nav }))).toMatchObject([{ tier: 'violation', selector: '#files' }]);
  });

  it('reports a branch that opens with a click but no key', () => {
    const keys = [
      { key: 'start', expanded: 'false', visibleItems: 2 },
      { key: 'ArrowRight', expanded: 'false', visibleItems: 2 },
      { key: 'Enter', expanded: 'false', visibleItems: 2 },
    ];
    const click = [
      { key: 'start', expanded: 'false', visibleItems: 2 },
      { key: 'click', expanded: 'true', visibleItems: 4 },
    ];
    expect(evaluateTree(obs({ keys, click }))).toMatchObject([
      { tier: 'violation', wcag: ['2.1.1'], selector: '#docs' },
    ]);
  });

  it('reports a branch that opens on screen while aria-expanded stays false', () => {
    const keys = [
      { key: 'start', expanded: 'false', visibleItems: 2 },
      { key: 'ArrowRight', expanded: 'false', visibleItems: 4 },
    ];
    expect(evaluateTree(obs({ keys }))).toMatchObject([
      { tier: 'violation', wcag: ['4.1.2'], selector: '#docs' },
    ]);
  });

  it('asks about a branch that opens with Enter only', () => {
    const keys = [
      { key: 'start', expanded: 'false', visibleItems: 2 },
      { key: 'ArrowRight', expanded: 'false', visibleItems: 2 },
      { key: 'Enter', expanded: 'true', visibleItems: 4 },
    ];
    expect(evaluateTree(obs({ keys }))).toMatchObject([{ tier: 'needs-review' }]);
  });

  it('stays quiet about a branch nothing opens', () => {
    const keys = [
      { key: 'start', expanded: 'false', visibleItems: 2 },
      { key: 'ArrowRight', expanded: 'false', visibleItems: 2 },
      { key: 'Enter', expanded: 'false', visibleItems: 2 },
    ];
    expect(evaluateTree(obs({ keys, click: keys.slice(0, 1) }))).toEqual([]);
  });

  describe('names', () => {
    it('reports each visible item with no name', () => {
      const problems = evaluateTree(obs({ unnamed: ['#starred', '#shared'] }));
      expect(problems).toMatchObject([
        { tier: 'violation', wcag: ['4.1.2'], selector: '#starred' },
        { tier: 'violation', wcag: ['4.1.2'], selector: '#shared' },
      ]);
    });

    it('reports unnamed items even in a tree too small for the keyboard checks', () => {
      expect(evaluateTree(obs({ items: 1, unnamed: ['#only'] }))).toMatchObject([
        { selector: '#only' },
      ]);
    });
  });

  describe('aria-selected', () => {
    const s = (selector: string, selected: string | null, look: string): TreeItemState => ({
      selector,
      selected,
      look,
    });
    const loaded = [
      s('#readme', 'true', 'is-selected|'),
      s('#license', 'false', '|'),
      s('#src', 'false', '|'),
    ];

    it('reports a selected look that moves while aria-selected stays', () => {
      const nav = [
        { key: 'start', active: '#readme', states: loaded },
        {
          key: 'ArrowDown',
          active: '#license',
          states: [
            s('#readme', 'true', '|'),
            s('#license', 'false', 'is-selected|'),
            s('#src', 'false', '|'),
          ],
        },
      ];
      expect(staleSelection(loaded, nav)).toEqual({
        selected: '#readme',
        looksSelected: '#license',
      });
      expect(evaluateTree(obs({ loaded, nav }))).toMatchObject([
        { tier: 'likely', wcag: ['4.1.2'], selector: '#license' },
      ]);
    });

    it('accepts aria-selected that moves with the look', () => {
      const nav = [
        { key: 'start', active: '#readme', states: loaded },
        {
          key: 'ArrowDown',
          active: '#license',
          states: [
            s('#readme', 'false', '|'),
            s('#license', 'true', 'is-selected|'),
            s('#src', 'false', '|'),
          ],
        },
      ];
      expect(staleSelection(loaded, nav)).toBeNull();
    });

    it('does not take a focus style for a selection', () => {
      // The focused item gets "is-focused"; the selected item keeps its own look.
      const nav = [
        {
          key: 'start',
          active: '#readme',
          states: [s('#readme', 'true', 'is-selected is-focused|'), loaded[1]!, loaded[2]!],
        },
        {
          key: 'ArrowDown',
          active: '#license',
          states: [
            s('#readme', 'true', 'is-selected|'),
            s('#license', 'false', 'is-focused|'),
            s('#src', 'false', '|'),
          ],
        },
      ];
      expect(staleSelection(loaded, nav)).toBeNull();
    });

    it('does not take a focus class on an item that was selected at load for a selection', () => {
      // Selection does not follow focus, and the focus class is the only class there is.
      const plain = [s('#readme', 'true', '|'), s('#license', 'false', '|')];
      const nav = [
        { key: 'start', active: '#readme', states: [s('#readme', 'true', 'focus|'), plain[1]!] },
        {
          key: 'ArrowDown',
          active: '#license',
          states: [s('#readme', 'true', '|'), s('#license', 'false', 'focus|')],
        },
      ];
      expect(staleSelection(plain, nav)).toBeNull();
    });

    it('stays quiet in trees without a single aria-selected item', () => {
      expect(staleSelection(undefined, [])).toBeNull();
      expect(staleSelection([s('#a', null, 'x|'), s('#b', null, '|')], [])).toBeNull();
    });
  });
});
