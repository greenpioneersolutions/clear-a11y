import type { ESLint, Rule } from 'eslint';
import { COMPUTED, type AstNode } from '../element.js';
import { jsxRoots, vueRoots, type TemplateElement } from '../input-purpose/fields.js';
import {
  handlerActions,
  indexFunctions,
  type ContextChangeAction,
  type ContextChangeKind,
  type FunctionIndex,
  type ImportResolver,
} from './handlers.js';
import { createImportResolver } from './imports.js';

/**
 * A small in-repo ESLint plugin for changes of context in source (WCAG 3.2.1 and 3.2.2, #231
 * section 5). It reads the event handlers of JSX and Vue templates and follows them into the
 * file's own functions:
 * - `on-input`: a `<select>`, checkbox or radio button whose change handler loads another page,
 *   opens a window or submits a form (the "jump menu", F36 and F37);
 * - `on-focus`: any element whose focus handler does one of those (F52-like popups on focus).
 * A handler passed in from outside (`onChange={props.onChange}`) can't be read and is skipped.
 * Rule ids are `context-change/<rule>`; findings use `repo/context-change/<rule>`. Angular
 * templates get the same two rules from a repo-wide pass (`angular.ts`), since their handlers live
 * in the component class, in another file.
 */

type Which = 'on-input' | 'on-focus';

interface Hit {
  rule: Which;
  element: TemplateElement;
  what: string;
  event: string;
  action: ContextChangeAction;
}

/** JSX props and Vue `v-on` events that fire when a control's value changes. */
const INPUT_EVENTS = { jsx: ['onChange', 'onInput'], vue: ['change', 'input'] };
/** JSX props and Vue `v-on` events that fire when an element receives focus. */
const FOCUS_EVENTS = { jsx: ['onFocus', 'onFocusCapture'], vue: ['focus', 'focusin'] };

/** A literal attribute value, or undefined when absent or computed. */
function literal(el: TemplateElement, name: string): string | undefined {
  const v = el.info.attributes[name];
  return typeof v === 'string' && v !== COMPUTED ? v : undefined;
}

/** What a value-changing control is, for the message; undefined for other elements. */
function controlKind(el: TemplateElement): string | undefined {
  if (!el.info.isDomElement) return undefined;
  if (el.info.tag === 'select') return 'select';
  if (el.info.tag !== 'input') return undefined;
  const type = literal(el, 'type')?.toLowerCase();
  if (type === 'checkbox') return 'checkbox';
  if (type === 'radio') return 'radio button';
  return undefined;
}

/** The handler code bound to one of `events` on an element, with the event's name as written. */
function handlersOf(
  el: TemplateElement,
  events: { jsx: string[]; vue: string[] },
): Array<{ event: string; code: AstNode }> {
  const out: Array<{ event: string; code: AstNode }> = [];
  const node = el.node;
  if (el.info.syntax === 'jsx') {
    for (const attr of (node.attributes ?? []) as AstNode[]) {
      if (attr.type !== 'JSXAttribute' || attr.name?.type !== 'JSXIdentifier') continue;
      const name = String(attr.name.name);
      const value = attr.value as AstNode | null;
      if (!events.jsx.includes(name) || value?.type !== 'JSXExpressionContainer') continue;
      const code = value.expression as AstNode;
      if (code.type !== 'JSXEmptyExpression') out.push({ event: name, code });
    }
  } else if (el.info.syntax === 'vue') {
    for (const attr of (node.startTag?.attributes ?? []) as AstNode[]) {
      if (!attr.directive || attr.key?.name?.name !== 'on') continue;
      const arg = attr.key.argument as AstNode | null;
      const name = arg?.type === 'VIdentifier' ? String(arg.rawName ?? arg.name) : '';
      const code = attr.value?.expression as AstNode | null | undefined;
      if (events.vue.includes(name) && code) out.push({ event: `@${name}`, code });
    }
  }
  return out;
}

const isElement = (c: TemplateElement['children'][number]): c is TemplateElement => 'info' in c;

function* allElements(roots: readonly TemplateElement[]): Generator<TemplateElement> {
  for (const el of roots) {
    yield el;
    yield* allElements(el.children.filter(isElement));
  }
}

/** The hits of one file, computed once and shared by the two rules. */
const cache = new WeakMap<object, Hit[]>();

/**
 * `root` is the repo root (the linter's cwd) and `filename` the linted file's path, for following
 * handlers into the repo's own modules.
 */
function hitsOf(ast: AstNode, root: string, filename: string): Hit[] {
  const cached = cache.get(ast);
  if (cached) return cached;
  const roots = [...jsxRoots(ast), ...vueRoots(ast.templateBody as AstNode | undefined)];
  let index: FunctionIndex | undefined;
  let imports: ImportResolver | undefined | null;
  const hits: Hit[] = [];
  for (const el of allElements(roots)) {
    const control = controlKind(el);
    const checks: Array<[Which, typeof INPUT_EVENTS, string]> = [
      ['on-focus', FOCUS_EVENTS, control ?? `<${el.info.tag}>`],
    ];
    if (control) checks.unshift(['on-input', INPUT_EVENTS, control]);
    for (const [rule, events, what] of checks) {
      for (const { event, code } of handlersOf(el, events)) {
        index ??= indexFunctions(ast);
        if (imports === undefined) imports = createImportResolver(root, filename, ast) ?? null;
        const action = handlerActions(code, index, imports ?? undefined)[0];
        if (action) {
          hits.push({ rule, element: el, what, event, action });
          break;
        }
      }
    }
  }
  cache.set(ast, hits);
  return hits;
}

const DOES: Record<ContextChangeKind, string> = {
  navigation: 'loads another page',
  'new-window': 'opens a new window',
  submit: 'submits the form',
};

/**
 * The lint messages end with ``Change: <kind>, `<code>`.`` so the rule map can put the change and
 * the code that starts it into the finding's evidence (`contextChangeParts`). When the handler's
 * line is known, `at` adds where the code is: ``at line 12`` (in the reported file) or
 * ``at src/app/picker.component.ts:12`` (another file: an Angular `templateUrl`'s component class,
 * or a module the handler was imported from).
 */
export function contextChangeMessage(
  rule: 'on-input' | 'on-focus',
  what: string,
  event: string,
  action: ContextChangeAction,
  at?: { file?: string; line: number },
): string {
  const subject = rule === 'on-input' ? `Changing this ${what}` : `Focusing this ${what}`;
  const where = at ? ` at ${at.file ? `${at.file}:${at.line}` : `line ${at.line}`}` : '';
  return `${subject} runs ${event} code that ${DOES[action.kind]}. Change: ${action.kind}, \`${action.code}\`${where}.`;
}

// The handler is in the same file as the template (JSX, or a Vue file's script), or in a module
// it imports (`file`).
const messageOf = (hit: Hit) =>
  contextChangeMessage(
    hit.rule,
    hit.what,
    hit.event,
    hit.action,
    hit.action.line
      ? { ...(hit.action.file ? { file: hit.action.file } : {}), line: hit.action.line }
      : undefined,
  );

function ruleFor(which: Which, description: string): Rule.RuleModule {
  return {
    meta: { type: 'problem', docs: { description }, schema: [] },
    create(context) {
      return {
        'Program:exit'() {
          const ast = context.sourceCode.ast as unknown as AstNode;
          for (const hit of hitsOf(ast, context.cwd, context.filename)) {
            if (hit.rule !== which) continue;
            context.report({ loc: hit.element.loc, message: messageOf(hit) });
          }
        },
      };
    },
  };
}

/** The plugin, registered under the `context-change` prefix in our fixed lint config. */
export const contextChangePlugin: ESLint.Plugin = {
  meta: { name: 'clear-a11y-context-change' },
  rules: {
    'on-input': ruleFor(
      'on-input',
      'Changing a select, checkbox or radio button must not load a page, open a window or submit a form unless people are told first (WCAG 3.2.2).',
    ),
    'on-focus': ruleFor(
      'on-focus',
      'Focusing an element must not load a page, open a window or submit a form (WCAG 3.2.1).',
    ),
  },
};

/**
 * The change, the code and, when the message names it, where the handler code is, from a lint
 * message of this plugin (``Change: navigation, `router.push()` at line 12.``). Bounded and with
 * one character class each, none of which overlaps the text after it, so it stays linear on any
 * input. `handlerFile` is only set when the code is in another file than the finding.
 */
export function contextChangeParts(lintMessage: string): {
  kind?: ContextChangeKind;
  code?: string;
  handlerFile?: string;
  handlerLine?: number;
} {
  const m =
    /Change: (navigation|new-window|submit), `([^`\n]{1,80})`(?: at (?:line (\d{1,7})|([^\s`:]{1,300}):(\d{1,7})))?/.exec(
      lintMessage,
    );
  if (!m) return {};
  const line = Number(m[3] ?? m[5]);
  return {
    kind: m[1] as ContextChangeKind,
    code: m[2],
    ...(m[4] ? { handlerFile: m[4] } : {}),
    ...(line > 0 ? { handlerLine: line } : {}),
  };
}
