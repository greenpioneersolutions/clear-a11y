import { checkWidgetSnippet } from './index.js';
import { explicitRole, popupOf, roleOf, tokens } from './roles.js';
import { MAX_SNIPPET_LENGTH, parseSnippet } from './snippet.js';

describe('parseSnippet', () => {
  it('reads elements in document order with their parents, lines and wanted attributes', () => {
    const { nodes, truncated } = parseSnippet(
      '<div role="tablist" class="x" data-a=1>\n  <button role=tab id=\'t1\' aria-controls="p1">One</button>\n</div>',
    );
    expect(truncated).toBe(false);
    expect(nodes).toEqual([
      {
        tag: 'div',
        parent: -1,
        attrs: { role: 'tablist' },
        selector: 'div[role="tablist"] (line 1)',
        line: 1,
      },
      {
        tag: 'button',
        parent: 0,
        attrs: { role: 'tab', id: 't1', 'aria-controls': 'p1' },
        text: true,
        selector: 'button#t1 (line 2)',
        line: 2,
      },
    ]);
  });

  it('understands void elements, self-closing tags, comments, doctype and raw text', () => {
    const { nodes } = parseSnippet(`<!doctype html><!-- <div id="no"> -->
      <label>Q <input id="q"></label><br/>
      <script>if (a < b) document.write('<ul id="no2">')</script>
      <style>.x > .y {}</style>
      <ul id="after"></ul>`);
    expect(nodes.map((n) => [n.tag, n.parent])).toEqual([
      ['label', -1],
      ['input', 0],
      ['br', -1],
      ['ul', -1],
    ]);
  });

  it('reads JSX: string-literal expressions count, other expressions and spreads are skipped', () => {
    const { nodes } = parseSnippet(`<>
      <Combobox.Input role={"combobox"} aria-controls={'lb'} aria-activedescendant={active ? \`o-\${i}\` : undefined} {...props} onKeyDown={(e) => { if (e.key === '}') return; }} />
      <ul role="listbox" id={\`lb\`} className="pop">{items.map((o) => <li role="option" key={o}>{o}</li>)}</ul>
    </>`);
    expect(
      nodes.map((n) => ({ tag: n.tag, attrs: n.attrs, opaque: n.opaque, parent: n.parent })),
    ).toEqual([
      {
        tag: 'Combobox.Input',
        attrs: { role: 'combobox', 'aria-controls': 'lb' },
        opaque: true,
        parent: -1,
      },
      { tag: 'ul', attrs: { role: 'listbox', id: 'lb' }, opaque: undefined, parent: -1 },
      { tag: 'li', attrs: { role: 'option' }, opaque: undefined, parent: 1 },
    ]);
  });

  it('marks components and custom elements opaque', () => {
    const { nodes } = parseSnippet(
      '<MyMenu id="a"></MyMenu><my-menu id="b"></my-menu><menu id="c"></menu>',
    );
    expect(nodes.map((n) => n.opaque ?? false)).toEqual([true, true, false]);
  });

  it('closes unclosed elements with their parent and ignores stray end tags', () => {
    const { nodes } = parseSnippet('<ul id="a"><li>one<li>two</ul></span><p id="b">x</p>');
    expect(nodes.map((n) => `${n.tag}:${n.parent}`)).toEqual(['ul:-1', 'li:0', 'li:1', 'p:-1']);
  });

  it('keeps the first of repeated attributes, like a browser', () => {
    expect(parseSnippet('<div id="a" id="b"></div>').nodes[0]!.attrs).toEqual({ id: 'a' });
  });

  it('notes own text and survives unterminated input', () => {
    expect(parseSnippet('<p id="x">hi</p><div id="y"> </div>').nodes.map((n) => !!n.text)).toEqual([
      true,
      false,
    ]);
    for (const broken of [
      '<div id="a',
      '<div {',
      '<!-- x',
      '<a href=',
      '</',
      '<',
      '<div a="1" /',
    ]) {
      expect(() => parseSnippet(broken)).not.toThrow();
    }
  });

  it('cuts very long input and stops at the element limit', () => {
    expect(parseSnippet('<b></b>'.repeat(5), 3)).toMatchObject({ truncated: true });
    expect(parseSnippet('<b></b>'.repeat(5), 3).nodes).toHaveLength(3);
    expect(parseSnippet(`<div>${' '.repeat(MAX_SNIPPET_LENGTH)}</div>`).truncated).toBe(true);
  });

  it('stays linear on adversarial input', () => {
    const inputs = [
      '<a '.repeat(50_000),
      `<div x="${'"'.repeat(1)}${' a='.repeat(40_000)}`,
      `<div ${'{'.repeat(60_000)}`,
      `<script>${'<'.repeat(80_000)}`,
      '<!--'.repeat(40_000),
      `<i role="${' '.repeat(100_000)}x">`,
    ];
    const start = Date.now();
    for (const s of inputs) parseSnippet(s);
    expect(Date.now() - start).toBeLessThan(2_000);
  });
});

describe('roles', () => {
  it('splits on whitespace and honors the role fallback list', () => {
    expect(tokens(' a\tb\n c ')).toEqual(['a', 'b', 'c']);
    expect(explicitRole({ attrs: { role: 'fancy  Listbox' } })).toBe('listbox');
    expect(explicitRole({ attrs: { role: 'fancy' } })).toBeNull();
  });

  it('gives implicit roles for the elements widget relationships involve', () => {
    const r = (tag: string, attrs: Record<string, string> = {}) => roleOf({ tag, attrs });
    expect(r('a', { href: '/' })).toBe('link');
    expect(r('a')).toBeNull();
    expect(r('dialog')).toBe('dialog');
    expect(r('select')).toBe('combobox');
    expect(r('select', { multiple: '' })).toBe('listbox');
    expect(r('select', { size: '4' })).toBe('listbox');
    expect(r('datalist')).toBe('listbox');
    expect(r('ul')).toBe('list');
    expect(r('input')).toBe('textbox');
    expect(r('input', { type: 'search' })).toBe('searchbox');
    expect(r('input', { type: 'email', list: 'x' })).toBe('combobox');
    expect(r('input', { type: 'hidden' })).toBeNull();
    expect(r('div')).toBeNull();
    expect(r('div', { role: 'tabpanel' })).toBe('tabpanel');
  });

  it('maps aria-haspopup values to the popup they announce', () => {
    expect(popupOf(undefined)).toBeNull();
    expect(popupOf('false')).toBeNull();
    expect(popupOf(' TRUE ')).toBe('menu');
    expect(popupOf('dialog')).toBe('dialog');
    expect(popupOf('yes')).toBeUndefined();
  });
});

describe('checkWidgetSnippet', () => {
  it('parses and checks in one call', () => {
    const r = checkWidgetSnippet(
      '<button aria-haspopup="menu" aria-controls="l">Sort</button><ul role="listbox" id="l"></ul>',
    );
    expect(r).toMatchObject({ elements: 2, truncated: false });
    expect(r.problems.map((p) => p.data?.['kind'])).toEqual(['popup-role-mismatch']);
  });
});
