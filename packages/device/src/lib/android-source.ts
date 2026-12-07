import type { Rect } from '@clear-a11y/core';
import type { NativeNode, NativeRole } from '../types.js';
import { parseXml } from './xml.js';
import type { XmlElement } from './xml.js';

export interface AndroidSourceOptions {
  /** Pixels per dp (display density / 160). Bounds are converted from pixels to dp. */
  scale: number;
}

/** Class-name suffix to role. The first match wins, so more specific suffixes come first. */
const ROLE_SUFFIXES: ReadonlyArray<readonly [string, NativeRole]> = [
  ['ImageButton', 'button'],
  ['ToggleButton', 'switch'],
  ['RadioButton', 'radio'],
  ['CheckBox', 'checkbox'],
  ['SwitchCompat', 'switch'],
  ['SwitchMaterial', 'switch'],
  ['Switch', 'switch'],
  ['Button', 'button'],
  ['ImageView', 'image'],
  ['AutoCompleteTextView', 'textfield'],
  ['EditText', 'textfield'],
  ['TextView', 'text'],
  ['SeekBar', 'slider'],
  ['Slider', 'slider'],
  ['ProgressBar', 'progressbar'],
  ['ScrollView', 'scrollview'],
  ['RecyclerView', 'list'],
  ['ListView', 'list'],
  ['GridView', 'list'],
  ['TabView', 'tab'],
  ['WebView', 'none'],
];

function roleFromClass(className: string, checkable: boolean): NativeRole {
  const simple = className.slice(className.lastIndexOf('.') + 1);
  // A checkable CheckedTextView is a checkbox or radio row; a plain one is just text.
  if (simple.endsWith('CheckedTextView')) return checkable ? 'checkbox' : 'text';
  for (const [suffix, role] of ROLE_SUFFIXES) {
    if (simple.endsWith(suffix)) return role;
  }
  return 'none';
}

const BOUNDS = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/;
const ZERO_RECT: Rect = { x: 0, y: 0, width: 0, height: 0 };

/** Parses "[x1,y1][x2,y2]" (pixels) into a dp rect; undefined when malformed or inverted. */
function parseBounds(value: string | undefined, scale: number): Rect | undefined {
  const m = value === undefined ? null : BOUNDS.exec(value.trim());
  if (!m) return undefined;
  const [x1, y1, x2, y2] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (x2 < x1 || y2 < y1) return undefined;
  return { x: x1 / scale, y: y1 / scale, width: (x2 - x1) / scale, height: (y2 - y1) / scale };
}

function unionOf(rects: Rect[]): Rect {
  const real = rects.filter((r) => r.width > 0 && r.height > 0);
  if (!real.length) return { ...ZERO_RECT };
  const x1 = Math.min(...real.map((r) => r.x));
  const y1 = Math.min(...real.map((r) => r.y));
  const x2 = Math.max(...real.map((r) => r.x + r.width));
  const y2 = Math.max(...real.map((r) => r.y + r.height));
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/**
 * Text of the descendants a screen reader reads as part of a focusable container: visible
 * nodes that are not focusable or actionable themselves (those are separate stops).
 */
function descendantLabels(children: NativeNode[]): string[] {
  const parts: string[] = [];
  for (const child of children) {
    if (!child.visible || child.focusable || child.actionable) continue;
    if (child.label) parts.push(child.label);
    parts.push(...descendantLabels(child.children));
  }
  return parts;
}

function buildNode(
  el: XmlElement,
  path: string,
  scale: number,
  parentClass: string,
  covered: boolean,
): NativeNode {
  const a = el.attributes;
  const className = a.class || el.name;
  const bounds = parseBounds(a.bounds, scale);
  const rect = bounds ?? { ...ZERO_RECT };
  const visible =
    bounds !== undefined && a.displayed !== 'false' && rect.width > 0 && rect.height > 0;

  const checkable = a.checkable === 'true';
  const actionable = a.clickable === 'true' || a['long-clickable'] === 'true' || checkable;
  const focusable = a.focusable === 'true';
  const isPassword = a.password === 'true';
  const text = isPassword ? '' : (a.text ?? '');
  const contentDesc = (a['content-desc'] ?? '').trim();
  const ownLabel = contentDesc || text.trim();

  let role: NativeRole = roleFromClass(className, checkable);
  if (parentClass.endsWith('TabWidget')) role = 'tab';
  if (a.heading === 'true') role = 'header';

  const accessible =
    visible &&
    a['important-for-accessibility'] !== 'false' &&
    (focusable || actionable || (ownLabel !== '' && !covered));
  const coversChildren = accessible && (actionable || focusable);

  const children = el.children.map((c, i) =>
    buildNode(c, `${path}/${i}`, scale, className, covered || coversChildren),
  );

  let label = ownLabel;
  if (!label && (actionable || focusable)) label = descendantLabels(children).join(', ');

  const id = (a['resource-id'] ?? '').replace(/^.*:id\//, '');
  const hint = (a.hint ?? '').trim();
  const node: NativeNode = {
    path,
    type: className,
    role,
    label,
    text,
    bounds: rect,
    accessible,
    actionable,
    focusable,
    focused: a.focused === 'true',
    enabled: a.enabled !== 'false',
    visible,
    attributes: { ...a },
    children,
  };
  if (hint) node.hint = hint;
  if (id) node.id = id;
  if (a.selected !== undefined) node.selected = a.selected === 'true';
  if (checkable) node.checked = a.checked === 'true';
  return node;
}

/**
 * Normalizes UiAutomator2 page source into a NativeNode tree. The `hierarchy` root becomes a
 * non-accessible "window" node at path "0"; bounds convert from pixels to dp using `scale`.
 * Throws when the XML is malformed.
 */
export function parseAndroidSource(xml: string, options: AndroidSourceOptions): NativeNode {
  const { scale } = options;
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new RangeError(`parseAndroidSource: scale must be a positive number, got ${scale}`);
  }
  const rootEl = parseXml(xml);
  // UiAutomator2 always wraps the screen in <hierarchy>; accept a bare element tree too.
  const childEls = rootEl.name === 'hierarchy' ? rootEl.children : [rootEl];
  const children = childEls.map((c, i) => buildNode(c, `0/${i}`, scale, 'hierarchy', false));
  const bounds = unionOf(children.map((c) => c.bounds));
  return {
    path: '0',
    type: 'hierarchy',
    role: 'window',
    label: '',
    text: '',
    bounds,
    accessible: false,
    actionable: false,
    focusable: false,
    focused: false,
    enabled: true,
    visible: bounds.width > 0 && bounds.height > 0,
    attributes: rootEl.name === 'hierarchy' ? { ...rootEl.attributes } : {},
    children,
  };
}
