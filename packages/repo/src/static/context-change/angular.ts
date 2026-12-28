import { posix } from 'node:path';
import type { RepoConfig } from '../../config.js';
import type { RepoDetection } from '../../detect/detect-repo.js';
import { listSourceFiles } from '../../detect/files.js';
import { COMPUTED, type AstNode, type ElementInfo } from '../element.js';
import type { LintMessage } from '../lint.js';
import { readSmall } from '../page-language/templates.js';
import { calleeName, parseSource, propertyValue, stringValue, walk } from '../page-title/ast.js';
import {
  handlerActions,
  indexFunctions,
  type ContextChangeAction,
  type FunctionIndex,
  type ImportResolver,
} from './handlers.js';
import { createImportResolver } from './imports.js';
import { contextChangeMessage } from './plugin.js';

/**
 * Changes of context in Angular templates (WCAG 3.2.2 and 3.2.1, #231 section 5): the
 * `context-change/on-input` and `context-change/on-focus` rules for `(change)`, `(input)`,
 * `(ngModelChange)`, `(selectionChange)` and `(focus)` bindings. An Angular handler is a call into
 * the component class, in another file than the template, so this is a repo-wide pass rather than
 * a lint rule: it reads each `@Component`'s class with typescript-eslint, finds its template
 * (`templateUrl` or an inline `template`), scans the template's start tags by hand and follows each
 * handler into the class's methods with the same code as the JSX and Vue rules (`handlers.ts`).
 *
 * It needs no Angular packages, so it runs whether or not the repo's own @angular-eslint is
 * trusted. Reads files as text; never runs repo code.
 */

/** Longest start tag read; anything longer is generated or broken. */
const MAX_TAG = 8_000;

/** One start tag of an Angular template, with its attributes as written. */
export interface TemplateTag {
  /** Tag name as written: `select`, `mat-select`. */
  name: string;
  /** Offset of `<` in the template. */
  offset: number;
  attributes: Array<{ name: string; value: string | true }>;
  /** The start tag's source, whitespace collapsed and cut to 200 characters. */
  snippet: string;
}

export const isSpace = (c: string) =>
  c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';
export const isTagChar = (c: string) =>
  (c >= 'a' && c <= 'z') ||
  (c >= 'A' && c <= 'Z') ||
  (c >= '0' && c <= '9') ||
  c === '-' ||
  c === ':';

/**
 * Parses the attributes of the start tag whose name ends at `from`; stops at `>` or `MAX_TAG`.
 * `end` is just past the `>` (or the limit). Also read by input-purpose's inline-template pass.
 */
export function readAttributes(
  html: string,
  from: number,
): { attributes: TemplateTag['attributes']; end: number } {
  const attributes: TemplateTag['attributes'] = [];
  const limit = Math.min(html.length, from + MAX_TAG);
  let p = from;
  while (p < limit) {
    const c = html.charAt(p);
    if (c === '>') return { attributes, end: p + 1 };
    if (isSpace(c) || c === '/') {
      p++;
      continue;
    }
    let q = p;
    while (q < limit && !isSpace(html.charAt(q)) && !'=>'.includes(html.charAt(q))) {
      // A `/` ends the name only when it closes the tag (`<input />`).
      if (html.charAt(q) === '/' && html.charAt(q + 1) === '>') break;
      q++;
    }
    const name = html.slice(p, q);
    p = q;
    while (p < limit && isSpace(html.charAt(p))) p++;
    if (html.charAt(p) !== '=') {
      if (name) attributes.push({ name, value: true });
      else p++;
      continue;
    }
    p++;
    while (p < limit && isSpace(html.charAt(p))) p++;
    const quote = html.charAt(p);
    let value: string;
    if (quote === '"' || quote === "'") {
      const close = html.indexOf(quote, p + 1);
      const stop = close < 0 || close > limit ? limit : close;
      value = html.slice(p + 1, stop);
      p = stop + 1;
    } else {
      let r = p;
      while (r < limit && !isSpace(html.charAt(r)) && html.charAt(r) !== '>') r++;
      value = html.slice(p, r);
      p = r;
    }
    attributes.push({ name, value });
  }
  return { attributes, end: limit };
}

/** Pure: every start tag of an Angular template, in order. Comments and end tags are skipped. */
export function templateTags(html: string): TemplateTag[] {
  const out: TemplateTag[] = [];
  let i = html.indexOf('<');
  while (i >= 0 && i < html.length) {
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      if (end < 0) break;
      i = html.indexOf('<', end + 3);
      continue;
    }
    const first = html.charAt(i + 1);
    if (!((first >= 'a' && first <= 'z') || (first >= 'A' && first <= 'Z'))) {
      i = html.indexOf('<', i + 1);
      continue;
    }
    let q = i + 1;
    while (q < html.length && q - i < 200 && isTagChar(html.charAt(q))) q++;
    const name = html.slice(i + 1, q);
    const { attributes, end } = readAttributes(html, q);
    const raw = html.slice(i, Math.min(end, i + 400));
    const collapsed = raw.split(/\s+/).join(' ').trim();
    out.push({
      name,
      offset: i,
      attributes,
      snippet: collapsed.length > 200 ? `${collapsed.slice(0, 199)}…` : collapsed,
    });
    i = html.indexOf('<', Math.max(end, i + 1));
  }
  return out;
}

/** `(change)` -> "change", `on-focus` -> "focus"; undefined for anything that isn't an event. */
export function eventName(attribute: string): string | undefined {
  if (attribute.startsWith('(') && attribute.endsWith(')') && attribute.length > 2)
    return attribute.slice(1, -1);
  if (attribute.startsWith('on-') && attribute.length > 3) return attribute.slice(3);
  return undefined;
}

/** The value-changing control a tag is, and the events that fire when its value changes. */
function controlOf(tag: TemplateTag): { what: string; events: string[] } | undefined {
  const name = tag.name.toLowerCase();
  const type = tag.attributes.find((a) => a.name.toLowerCase() === 'type')?.value;
  const dom = ['change', 'input', 'ngModelChange'];
  if (name === 'select') return { what: 'select', events: dom };
  if (name === 'input' && typeof type === 'string') {
    if (type.toLowerCase() === 'checkbox') return { what: 'checkbox', events: dom };
    if (type.toLowerCase() === 'radio') return { what: 'radio button', events: dom };
  }
  // Angular Material controls.
  if (name === 'mat-select')
    return { what: 'select', events: ['selectionChange', 'valueChange', 'ngModelChange'] };
  if (name === 'mat-checkbox') return { what: 'checkbox', events: ['change', 'ngModelChange'] };
  if (name === 'mat-radio-group' || name === 'mat-radio-button')
    return { what: 'radio button', events: ['change', 'ngModelChange'] };
  return undefined;
}

const FOCUS_EVENTS = ['focus', 'focusin'];

/** The parsed statements of an event binding (`go($event.target.value); x = 1`), or undefined. */
function parseHandler(code: string): AstNode | undefined {
  if (!code.trim() || code.length > 2_000) return undefined;
  return parseSource('handler.ts', code);
}

function elementOf(tag: TemplateTag): ElementInfo {
  const attributes: ElementInfo['attributes'] = {};
  for (const a of tag.attributes) {
    const n = a.name;
    if (n.startsWith('[') || n.startsWith('bind-')) attributes[n] = COMPUTED;
    else if (eventName(n) !== undefined) attributes[n] = true;
    else attributes[n] = a.value;
  }
  return {
    tag: tag.name,
    attributes,
    hasSpread: false,
    isDomElement: /^[a-z][a-z0-9]*$/.test(tag.name),
    syntax: 'angular',
  };
}

/** 1-based line and column of `offset` in `text`. */
function positionIn(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let start = 0;
  for (let i = 0; i < offset && i < text.length; i++)
    if (text.charCodeAt(i) === 10) {
      line++;
      start = i + 1;
    }
  return { line, column: offset - start + 1 };
}

/**
 * Where a handler's code is, for the message: only for code in a class method, or in a module the
 * class imports it from (the line of a template expression is relative to the expression, not to
 * any file).
 */
function handlerAt(
  action: ContextChangeAction,
  file: string,
  componentFile: string | undefined,
): { file?: string; line: number } | undefined {
  if (!action.followed || !action.line) return undefined;
  if (action.file)
    return action.file === file ? { line: action.line } : { file: action.file, line: action.line };
  if (!componentFile) return undefined;
  return componentFile === file
    ? { line: action.line }
    : { file: componentFile, line: action.line };
}

/**
 * Pure: the context-change messages of one Angular template. `index` holds the component class's
 * methods; `file` is where findings are reported, and `at` where the template starts in it (line
 * and column, 1-based) for an inline template. `componentFile` is the file `index` was read from:
 * when given, a message whose code is in a class method names that method's line (`at line 12`,
 * or `at src/app/x.component.ts:12` for a `templateUrl`), so a runtime finding on the same element
 * can point at it. `imports` follows class methods into functions the component file imports from
 * the repo's own modules (`imports.ts`).
 */
export function analyzeAngularTemplate(
  html: string,
  index: FunctionIndex,
  file: string,
  at: { line: number; column: number } = { line: 1, column: 1 },
  componentFile?: string,
  imports?: ImportResolver,
): LintMessage[] {
  const out: LintMessage[] = [];
  for (const tag of templateTags(html)) {
    const control = controlOf(tag);
    const checks: Array<['on-input' | 'on-focus', string[], string]> = [
      ['on-focus', FOCUS_EVENTS, control?.what ?? `<${tag.name}>`],
    ];
    if (control) checks.unshift(['on-input', control.events, control.what]);
    for (const [rule, events, what] of checks) {
      for (const attr of tag.attributes) {
        const event = eventName(attr.name);
        if (!event || !events.includes(event) || typeof attr.value !== 'string') continue;
        const handler = parseHandler(attr.value);
        const action = handler ? handlerActions(handler, index, imports, 1)[0] : undefined;
        if (!action) continue;
        const pos = positionIn(html, tag.offset);
        out.push({
          file,
          lintRuleId: `context-change/${rule}`,
          line: at.line + pos.line - 1,
          column: pos.line === 1 ? at.column + pos.column - 1 : pos.column,
          message: contextChangeMessage(
            rule,
            what,
            attr.name,
            action,
            handlerAt(action, file, componentFile),
          ),
          element: elementOf(tag),
          snippet: tag.snippet,
        });
        break;
      }
    }
  }
  return out;
}

/** A component's template: inline (with where it starts in the file) or the `templateUrl` path. */
export interface ComponentTemplate {
  inline?: { html: string; line: number; column: number };
  url?: string;
}

/** Pure: the templates of the `@Component` classes in a parsed module. */
export function componentTemplates(program: AstNode, code: string): ComponentTemplate[] {
  const out: ComponentTemplate[] = [];
  walk(program, (n) => {
    if (n.type !== 'Decorator') return true;
    const call = n.expression as AstNode | undefined;
    if (call?.type !== 'CallExpression' || calleeName(call) !== 'Component') return false;
    const options = (call.arguments as AstNode[] | undefined)?.[0];
    if (options?.type !== 'ObjectExpression') return false;
    const url = stringValue(propertyValue(options, 'templateUrl'));
    const template = propertyValue(options, 'template');
    if (url !== undefined) out.push({ url });
    else if (template && (template.type === 'Literal' || template.type === 'TemplateLiteral')) {
      // Read the template from the source as written, so lines and columns match the file.
      const [s, e] = (template.range ?? [0, 0]) as [number, number];
      const start = template.loc?.start as { line: number; column: number } | undefined;
      out.push({
        inline: {
          html: code.slice(s + 1, e - 1),
          line: start?.line ?? 1,
          column: (start?.column ?? 0) + 2,
        },
      });
    }
    return false;
  });
  return out;
}

/** One `@Component` file: its source, its parsed module and its templates. */
export interface AngularComponentFile {
  file: string;
  code: string;
  program: AstNode;
  templates: ComponentTemplate[];
}

/**
 * Lists `.ts` files in the source folders (with the lint layer's excludes and limits) and calls
 * `visit` for each that declares an `@Component` with a template. Shared by the repo-wide Angular
 * passes (context changes here, input purpose in inline templates). Reads files as text.
 */
export async function forEachAngularComponent(
  root: string,
  detection: RepoDetection,
  config: RepoConfig,
  visit: (component: AngularComponentFile) => Promise<void> | void,
): Promise<void> {
  if (!detection.frameworks.includes('angular')) return;
  const listed = await listSourceFiles(root, config.include ?? detection.sourceDirs, {
    extensions: ['ts'],
    exclude: config.exclude,
    maxFiles: config.maxFiles,
    maxFileBytes: config.maxFileBytes,
  });
  for (const file of listed.files) {
    if (file.endsWith('.spec.ts') || file.endsWith('.d.ts')) continue;
    const code = await readSmall(root, file, config.maxFileBytes);
    if (!code || !code.includes('@Component')) continue;
    const program = parseSource(file, code);
    if (!program) continue;
    const templates = componentTemplates(program, code);
    if (templates.length) await visit({ file, code, program, templates });
  }
}

export interface AngularContextChangeResult {
  messages: LintMessage[];
  /** Templates read (component files with an inline template, and `templateUrl` files). */
  files: string[];
}

/**
 * Runs the pass on a repo on disk: lists `.ts` files in the source folders (with the lint layer's
 * excludes and limits), reads those that declare an `@Component`, and their `templateUrl`
 * templates. Reports only inside `repo.include` when it is set.
 */
export async function checkAngularContextChanges(
  root: string,
  detection: RepoDetection,
  config: RepoConfig,
): Promise<AngularContextChangeResult> {
  const result: AngularContextChangeResult = { messages: [], files: [] };
  await forEachAngularComponent(root, detection, config, async ({ file, program, templates }) => {
    const index = indexFunctions(program);
    const imports = createImportResolver(root, file, program, {
      maxBytes: config.maxFileBytes,
    });
    for (const t of templates) {
      if (t.inline) {
        result.files.push(file);
        result.messages.push(
          ...analyzeAngularTemplate(
            t.inline.html,
            index,
            file,
            { line: t.inline.line, column: t.inline.column },
            file,
            imports,
          ),
        );
      } else if (t.url) {
        const target = posix.normalize(posix.join(posix.dirname(file), t.url));
        if (target.startsWith('..')) continue;
        const html = await readSmall(root, target, config.maxFileBytes);
        if (html === undefined) continue;
        result.files.push(target);
        result.messages.push(
          ...analyzeAngularTemplate(html, index, target, undefined, file, imports),
        );
      }
    }
  });
  result.files = [...new Set(result.files)].sort();
  return result;
}
