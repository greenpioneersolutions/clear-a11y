import { readFileSync } from 'node:fs';
import type { NativeNode } from '../types.js';
import { parseIosSource } from './ios-source.js';

const sample = readFileSync(new URL('./testdata/ios-basic.xml', import.meta.url), 'utf8');

function find(node: NativeNode, path: string): NativeNode {
  if (node.path === path) return node;
  for (const c of node.children) {
    if (path === c.path || path.startsWith(`${c.path}/`)) return find(c, path);
  }
  throw new Error(`no node at ${path}`);
}

function wrap(inner: string): string {
  return `<AppiumAUT>${inner}</AppiumAUT>`;
}

function el(type: string, attrs: string): string {
  return `<XCUIElementType${type} type="XCUIElementType${type}" enabled="true" visible="true" accessible="true" x="0" y="0" width="50" height="50" ${attrs}/>`;
}

describe('parseIosSource sample tree', () => {
  const root = parseIosSource(sample);

  it('skips the AppiumAUT wrapper and roots at the application', () => {
    expect(root.path).toBe('0');
    expect(root.type).toBe('XCUIElementTypeApplication');
    expect(root.role).toBe('window');
    expect(root.accessible).toBe(false);
    expect(root.bounds).toEqual({ x: 0, y: 0, width: 393, height: 852 });
    expect(find(root, '0/0').role).toBe('window');
  });

  it('assigns child paths by element order', () => {
    const main = find(root, '0/0/0');
    expect(main.children.map((c) => c.path)).toEqual(
      Array.from({ length: 9 }, (_, i) => `0/0/0/${i}`),
    );
    expect(find(root, '0/0/1').children.map((c) => c.path)).toEqual(['0/0/1/0', '0/0/1/1']);
  });

  it('reads a button: role, label, bounds, id, actionable, focusable', () => {
    const cart = find(root, '0/0/0/1');
    expect(cart.role).toBe('button');
    expect(cart.label).toBe('Cart');
    expect(cart.id).toBe('cart_button');
    expect(cart.bounds).toEqual({ x: 320, y: 64, width: 44, height: 44 });
    expect(cart.accessible).toBe(true);
    expect(cart.actionable).toBe(true);
    expect(cart.focusable).toBe(true);
    expect(cart.visible).toBe(true);
    expect(cart.attributes.traits).toBe('Button');
  });

  it('gives no id when name equals the label', () => {
    const send = find(root, '0/0/0/2');
    expect(send.label).toBe('Send');
    expect(send.id).toBeUndefined();
  });

  it('maps the Header trait to the header role', () => {
    const title = find(root, '0/0/0/0');
    expect(title.role).toBe('header');
    expect(title.text).toBe('Settings');
  });

  it('treats a Button trait on an Other element as an actionable button', () => {
    const pressable = find(root, '0/0/0/3');
    expect(pressable.type).toBe('XCUIElementTypeOther');
    expect(pressable.role).toBe('button');
    expect(pressable.actionable).toBe(true);
    expect(pressable.id).toBe('continue_pressable');
  });

  it('reads text fields from value and keeps value', () => {
    const email = find(root, '0/0/0/4');
    expect(email.role).toBe('textfield');
    expect(email.text).toBe('ada@example.org');
    expect(email.value).toBe('ada@example.org');
    expect(email.label).toBe('Email');
    expect(email.actionable).toBe(true);
  });

  it('uses the label as text for static text without a value', () => {
    const terms = find(root, '0/0/0/5');
    expect(terms.role).toBe('text');
    expect(terms.text).toBe('Terms apply');
    expect(terms.value).toBeUndefined();
    expect(terms.actionable).toBe(false);
  });

  it('marks invisible and zero-size elements as not visible and not accessible', () => {
    const hidden = find(root, '0/0/0/6');
    expect(hidden.visible).toBe(false);
    expect(hidden.accessible).toBe(false);
    expect(hidden.focusable).toBe(false);
    const collapsed = find(root, '0/0/0/7');
    expect(collapsed.visible).toBe(false);
    expect(collapsed.accessible).toBe(false);
  });

  it('maps switches and keeps their value', () => {
    const sw = find(root, '0/0/0/8');
    expect(sw.role).toBe('switch');
    expect(sw.value).toBe('1');
    expect(sw.actionable).toBe(true);
  });

  it('turns buttons inside a TabBar into tabs and reads the Selected trait', () => {
    const bar = find(root, '0/0/1');
    expect(bar.role).toBe('none');
    const home = find(root, '0/0/1/0');
    const profile = find(root, '0/0/1/1');
    expect(home.role).toBe('tab');
    expect(home.selected).toBe(true);
    expect(home.actionable).toBe(true);
    expect(profile.role).toBe('tab');
    expect(profile.selected).toBeUndefined();
  });
});

describe('parseIosSource details', () => {
  it('works without the AppiumAUT wrapper', () => {
    const root = parseIosSource(el('Application', 'label="App" name="App"'));
    expect(root.path).toBe('0');
    expect(root.role).toBe('window');
    expect(root.children).toEqual([]);
  });

  it('gives an id when name differs from label, and none for an empty name', () => {
    const root = parseIosSource(
      wrap(
        `<XCUIElementTypeOther type="XCUIElementTypeOther" visible="true" x="0" y="0" width="10" height="10">` +
          el('Button', 'name="save_btn" label="Save"') +
          el('Button', 'name="" label="Empty"') +
          el('Button', 'label="NoName"') +
          `</XCUIElementTypeOther>`,
      ),
    );
    expect(root.children[0].id).toBe('save_btn');
    expect(root.children[1].id).toBeUndefined();
    expect(root.children[2].id).toBeUndefined();
  });

  it('prefers the value of static text over the label', () => {
    const root = parseIosSource(el('StaticText', 'label="Price" value="$5"'));
    expect(root.text).toBe('$5');
    expect(root.label).toBe('Price');
  });

  it('trims the label but keeps raw attributes', () => {
    const root = parseIosSource(el('Button', 'label="  Go  " traits="Button"'));
    expect(root.label).toBe('Go');
    expect(root.attributes.label).toBe('  Go  ');
  });

  it('maps common element types to roles', () => {
    const cases: Array<[string, string]> = [
      ['Link', 'link'],
      ['Image', 'image'],
      ['Icon', 'image'],
      ['SecureTextField', 'textfield'],
      ['SearchField', 'textfield'],
      ['TextView', 'textfield'],
      ['Slider', 'slider'],
      ['Toggle', 'switch'],
      ['MenuItem', 'menuitem'],
      ['Cell', 'cell'],
      ['Table', 'list'],
      ['CollectionView', 'list'],
      ['ScrollView', 'scrollview'],
      ['ProgressIndicator', 'progressbar'],
      ['ActivityIndicator', 'progressbar'],
      ['Other', 'none'],
      ['Tab', 'tab'],
    ];
    for (const [type, role] of cases) {
      expect(parseIosSource(el(type, 'label="x"')).role, type).toBe(role);
    }
  });

  it('maps the Link trait on an unknown type to link', () => {
    const root = parseIosSource(el('Other', 'label="Docs" traits="Link"'));
    expect(root.role).toBe('link');
    expect(root.actionable).toBe(true);
  });

  it('does not make a plain Other element actionable', () => {
    const root = parseIosSource(el('Other', 'label="Box"'));
    expect(root.role).toBe('none');
    expect(root.actionable).toBe(false);
  });

  it('lets the Header trait override the type role', () => {
    const root = parseIosSource(el('Button', 'label="H" traits="Header, Button"'));
    expect(root.role).toBe('header');
    expect(root.actionable).toBe(true);
  });

  it('is not accessible when accessible is false, even if visible', () => {
    const root = parseIosSource(
      el('Other', 'label="x"').replace('accessible="true"', 'accessible="false"'),
    );
    expect(root.visible).toBe(true);
    expect(root.accessible).toBe(false);
    expect(root.focusable).toBe(false);
  });

  it('reads enabled, focused and selected attributes', () => {
    const root = parseIosSource(
      el('Button', 'label="x" focused="true" selected="true"').replace(
        'enabled="true"',
        'enabled="false"',
      ),
    );
    expect(root.enabled).toBe(false);
    expect(root.focused).toBe(true);
    expect(root.selected).toBe(true);
  });

  it('defaults enabled to true and focused to false when absent', () => {
    const root = parseIosSource(
      `<XCUIElementTypeButton type="XCUIElementTypeButton" visible="true" accessible="true" x="0" y="0" width="5" height="5"/>`,
    );
    expect(root.enabled).toBe(true);
    expect(root.focused).toBe(false);
  });

  it('falls back to the element name when type is missing and treats bad numbers as zero', () => {
    const root = parseIosSource(
      `<XCUIElementTypeButton visible="true" accessible="true" x="a" y="1" width="10" height="10"/>`,
    );
    expect(root.type).toBe('XCUIElementTypeButton');
    expect(root.role).toBe('button');
    expect(root.bounds).toEqual({ x: 0, y: 1, width: 10, height: 10 });
  });

  it('decodes entities in labels', () => {
    const root = parseIosSource(el('Button', 'label="Tom &amp; Jerry"'));
    expect(root.label).toBe('Tom & Jerry');
  });

  it('throws on malformed XML or an empty wrapper', () => {
    expect(() => parseIosSource('<AppiumAUT><XCUIElementTypeButton></AppiumAUT>')).toThrow(
      /Malformed XML/,
    );
    expect(() => parseIosSource('')).toThrow(/Malformed XML/);
    expect(() => parseIosSource('<AppiumAUT/>')).toThrow(/no elements/);
  });
});

describe('parseIosSource echoed elements (XCUITest lists some elements twice)', () => {
  const text = (attrs: string, inner = ''): string =>
    `<XCUIElementTypeStaticText type="XCUIElementTypeStaticText" enabled="true" visible="true" x="16" y="145" width="370" height="25" ${attrs}>${inner}</XCUIElementTypeStaticText>`;

  it('merges a labeled copy into its parent, keeping the outer id and the inner accessibility', () => {
    const root = parseIosSource(
      wrap(
        `<XCUIElementTypeOther type="XCUIElementTypeOther" visible="true" x="0" y="0" width="402" height="874">` +
          text(
            'name="step_2" label="Step 2" accessible="false"',
            text('name="Step 2" label="Step 2" value="Step 2" accessible="true"'),
          ) +
          `</XCUIElementTypeOther>`,
      ),
    );
    const step = root.children[0];
    expect(step).toMatchObject({
      path: '0/0',
      id: 'step_2',
      label: 'Step 2',
      text: 'Step 2',
      accessible: true,
      children: [],
    });
  });

  it('merges a chain of copies and keeps the inner id when the outer has none', () => {
    const root = parseIosSource(
      wrap(
        text(
          'name="Hello" label="Hello" accessible="false"',
          text(
            'name="Hello" label="Hello" accessible="false"',
            text('name="hello_text" label="Hello" accessible="true"'),
          ),
        ),
      ),
    );
    expect(root).toMatchObject({ id: 'hello_text', accessible: true, children: [] });
  });

  it('keeps a button and its text child apart (different types)', () => {
    const root = parseIosSource(
      wrap(
        `<XCUIElementTypeButton type="XCUIElementTypeButton" enabled="true" visible="true" accessible="true" x="16" y="145" width="370" height="25" name="send" label="Send">` +
          text('label="Send" accessible="false"') +
          `</XCUIElementTypeButton>`,
      ),
    );
    expect(root.role).toBe('button');
    expect(root.children).toHaveLength(1);
    expect(root.children[0]?.role).toBe('text');
  });

  it('keeps copies apart when the frame differs, there are siblings, or the outer has no label', () => {
    const moved = parseIosSource(
      wrap(
        text(
          'label="A" accessible="false"',
          text('label="A" accessible="true"').replace('y="145"', 'y="150"'),
        ),
      ),
    );
    expect(moved.children).toHaveLength(1);

    const siblings = parseIosSource(wrap(text('label="A"', text('label="A"') + text('label="B"'))));
    expect(siblings.children).toHaveLength(2);

    const unlabeled = parseIosSource(
      wrap(
        `<XCUIElementTypeOther type="XCUIElementTypeOther" visible="true" x="0" y="0" width="10" height="10">` +
          `<XCUIElementTypeOther type="XCUIElementTypeOther" visible="true" x="0" y="0" width="10" height="10"/>` +
          `</XCUIElementTypeOther>`,
      ),
    );
    expect(unlabeled.children).toHaveLength(1);
  });
});
