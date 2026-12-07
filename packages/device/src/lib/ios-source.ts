import type { NativeNode, NativeRole } from '../types.js';
import { parseXml, type XmlElement } from './xml.js';

const ROLE_BY_TYPE: Record<string, NativeRole> = {
  Button: 'button',
  Link: 'link',
  Image: 'image',
  Icon: 'image',
  StaticText: 'text',
  TextField: 'textfield',
  SecureTextField: 'textfield',
  SearchField: 'textfield',
  TextView: 'textfield',
  Switch: 'switch',
  Toggle: 'switch',
  Slider: 'slider',
  Tab: 'tab',
  MenuItem: 'menuitem',
  Cell: 'cell',
  Table: 'list',
  CollectionView: 'list',
  ScrollView: 'scrollview',
  ProgressIndicator: 'progressbar',
  ActivityIndicator: 'progressbar',
  Window: 'window',
  Application: 'window',
};

const ACTIONABLE_ROLES: ReadonlySet<NativeRole> = new Set<NativeRole>([
  'button',
  'link',
  'switch',
  'checkbox',
  'radio',
  'slider',
  'tab',
  'menuitem',
  'textfield',
]);

const TEXT_FIELD_TYPES: ReadonlySet<string> = new Set([
  'TextField',
  'SecureTextField',
  'SearchField',
  'TextView',
]);

/** "XCUIElementTypeButton" -> "Button". */
function simpleType(type: string): string {
  return type.replace(/^XCUIElementType/, '');
}

function parseTraits(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length > 0),
  );
}

function num(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

function roleFor(
  simple: string,
  parentSimple: string | undefined,
  traits: Set<string>,
): NativeRole {
  if (traits.has('Header')) return 'header';
  let role: NativeRole = ROLE_BY_TYPE[simple] ?? 'none';
  if (simple === 'Button' && parentSimple === 'TabBar') role = 'tab';
  if (role === 'none') {
    if (traits.has('Button')) role = 'button';
    else if (traits.has('Link')) role = 'link';
  }
  return role;
}

function convert(el: XmlElement, path: string, parentSimple: string | undefined): NativeNode {
  const a = el.attributes;
  const type = a.type || el.name;
  const simple = simpleType(type);
  const traits = parseTraits(a.traits);
  const role = roleFor(simple, parentSimple, traits);

  const rawLabel = a.label ?? '';
  const label = rawLabel.trim();
  const value = a.value;
  let text = '';
  if (simple === 'StaticText') text = value !== undefined && value !== '' ? value : rawLabel;
  else if (TEXT_FIELD_TYPES.has(simple)) text = value ?? '';

  const width = num(a.width);
  const height = num(a.height);
  const visible = a.visible === 'true' && width > 0 && height > 0;
  const accessible = a.accessible === 'true' && visible;
  const actionable = ACTIONABLE_ROLES.has(role) || traits.has('Button') || traits.has('Link');

  const name = a.name ?? '';
  const id = name !== '' && name !== rawLabel && name.trim() !== label ? name : undefined;

  const node: NativeNode = {
    path,
    type,
    role,
    label,
    text,
    bounds: { x: num(a.x), y: num(a.y), width, height },
    accessible,
    actionable,
    focusable: accessible,
    focused: a.focused === 'true',
    enabled: a.enabled !== 'false',
    visible,
    attributes: { ...a },
    children: el.children.map((child, i) => convert(child, `${path}/${i}`, simple)),
  };
  if (value !== undefined) node.value = value;
  if (id !== undefined) node.id = id;
  if (a.selected !== undefined || traits.has('Selected')) {
    node.selected = a.selected === 'true' || traits.has('Selected');
  }
  return node;
}

/** Normalizes XCUITest page source (points already) into a NativeNode tree. */
export function parseIosSource(xml: string): NativeNode {
  let root = parseXml(xml);
  if (root.name === 'AppiumAUT') {
    const first = root.children[0];
    if (!first) throw new Error('Malformed iOS page source: AppiumAUT has no elements');
    root = first;
  }
  return convert(root, '0', undefined);
}
