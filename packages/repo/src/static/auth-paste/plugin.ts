import type { ESLint, Rule } from 'eslint';
import type { AstNode } from '../element.js';
import { indexFunctions, type FunctionIndex } from '../context-change/handlers.js';
import { jsxRoots, vueRoots, type TemplateElement } from '../input-purpose/fields.js';
import {
  blockedPaste,
  pasteBindings,
  secretField,
  type PasteBlock,
  type SecretField,
} from './analysis.js';

/**
 * A small in-repo ESLint plugin for paste blocked on password and one-time-code fields (WCAG
 * 3.3.8, failure F109, #232 item 4), the source counterpart of the runtime rule
 * `at/auth-paste-blocked`. It reads the paste handlers of JSX and Vue template fields and follows
 * them into the file's own functions. A handler passed in from outside (`onPaste={props.onPaste}`)
 * or imported from another module can't be read and is skipped. Angular templates are not read:
 * their handlers live in the component class, in another file. The rule id is
 * `auth-paste/paste-blocked`; findings use `repo/auth-paste/paste-blocked`.
 */

export interface PasteBlockedHit {
  element: TemplateElement;
  field: SecretField;
  event: string;
  block: PasteBlock;
}

const isElement = (c: TemplateElement['children'][number]): c is TemplateElement => 'info' in c;

function* allElements(roots: readonly TemplateElement[]): Generator<TemplateElement> {
  for (const el of roots) {
    yield el;
    yield* allElements(el.children.filter(isElement));
  }
}

/** The password and code fields of one file whose paste handler cancels the paste. */
export function pasteBlockedHits(ast: AstNode): PasteBlockedHit[] {
  const roots = [...jsxRoots(ast), ...vueRoots(ast.templateBody as AstNode | undefined)];
  let index: FunctionIndex | undefined;
  const hits: PasteBlockedHit[] = [];
  for (const el of allElements(roots)) {
    const bindings = pasteBindings(el.node, el.info.syntax);
    if (!bindings.length) continue;
    const field = secretField(el.info, el.node);
    if (!field) continue;
    for (const binding of bindings) {
      index ??= indexFunctions(ast);
      const block = blockedPaste(binding, index);
      if (block) {
        hits.push({ element: el, field, event: binding.event, block });
        break;
      }
    }
  }
  return hits;
}

const FIELD_TEXT: Record<SecretField, string> = {
  password: 'password field',
  'one-time-code': 'one-time code field',
};

/**
 * The lint message ends with ``Field: <kind>, handler: `<code>` at line <n>.`` so the rule map can
 * put the field and the code that cancels the paste into the finding's evidence
 * (`authPasteParts`).
 */
export function authPasteMessage(field: SecretField, event: string, block: PasteBlock): string {
  const where = block.line ? ` at line ${block.line}` : '';
  return `This ${FIELD_TEXT[field]} cancels paste: its ${event} handler stops pasted text from reaching the field. Field: ${field}, handler: \`${block.code}\`${where}.`;
}

const pasteBlocked: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Password and one-time code fields must accept paste, so people can use a password manager or copy a code (WCAG 3.3.8).',
    },
    schema: [],
  },
  create(context) {
    return {
      'Program:exit'() {
        const ast = context.sourceCode.ast as unknown as AstNode;
        for (const hit of pasteBlockedHits(ast))
          context.report({
            loc: hit.element.loc,
            message: authPasteMessage(hit.field, hit.event, hit.block),
          });
      },
    };
  },
};

/** The plugin, registered under the `auth-paste` prefix in our fixed lint config. */
export const authPastePlugin: ESLint.Plugin = {
  meta: { name: 'clear-a11y-auth-paste' },
  rules: { 'paste-blocked': pasteBlocked },
};

/**
 * The field kind, the code that cancels the paste and its line, from a lint message of this plugin
 * (``Field: password, handler: `e.preventDefault()` at line 12.``). Bounded, with one character
 * class per part, none of which overlaps the text after it, so it stays linear on any input.
 */
export function authPasteParts(lintMessage: string): {
  field?: SecretField;
  handler?: string;
  handlerLine?: number;
} {
  const m =
    /Field: (password|one-time-code), handler: `([^`\n]{1,80})`(?: at line (\d{1,7}))?/.exec(
      lintMessage,
    );
  if (!m) return {};
  const line = Number(m[3]);
  return {
    field: m[1] as SecretField,
    handler: m[2],
    ...(line > 0 ? { handlerLine: line } : {}),
  };
}
