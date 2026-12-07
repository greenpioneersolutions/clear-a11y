import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NativeNode } from '../types.js';
import { parseAndroidSource } from './android-source.js';
import { nodeAt, walk } from './tree.js';

const SCALE = 2.625;
const sample = readFileSync(join(import.meta.dirname, 'testdata', 'android-basic.xml'), 'utf8');

/** Builds one UiAutomator2-style element; every attribute can be overridden. */
function el(attrs: Record<string, string>, children = '', tag = 'android.view.View'): string {
  const all: Record<string, string> = {
    class: tag,
    text: '',
    'resource-id': '',
    checkable: 'false',
    checked: 'false',
    clickable: 'false',
    enabled: 'true',
    focusable: 'false',
    focused: 'false',
    'long-clickable': 'false',
    password: 'false',
    scrollable: 'false',
    selected: 'false',
    bounds: '[0,0][100,100]',
    displayed: 'true',
    'content-desc': '',
    ...attrs,
  };
  const rendered = Object.entries(all)
    .map(([k, v]) => `${k}="${v}"`)
    .join(' ');
  return `<node ${rendered}>${children}</node>`;
}

/** Parses `body` inside a hierarchy at scale 1 and returns the first screen element. */
function first(body: string): NativeNode {
  return parseAndroidSource(`<hierarchy>${body}</hierarchy>`, { scale: 1 }).children[0];
}

describe('parseAndroidSource: sample page source', () => {
  const root = parseAndroidSource(sample, { scale: SCALE });
  const at = (path: string): NativeNode => {
    const n = nodeAt(root, path);
    if (!n) throw new Error(`no node at ${path}`);
    return n;
  };

  it('turns <hierarchy> into a non-accessible window root at path 0', () => {
    expect(root.path).toBe('0');
    expect(root.type).toBe('hierarchy');
    expect(root.role).toBe('window');
    expect(root.accessible).toBe(false);
    expect(root.children.map((c) => c.path)).toEqual(['0/0']);
    // The union of its children: 1050 x 2100 px at 2.625 px per dp.
    expect(root.bounds).toEqual({ x: 0, y: 0, width: 400, height: 800 });
  });

  it('numbers paths by element order', () => {
    const paths = walk(root).map((n) => n.path);
    expect(paths).toContain('0/0/0/1');
    expect(paths).toContain('0/0/9/1');
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('converts pixel bounds to dp', () => {
    expect(at('0/0/0/1').bounds).toEqual({ x: 352, y: 0, width: 48, height: 48 });
    expect(at('0/0/0/0').bounds).toEqual({ x: 8, y: 0, width: 192, height: 48 });
  });

  it('reads roles from class names and the heading flag', () => {
    expect(at('0/0/0/0').role).toBe('header'); // TextView with heading="true"
    expect(at('0/0/0/1').role).toBe('button'); // ImageButton
    expect(at('0/0/2').role).toBe('button');
    expect(at('0/0/3').role).toBe('textfield');
    expect(at('0/0/5').role).toBe('text');
    expect(at('0/0/7').role).toBe('image');
    expect(at('0/0/8').role).toBe('checkbox');
    expect(at('0/0/1').role).toBe('none'); // a plain ViewGroup
  });

  it('gives children of a TabWidget the tab role', () => {
    expect(at('0/0/10').role).toBe('none');
    expect(at('0/0/10/0').role).toBe('tab');
    expect(at('0/0/10/0').selected).toBe(true);
  });

  it('strips the package prefix from resource-id and leaves empty ids undefined', () => {
    expect(at('0/0/0/1').id).toBe('menu_more');
    expect(at('0/0').id).toBe('content');
    expect(at('0/0/1/0').id).toBeUndefined();
  });

  it('prefers content-desc over text for the label, and keeps text', () => {
    const save = at('0/0/2');
    expect(save.label).toBe('Save settings');
    expect(save.text).toBe('Save');
    expect(save.focused).toBe(true);
  });

  it('merges non-focusable children into a focusable container label', () => {
    expect(at('0/0/1').label).toBe('Wi-Fi, Connected');
    expect(at('0/0/1').actionable).toBe(true);
  });

  it('does not merge nested focusable children into the container label', () => {
    expect(at('0/0/9').label).toBe('Row title');
    expect(at('0/0/9/1').label).toBe('Go');
    expect(at('0/0/9/1').accessible).toBe(true);
  });

  it('does not make text inside a clickable parent its own stop', () => {
    expect(at('0/0/1').accessible).toBe(true);
    expect(at('0/0/1/0').accessible).toBe(false);
    expect(at('0/0/1/1').accessible).toBe(false);
    expect(at('0/0/10/0/0').accessible).toBe(false);
    // Free-standing text is a stop.
    expect(at('0/0/5').accessible).toBe(true);
    expect(at('0/0/0/0').accessible).toBe(true);
  });

  it('keeps hint apart from text and blanks password text', () => {
    expect(at('0/0/3').hint).toBe('Email address');
    expect(at('0/0/3').text).toBe('');
    expect(at('0/0/3').accessible).toBe(true);
    expect(at('0/0/4').text).toBe('');
    expect(at('0/0/4').label).toBe('');
    expect(at('0/0/4').hint).toBeUndefined();
  });

  it('reports checked only for checkable nodes', () => {
    expect(at('0/0/8').checked).toBe(true);
    expect(at('0/0/8').actionable).toBe(true);
    expect(at('0/0/2').checked).toBeUndefined();
  });

  it('marks hidden, zero-size and malformed-bounds nodes invisible and not accessible', () => {
    for (const path of ['0/0/6', '0/0/7', '0/0/11']) {
      expect(at(path).visible).toBe(false);
      expect(at(path).accessible).toBe(false);
    }
    expect(at('0/0/11').bounds).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });

  it('keeps the raw attributes', () => {
    expect(at('0/0/0/1').attributes['content-desc']).toBe('More options');
    expect(at('0/0/0/1').attributes.package).toBe('com.example.app');
  });
});

describe('parseAndroidSource: rules', () => {
  it('content-desc beats text', () => {
    const n = first(
      el({ text: 'Send', 'content-desc': '  Submit form ' }, '', 'android.widget.Button'),
    );
    expect(n.label).toBe('Submit form');
    expect(n.text).toBe('Send');
  });

  it('falls back to text, trimmed', () => {
    expect(first(el({ text: '  Hello ' }, '', 'android.widget.TextView')).label).toBe('Hello');
  });

  it('merges the text of a focusable container, skipping hidden children', () => {
    const container = el(
      { focusable: 'true', bounds: '[0,0][200,100]' },
      el({ text: 'Alpha', bounds: '[0,0][50,20]' }, '', 'android.widget.TextView') +
        el({ 'content-desc': 'Beta', bounds: '[0,20][50,40]' }, '', 'android.widget.ImageView') +
        el(
          { text: 'Hidden', displayed: 'false', bounds: '[0,40][50,60]' },
          '',
          'android.widget.TextView',
        ),
    );
    expect(first(container).label).toBe('Alpha, Beta');
  });

  it('merges grandchildren of non-focusable wrappers but not of focusable children', () => {
    const inner = el(
      { bounds: '[0,0][100,50]' },
      el({ text: 'Deep', bounds: '[0,0][50,20]' }, '', 'android.widget.TextView'),
    );
    const nested = el(
      { clickable: 'true', bounds: '[0,50][100,100]' },
      el({ text: 'Own', bounds: '[0,50][50,70]' }, '', 'android.widget.TextView'),
    );
    const n = first(el({ focusable: 'true', bounds: '[0,0][100,100]' }, inner + nested));
    expect(n.label).toBe('Deep');
  });

  it('does not merge children into a node that is neither focusable nor actionable', () => {
    const n = first(el({}, el({ text: 'Inside' }, '', 'android.widget.TextView')));
    expect(n.label).toBe('');
    expect(n.accessible).toBe(false);
    expect(n.children[0].accessible).toBe(true);
  });

  it('treats text inside a focusable parent as part of it', () => {
    const n = first(
      el({ focusable: 'true' }, el({ text: 'Inside' }, '', 'android.widget.TextView')),
    );
    expect(n.accessible).toBe(true);
    expect(n.children[0].accessible).toBe(false);
  });

  it('keeps text accessible when the clickable ancestor is hidden', () => {
    const n = first(
      el(
        { clickable: 'true', displayed: 'false' },
        el({ text: 'Shown' }, '', 'android.widget.TextView'),
      ),
    );
    expect(n.accessible).toBe(false);
    expect(n.children[0].accessible).toBe(true);
  });

  it('honours important-for-accessibility="false"', () => {
    const n = first(el({ clickable: 'true', 'important-for-accessibility': 'false' }));
    expect(n.accessible).toBe(false);
    expect(n.visible).toBe(true);
  });

  it('maps class names to roles by suffix', () => {
    const cases: Array<[string, string]> = [
      ['android.widget.Button', 'button'],
      ['com.google.android.material.button.MaterialButton', 'button'],
      ['android.widget.ImageButton', 'button'],
      ['android.widget.ImageView', 'image'],
      ['android.widget.TextView', 'text'],
      ['androidx.appcompat.widget.AppCompatTextView', 'text'],
      ['android.widget.EditText', 'textfield'],
      ['android.widget.AutoCompleteTextView', 'textfield'],
      ['android.widget.Switch', 'switch'],
      ['android.widget.ToggleButton', 'switch'],
      ['androidx.appcompat.widget.SwitchCompat', 'switch'],
      ['android.widget.CheckBox', 'checkbox'],
      ['android.widget.RadioButton', 'radio'],
      ['android.widget.SeekBar', 'slider'],
      ['android.widget.ProgressBar', 'progressbar'],
      ['android.widget.ScrollView', 'scrollview'],
      ['android.widget.HorizontalScrollView', 'scrollview'],
      ['androidx.core.widget.NestedScrollView', 'scrollview'],
      ['androidx.recyclerview.widget.RecyclerView', 'list'],
      ['android.widget.ListView', 'list'],
      ['android.widget.GridView', 'list'],
      ['com.google.android.material.tabs.TabLayout$TabView', 'tab'],
      ['android.webkit.WebView', 'none'],
      ['android.view.ViewGroup', 'none'],
      ['android.widget.FrameLayout', 'none'],
    ];
    for (const [cls, role] of cases) {
      expect([cls, first(el({}, '', cls)).role]).toEqual([cls, role]);
    }
  });

  it('treats CheckedTextView as text unless it is checkable', () => {
    expect(first(el({}, '', 'android.widget.CheckedTextView')).role).toBe('text');
    expect(first(el({ checkable: 'true' }, '', 'android.widget.CheckedTextView')).role).toBe(
      'checkbox',
    );
  });

  it('lets heading="true" override the class role', () => {
    expect(first(el({ heading: 'true', text: 'Title' }, '', 'android.widget.TextView')).role).toBe(
      'header',
    );
  });

  it('uses the element name when there is no class attribute', () => {
    const n = parseAndroidSource(
      '<hierarchy><android.widget.Button text="Go" bounds="[0,0][10,10]" clickable="true"/></hierarchy>',
      { scale: 1 },
    ).children[0];
    expect(n.type).toBe('android.widget.Button');
    expect(n.role).toBe('button');
  });

  it('treats long-clickable and checkable nodes as actionable', () => {
    expect(first(el({ 'long-clickable': 'true' })).actionable).toBe(true);
    expect(first(el({ checkable: 'true' })).actionable).toBe(true);
    expect(first(el({})).actionable).toBe(false);
  });

  it('reads enabled and selected', () => {
    const n = first(el({ enabled: 'false', selected: 'true' }));
    expect(n.enabled).toBe(false);
    expect(n.selected).toBe(true);
  });

  it('handles malformed or inverted bounds without throwing', () => {
    for (const bounds of ['', 'oops', '[1,2][3]', '[10,10][5,5]', '[0,0][10,x]']) {
      const n = first(el({ bounds, text: 'T' }, '', 'android.widget.TextView'));
      expect(n.bounds).toEqual({ x: 0, y: 0, width: 0, height: 0 });
      expect(n.visible).toBe(false);
      expect(n.accessible).toBe(false);
    }
  });

  it('treats a missing bounds attribute as not visible', () => {
    const n = parseAndroidSource('<hierarchy><node text="x"/></hierarchy>', { scale: 1 })
      .children[0];
    expect(n.visible).toBe(false);
  });

  it('gives an empty hierarchy a zero-size, invisible root', () => {
    const root = parseAndroidSource('<hierarchy/>', { scale: 2 });
    expect(root.children).toEqual([]);
    expect(root.bounds).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(root.visible).toBe(false);
  });

  it('decodes entities in text and content-desc', () => {
    const n = first(el({ text: 'Tom &amp; Jerry' }, '', 'android.widget.TextView'));
    expect(n.text).toBe('Tom & Jerry');
  });

  it('rejects a non-positive scale', () => {
    expect(() => parseAndroidSource('<hierarchy/>', { scale: 0 })).toThrow(/scale/);
    expect(() => parseAndroidSource('<hierarchy/>', { scale: Number.NaN })).toThrow(/scale/);
  });

  it('throws on malformed XML', () => {
    expect(() => parseAndroidSource('<hierarchy><a></hierarchy>', { scale: 1 })).toThrow(
      /Malformed XML/,
    );
    expect(() => parseAndroidSource('', { scale: 1 })).toThrow(/Malformed XML/);
    expect(() => parseAndroidSource('<hierarchy>', { scale: 1 })).toThrow(/Malformed XML/);
  });
});
