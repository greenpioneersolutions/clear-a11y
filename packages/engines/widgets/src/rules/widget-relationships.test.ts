import { parseSnippet } from '../lib/schema/snippet.js';
import type { SchemaNode } from '../lib/schema/types.js';
import { evaluateWidgetRelationships, widgetRelationshipsRule } from './widget-relationships.js';

/** Runs the check on markup, through the snippet parser (the engine reads the same shape). */
const check = (html: string, truncated = false) =>
  evaluateWidgetRelationships(parseSnippet(html).nodes, { truncated });
const kinds = (html: string) =>
  check(html).map((p) => `${p.tier} ${String(p.data?.['kind'])} ${p.selector.split(' ')[0]}`);

describe('widgets/widget-relationships rule meta', () => {
  it('is a 4.1.2 rule of engine-widgets', () => {
    expect(widgetRelationshipsRule).toMatchObject({
      id: 'widgets/widget-relationships',
      engine: 'engine-widgets',
      wcag: ['4.1.2'],
      tier: 'violation',
    });
  });
});

describe('aria-haspopup and combobox popups', () => {
  it('reports a popup whose role contradicts aria-haspopup (violation)', () => {
    const [p] = check(`
      <button id="sort" aria-haspopup="true" aria-controls="opts">Sort</button>
      <ul role="listbox" id="opts"><li role="option">Price</li></ul>`);
    expect(p).toMatchObject({
      ruleId: 'widgets/widget-relationships',
      wcag: ['4.1.2'],
      tier: 'violation',
      data: { kind: 'popup-role-mismatch', targetRole: 'listbox', expected: ['menu'] },
    });
    expect(p!.message).toContain('aria-haspopup="true" announces a menu popup');
  });

  it('accepts every value that matches its popup, including a native <dialog>', () => {
    expect(
      kinds(`
      <button aria-haspopup="menu" aria-controls="m">A</button><ul role="menu" id="m"><li role="menuitem">x</li></ul>
      <button aria-haspopup="true" aria-controls="m2">B</button><div role="menu" id="m2"></div>
      <button aria-haspopup="listbox" aria-controls="l">C</button><ul role="listbox" id="l"></ul>
      <button aria-haspopup="tree" aria-controls="t">D</button><ul role="tree" id="t"></ul>
      <button aria-haspopup="grid" aria-controls="g">E</button><div role="grid" id="g"></div>
      <button aria-haspopup="dialog" aria-controls="d">F</button><dialog id="d">hi</dialog>
      <button aria-haspopup="dialog" aria-controls="ad">G</button><div role="alertdialog" id="ad">x</div>`),
    ).toEqual([]);
  });

  it('accepts a popup that is one of several controlled elements', () => {
    expect(
      kinds(`<input role="combobox" aria-controls="status lb"><p id="status">3 results</p>
        <ul role="listbox" id="lb"></ul>`),
    ).toEqual([]);
  });

  it('leaves missing ids, invalid values and no popup to axe-core and other rules', () => {
    expect(
      kinds(`
      <button aria-haspopup="menu" aria-controls="nope">A</button>
      <button aria-haspopup="yes" aria-controls="x">B</button><ul role="listbox" id="x"></ul>
      <button aria-haspopup="false" aria-controls="y">C</button><ul role="listbox" id="y"></ul>
      <button aria-expanded="false" aria-controls="z">D</button><div id="z">text</div>
      <button aria-haspopup="menu">E</button>`),
    ).toEqual([]);
  });

  it('reports a combobox whose popup is a dialog without aria-haspopup="dialog"', () => {
    expect(
      kinds(`<input role="combobox" aria-controls="cal"><div role="dialog" id="cal">x</div>`),
    ).toEqual(['violation popup-role-mismatch input[role="combobox"]']);
    expect(
      kinds(
        `<input role="combobox" aria-haspopup="dialog" aria-controls="cal"><div role="dialog" id="cal">x</div>`,
      ),
    ).toEqual([]);
  });

  it('reports a combobox that controls a list with content but no popup role (violation)', () => {
    const [p] = check(`<input id="q" role="combobox" aria-controls="res">
      <ul id="res"><li>Apple</li><li>Pear</li></ul>`);
    expect(p).toMatchObject({
      tier: 'violation',
      selector: 'input#q (line 1)',
      data: { kind: 'combobox-popup-role', target: 'ul#res (line 2)', targetRole: 'list' },
    });
  });

  it('accepts the ARIA 1.0 aria-owns popup and an empty container that may fill later', () => {
    expect(
      kinds(`
      <input role="combobox" aria-owns="lb"><ul role="listbox" id="lb"></ul>
      <input role="combobox" aria-controls="later"><div id="later"></div>`),
    ).toEqual([]);
  });

  it('calls a wrapper around the popup likely, not a violation', () => {
    expect(
      kinds(`<input role="combobox" aria-controls="wrap">
        <div id="wrap"><ul role="listbox"><li role="option">A</li></ul></div>`),
    ).toEqual(['likely popup-not-a-popup input[role="combobox"]']);
  });

  it('calls aria-haspopup on a button that opens ordinary content likely', () => {
    const [p] = check(`<button id="nav" aria-haspopup="true" aria-controls="sub">Products</button>
      <ul id="sub"><li><a href="/tents">Tents</a></li></ul>`);
    expect(p).toMatchObject({ tier: 'likely', data: { kind: 'popup-not-a-popup' } });
  });

  it('downgrades the absence checks to likely when the page was cut short', () => {
    const html = `<input role="combobox" aria-controls="res"><ul id="res"><li>A</li></ul>`;
    expect(check(html, true)[0]!.tier).toBe('likely');
  });
});

describe('aria-activedescendant', () => {
  it('accepts an option inside the listbox, and inside the popup a combobox controls', () => {
    expect(
      kinds(`
      <ul role="listbox" tabindex="0" aria-activedescendant="a"><li role="option" id="a">A</li></ul>
      <input role="combobox" aria-controls="lb" aria-activedescendant="b">
      <ul role="listbox" id="lb"><li role="option" id="b">B</li></ul>
      <input type="search" aria-controls="lb2" aria-activedescendant="c">
      <ul role="listbox" id="lb2"><li role="option" id="c">C</li></ul>`),
    ).toEqual([]);
  });

  it('accepts aria-owns and the ARIA 1.1 combobox wrapper around the input', () => {
    expect(
      kinds(`
      <div role="tree" tabindex="0" aria-owns="extra" aria-activedescendant="t2"></div>
      <ul id="extra"><li role="treeitem" id="t2">Two</li></ul>
      <div role="combobox" aria-owns="lb" aria-haspopup="listbox" aria-expanded="true">
        <input type="text" aria-activedescendant="o1">
      </div>
      <ul role="listbox" id="lb"><li role="option" id="o1">One</li></ul>`),
    ).toEqual([]);
  });

  it('reports a target outside the widget (violation)', () => {
    const [p] = check(`
      <ul role="listbox" id="size" tabindex="0"><li role="option" id="s1">S</li></ul>
      <ul role="listbox" id="colour" tabindex="0" aria-activedescendant="s1">
        <li role="option" id="c1">Red</li></ul>`);
    expect(p).toMatchObject({
      tier: 'violation',
      selector: 'ul#colour (line 3)',
      data: { kind: 'activedescendant-outside', target: 'li#s1 (line 2)', targetRole: 'option' },
    });
  });

  it('does not let a plain listbox borrow the popup of what it controls', () => {
    // Only a combobox, textbox or searchbox may point into an element it controls.
    expect(
      kinds(`<div role="listbox" aria-controls="other" aria-activedescendant="x"></div>
        <ul role="listbox" id="other"><li role="option" id="x">X</li></ul>`),
    ).toEqual(['violation activedescendant-outside div[role="listbox"]']);
  });

  it('reports a combobox pointing at an option of a listbox it does not control', () => {
    expect(
      kinds(`<input role="combobox" aria-controls="lb" aria-activedescendant="far">
        <ul role="listbox" id="lb"></ul>
        <ul role="listbox" id="other"><li role="option" id="far">Far</li></ul>`),
    ).toEqual(['violation activedescendant-outside input[role="combobox"]']);
  });

  it('calls a target inside the option, not the option itself, likely and names the option', () => {
    const [p] = check(`<input role="combobox" aria-controls="lb" aria-activedescendant="txt">
      <ul role="listbox" id="lb"><li role="option" id="opt"><span id="txt">Pear</span></li></ul>`);
    expect(p).toMatchObject({
      tier: 'likely',
      data: { kind: 'activedescendant-role', expected: ['option'] },
    });
    expect(p!.message).toContain('point it at li#opt');
  });

  it('accepts the items of grids, trees, menus and radio groups', () => {
    expect(
      kinds(`
      <div role="grid" tabindex="0" aria-activedescendant="g1"><div role="row"><span role="gridcell" id="g1">1</span></div></div>
      <ul role="tree" tabindex="0" aria-activedescendant="t1"><li role="treeitem"><ul role="group"><li role="treeitem" id="t1">x</li></ul></li></ul>
      <ul role="menu" tabindex="0" aria-activedescendant="m1"><li role="none"><a role="menuitemradio" id="m1">x</a></li></ul>
      <div role="radiogroup" tabindex="0" aria-activedescendant="r1"><span role="radio" id="r1">x</span></div>
      <div role="toolbar" tabindex="0" aria-activedescendant="b1"><button id="b1">Bold</button></div>`),
    ).toEqual([]);
  });

  it('skips empty, multiple, missing and self references', () => {
    expect(
      kinds(`
      <ul role="listbox" aria-activedescendant=""><li role="option" id="a">A</li></ul>
      <ul role="listbox" aria-activedescendant="a b"></ul>
      <ul role="listbox" aria-activedescendant="missing"></ul>
      <ul role="listbox" id="self" aria-activedescendant="self"></ul>`),
    ).toEqual([]);
  });
});

describe('tabs', () => {
  it('reports tabs that control something other than a tabpanel, once per tablist (likely)', () => {
    const problems = check(`<div role="tablist">
        <button role="tab" id="t1" aria-controls="p1">One</button>
        <button role="tab" id="t2" aria-controls="p2">Two</button>
      </div>
      <div id="p1">One</div><div id="p2" hidden>Two</div>`);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({
      tier: 'likely',
      selector: 'button#t1 (line 2)',
      data: {
        kind: 'tab-controls-not-tabpanel',
        expected: ['tabpanel'],
        otherTabs: ['button#t2 (line 3)'],
      },
    });
  });

  it('accepts tabpanels and tabs without aria-controls', () => {
    expect(
      kinds(`<div role="tablist"><button role="tab" aria-controls="p">A</button><button role="tab">B</button></div>
        <div role="tabpanel" id="p">A</div>`),
    ).toEqual([]);
  });
});

describe('what the check cannot see', () => {
  it('never reports through a component or custom element whose rendering is unknown', () => {
    expect(
      kinds(`
      <button role="tab" aria-controls="p">A</button><TabPanel id="p" />
      <button aria-haspopup="menu" aria-controls="m">B</button><ui-menu id="m"></ui-menu>
      <input role="combobox" aria-controls="w"><div id="w"><Suggestions /></div>
      <ul role="listbox" tabindex="0" aria-activedescendant="o"><Option id="o" /></ul>
      <ul role="listbox" tabindex="0" aria-activedescendant="s"><Option><span id="s">x</span></Option></ul>`),
    ).toEqual([]);
  });

  it('ignores values that are only known at runtime', () => {
    expect(
      kinds(
        `<input role="combobox" aria-controls={listId} aria-activedescendant={active ? \`o-\${i}\` : undefined} />`,
      ),
    ).toEqual([]);
  });

  it('reads plain elements built by hand in the engine shape', () => {
    const nodes: SchemaNode[] = [
      {
        tag: 'button',
        parent: -1,
        attrs: { 'aria-haspopup': 'menu', 'aria-controls': 'l' },
        selector: '#b',
      },
      { tag: 'div', parent: -1, attrs: { id: 'l', role: 'listbox' }, selector: '#l' },
    ];
    expect(evaluateWidgetRelationships(nodes)[0]).toMatchObject({
      selector: '#b',
      data: { target: '#l' },
    });
  });
});
