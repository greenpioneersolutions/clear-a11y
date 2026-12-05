import { evaluateTree, treeKeyboardRule, type TreeObservation } from './tree-keyboard.js';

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
});
