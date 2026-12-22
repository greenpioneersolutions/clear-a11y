/**
 * Reads form fields out of parsed templates (JSX, Vue, Angular) as the input the 1.3.5 decisions
 * of engine-at take (`@clear-a11y/engine-at/input-purpose`): label, type, name, id, autocomplete,
 * the fieldset question and the language. Pure: plain AST objects in, plain data out, so it is
 * unit-tested without ESLint.
 */
import type { AutocompleteInput } from '@clear-a11y/engine-at/input-purpose';
import {
  COMPUTED,
  fromAngularElement,
  fromJsxOpeningElement,
  fromVueElement,
  type AstNode,
  type ElementInfo,
} from '../element.js';

/** A template element with its children, whatever the template syntax. */
export interface TemplateElement {
  info: ElementInfo;
  children: TemplateChild[];
  /** Start of the opening tag: 1-based line, 0-based column (ESLint's report location). */
  loc: { line: number; column: number };
  /**
   * The parser's own node: a JSXOpeningElement, a Vue VElement or an Angular element. Rules that
   * need more than literal attributes (an event handler's code, an imported image) read it.
   */
  node: AstNode;
}

/** A child: an element, literal text, or an expression whose text we can't see. */
export type TemplateChild = TemplateElement | { text: string } | { dynamic: true };

const isElement = (c: TemplateChild): c is TemplateElement => 'info' in c;

/** Keys that never lead to child nodes (or lead back up). */
const SKIP_KEYS = new Set(['parent', 'loc', 'range', 'tokens', 'comments', 'sourceSpan']);

/** Calls `visit` on every object node below `node` (not on `node` itself), depth first. */
function eachChildNode(node: AstNode, visit: (child: AstNode) => void): void {
  for (const [key, value] of Object.entries(node)) {
    if (SKIP_KEYS.has(key) || !value || typeof value !== 'object') continue;
    if (Array.isArray(value)) {
      for (const v of value) if (v && typeof v === 'object' && typeof v.type === 'string') visit(v);
    } else if (typeof (value as AstNode).type === 'string') visit(value as AstNode);
  }
}

// --- JSX ---------------------------------------------------------------------------------------

/** JSX elements anywhere below an expression (`{cond && <input />}`, `{list.map(...)}`). */
function jsxInside(node: AstNode, out: TemplateChild[]): void {
  if (node.type === 'JSXElement') {
    out.push(jsxElement(node));
    return;
  }
  if (node.type === 'JSXFragment') {
    out.push(...jsxChildren((node.children ?? []) as AstNode[]));
    return;
  }
  eachChildNode(node, (c) => jsxInside(c, out));
}

function jsxChildren(children: readonly AstNode[]): TemplateChild[] {
  const out: TemplateChild[] = [];
  for (const c of children) {
    if (c.type === 'JSXText') out.push({ text: String(c.value) });
    else if (c.type === 'JSXElement') out.push(jsxElement(c));
    else if (c.type === 'JSXFragment') out.push(...jsxChildren((c.children ?? []) as AstNode[]));
    else if (c.type === 'JSXExpressionContainer') {
      const e = c.expression as AstNode;
      if (e.type === 'JSXEmptyExpression') continue;
      if (e.type === 'Literal' && typeof e.value === 'string') out.push({ text: e.value });
      else {
        out.push({ dynamic: true });
        jsxInside(e, out);
      }
    }
  }
  return out;
}

function jsxElement(node: AstNode): TemplateElement {
  const opening = node.openingElement as AstNode;
  return {
    info: fromJsxOpeningElement(opening),
    children: jsxChildren((node.children ?? []) as AstNode[]),
    loc: { line: opening.loc?.start?.line ?? 1, column: opening.loc?.start?.column ?? 0 },
    node: opening,
  };
}

/** The outermost JSX elements of a program (each with everything nested inside it). */
export function jsxRoots(program: AstNode): TemplateElement[] {
  const out: TemplateChild[] = [];
  jsxInside(program, out);
  return out.filter(isElement);
}

// --- Vue ---------------------------------------------------------------------------------------

function vueChildren(children: readonly AstNode[]): TemplateChild[] {
  return children.flatMap((c): TemplateChild[] => {
    if (c.type === 'VElement') return [vueElement(c)];
    if (c.type === 'VText') return [{ text: String(c.value) }];
    if (c.type === 'VExpressionContainer') return [{ dynamic: true }];
    return [];
  });
}

function vueElement(node: AstNode): TemplateElement {
  return {
    info: fromVueElement(node),
    children: vueChildren((node.children ?? []) as AstNode[]),
    loc: { line: node.loc?.start?.line ?? 1, column: node.loc?.start?.column ?? 0 },
    node,
  };
}

/** The elements of a Vue SFC's `<template>` (vue-eslint-parser's `templateBody`). */
export function vueRoots(templateBody: AstNode | undefined | null): TemplateElement[] {
  return templateBody
    ? vueChildren((templateBody.children ?? []) as AstNode[]).filter(isElement)
    : [];
}

// --- Angular -----------------------------------------------------------------------------------

/** An element node of @angular-eslint/template-parser (other nodes: text, blocks, templates). */
const isAngularElement = (n: AstNode) =>
  typeof n.name === 'string' && Array.isArray(n.attributes) && Array.isArray(n.children);

function angularChildren(children: readonly AstNode[]): TemplateChild[] {
  return children.flatMap((c): TemplateChild[] => {
    if (!c || typeof c !== 'object') return [];
    if (isAngularElement(c)) return [angularElement(c)];
    if (typeof c.value === 'string' && !Array.isArray(c.children)) return [{ text: c.value }];
    // <ng-template>, *ngIf wrappers and @if/@for blocks: their children render in place.
    if (Array.isArray(c.children)) return angularChildren(c.children as AstNode[]);
    return [{ dynamic: true }];
  });
}

function angularElement(node: AstNode): TemplateElement {
  const start = (node.startSourceSpan ?? node.sourceSpan)?.start;
  return {
    info: fromAngularElement(node),
    children: angularChildren((node.children ?? []) as AstNode[]),
    loc: { line: (start?.line ?? 0) + 1, column: start?.col ?? 0 },
    node,
  };
}

/** The elements of an Angular template (`templateNodes` of @angular-eslint/template-parser). */
export function angularRoots(templateNodes: readonly AstNode[] | undefined): TemplateElement[] {
  return angularChildren(templateNodes ?? []).filter(isElement);
}

// --- Fields ------------------------------------------------------------------------------------

/** One form field read from source, with what the 1.3.5 decisions need. */
export interface SourceField {
  element: TemplateElement;
  input: AutocompleteInput;
  /** The label came from an expression we can't read (`{t('email')}`). */
  labelUnknown: boolean;
}

/** Field types whose purpose the engine reads (the same list as engine-at's page script). */
const FIELD_TYPES = new Set(['text', 'email', 'tel', 'url', 'date', 'password', 'number', 'month']);

/** A literal attribute value (either spelling), undefined when absent or computed. */
function literal(info: ElementInfo, ...names: string[]): string | undefined {
  for (const n of names) {
    const v = info.attributes[n];
    if (typeof v === 'string' && v !== COMPUTED) return v;
  }
  return undefined;
}

const has = (info: ElementInfo, ...names: string[]) => names.some((n) => n in info.attributes);
const computed = (info: ElementInfo, ...names: string[]) =>
  names.some((n) => info.attributes[n] === COMPUTED);
/** A boolean attribute that is on: present, and not the literal "false". */
const on = (info: ElementInfo, ...names: string[]) =>
  names.some((n) => {
    const v = info.attributes[n];
    return v === true || (typeof v === 'string' && v !== COMPUTED && v !== 'false');
  });

interface Text {
  text: string;
  dynamic: boolean;
}

/** The text inside an element, and whether some of it comes from expressions. */
function textOf(el: TemplateElement): Text {
  let text = '';
  let dynamic = false;
  const walk = (children: readonly TemplateChild[]) => {
    for (const c of children) {
      if ('text' in c) text += c.text;
      else if ('dynamic' in c) dynamic = true;
      else walk(c.children);
    }
  };
  walk(el.children);
  return { text: text.replace(/\s+/g, ' ').trim(), dynamic };
}

const tagOf = (el: TemplateElement) => el.info.tag;

/** The last part of a JSX name: `Form.Input` -> "Input". */
const baseName = (tag: string) => tag.slice(tag.lastIndexOf('.') + 1);

/**
 * Library components read as a field when they are the last part of a JSX name, carry a `name`,
 * `label` or `type` prop, and forward `autoComplete` to the `<input>` they render: `TextField`
 * (MUI, Polaris, React Aria, Fluent, Spectrum), `TextInput` (Mantine, Primer, Carbon, Grommet),
 * `Input` (Chakra, Ant Design, Fluent, HeroUI, shadcn/ui, Semantic UI's `Form.Input`) and `Field`
 * (Formik, which renders an `<input>` by default). Exact names only: a repo's own `EmailField`
 * may set the token inside, so it is not read.
 */
export const FIELD_COMPONENTS: ReadonlySet<string> = new Set([
  'Field',
  'Input',
  'TextField',
  'TextInput',
]);

/** Label components that render a `<label>` (shadcn/ui and Radix `Label`, MUI and Chakra `FormLabel`). */
const LABEL_COMPONENTS: ReadonlySet<string> = new Set(['Label', 'FormLabel']);

/**
 * Props that make a field component render something else than a text field (`select`, `as`,
 * `component`, `render`), or that can carry the token where source doesn't show it (MUI's
 * `inputProps`, `slotProps` and `InputProps`).
 */
const OPAQUE_COMPONENT_PROPS = [
  'as',
  'component',
  'render',
  'select',
  'inputProps',
  'InputProps',
  'slotProps',
  'htmlInputProps',
  'inputComponent',
  'InputComponent',
];

/** A JSX field component from `FIELD_COMPONENTS` that source can read like an `<input>`. */
function isComponentField(el: TemplateElement): boolean {
  const info = el.info;
  return (
    info.syntax === 'jsx' &&
    !info.isDomElement &&
    FIELD_COMPONENTS.has(baseName(info.tag)) &&
    has(info, 'name', 'label', 'type') &&
    !has(info, ...OPAQUE_COMPONENT_PROPS) &&
    // Children (options, a render function) mean it renders something we can't see.
    el.children.length === 0
  );
}

/** A `<label>`, or a JSX label component (`<Label htmlFor>`). */
const isLabel = (el: TemplateElement) =>
  tagOf(el) === 'label' ||
  (el.info.syntax === 'jsx' && !el.info.isDomElement && LABEL_COMPONENTS.has(baseName(tagOf(el))));

/** What `sourceFields` reads. */
export interface SourceFieldOptions {
  /**
   * Read JSX field components (`FIELD_COMPONENTS`) as fields. Off for React Native and Expo files,
   * where `<TextInput>` is a native view. Default true.
   */
  components?: boolean;
}

/**
 * Every field in the templates of one file that the 1.3.5 checks can judge from source: a literal
 * `<input>` (text-like type), `<select>` or `<textarea>`, or a JSX field component
 * (`FIELD_COMPONENTS`, such as `<TextField name="email" label="Email">`), with no spread props and
 * no computed `type` or `autocomplete`, that is not disabled, read-only, hidden, a custom combobox
 * or inside a search landmark. Other components are skipped: their props don't say what renders.
 */
export function sourceFields(
  roots: readonly TemplateElement[],
  options: SourceFieldOptions = {},
): SourceField[] {
  const components = options.components ?? true;
  const labelsFor = new Map<string, Text>();
  const all: Array<{ el: TemplateElement; ancestors: TemplateElement[] }> = [];
  const walk = (el: TemplateElement, ancestors: TemplateElement[]) => {
    all.push({ el, ancestors });
    if (isLabel(el)) {
      const target = literal(el.info, 'htmlFor', 'for');
      if (target && !labelsFor.has(target)) labelsFor.set(target, textOf(el));
    }
    for (const c of el.children) if (isElement(c)) walk(c, [...ancestors, el]);
  };
  for (const r of roots) walk(r, []);

  const isComponent = (el: TemplateElement) => components && isComponentField(el);
  const isPassword = (el: TemplateElement) =>
    (tagOf(el) === 'input' || isComponent(el)) &&
    literal(el.info, 'type')?.toLowerCase() === 'password';
  const passwordsIn = (scope: TemplateElement | undefined) =>
    scope
      ? all.filter(({ el, ancestors }) => isPassword(el) && ancestors.includes(scope)).length
      : all.filter(({ el }) => isPassword(el)).length;

  const out: SourceField[] = [];
  for (const { el, ancestors } of all) {
    const tag = tagOf(el);
    const component = isComponent(el);
    if (!component && tag !== 'input' && tag !== 'select' && tag !== 'textarea') continue;
    const info = el.info;
    if (info.hasSpread) continue;
    if (computed(info, 'type', 'autoComplete', 'autocomplete')) continue;
    // A component field is an <input> of its `type`, or a <textarea> when it is `multiline` (MUI,
    // Polaris).
    const type =
      component && on(info, 'multiline')
        ? 'textarea'
        : tag === 'input' || component
          ? (literal(info, 'type') ?? 'text').toLowerCase()
          : tag;
    if ((tag === 'input' || component) && type !== 'textarea' && !FIELD_TYPES.has(type)) continue;
    if (on(info, 'disabled', 'readOnly', 'readonly', 'hidden', 'isDisabled', 'isReadOnly'))
      continue;
    if (literal(info, 'role') === 'combobox' || has(info, 'aria-autocomplete')) continue;
    const up = [...ancestors].reverse();
    if (
      up.some(
        (a) =>
          tagOf(a) === 'search' ||
          literal(a.info, 'role') === 'search' ||
          literal(a.info, 'aria-hidden') === 'true' ||
          on(a.info, 'inert', 'hidden'),
      )
    )
      continue;
    const form = up.find((a) => tagOf(a) === 'form');
    if (form && computed(form.info, 'autoComplete', 'autocomplete')) continue;

    // The label, in the engine's order: <label>, aria-label, placeholder, title. A component's
    // `label` prop (`labelText` in Carbon) renders as its <label>, so it comes right after.
    const wrapping = up.find(isLabel);
    const id = literal(info, 'id') ?? '';
    const fromLabel = (wrapping ? textOf(wrapping) : undefined) ??
      (id ? labelsFor.get(id) : undefined) ?? { text: '', dynamic: false };
    const ownLabel = component ? literal(info, 'label', 'labelText') : undefined;
    // `label={t('email')}` is the label people see: a placeholder doesn't stand in for it.
    const ownLabelUnknown =
      component && !fromLabel.text && !ownLabel && computed(info, 'label', 'labelText');
    const label = ownLabelUnknown
      ? ''
      : fromLabel.text ||
        ownLabel ||
        literal(info, 'aria-label') ||
        literal(info, 'placeholder') ||
        literal(info, 'title') ||
        '';
    const labelUnknown =
      ownLabelUnknown ||
      (!label &&
        (fromLabel.dynamic ||
          has(info, 'aria-labelledby') ||
          computed(info, 'aria-label', 'placeholder', 'title')));

    const fieldset = up.find((a) => tagOf(a) === 'fieldset' || literal(a.info, 'role') === 'group');
    const legend = fieldset?.children.find(
      (c): c is TemplateElement => isElement(c) && tagOf(c) === 'legend',
    );
    const group = legend
      ? textOf(legend).text
      : fieldset
        ? (literal(fieldset.info, 'aria-label') ?? '')
        : '';
    const lang = up.map((a) => literal(a.info, 'lang')).find((l) => l !== undefined);
    const options =
      tag === 'select'
        ? el.children
            .filter((c): c is TemplateElement => isElement(c) && tagOf(c) === 'option')
            .map((o) => textOf(o).text)
            .slice(0, 30)
        : undefined;
    const autocomplete =
      literal(info, 'autoComplete', 'autocomplete') ??
      (form ? literal(form.info, 'autoComplete', 'autocomplete') : undefined) ??
      null;

    out.push({
      element: el,
      labelUnknown,
      input: {
        type,
        label: label.replace(/\s+/g, ' ').trim(),
        name: literal(info, 'name') ?? '',
        id,
        autocomplete,
        ...(group ? { group } : {}),
        ...(lang ? { lang } : {}),
        ...(options ? { options } : {}),
        passwordFields: type === 'password' ? passwordsIn(form) : 0,
      },
    });
  }
  return out;
}
