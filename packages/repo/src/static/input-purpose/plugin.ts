import type { ESLint, Rule, SourceCode } from 'eslint';
import {
  detectAutocompleteMissing,
  detectWrongPurpose,
  missingTokenTier,
} from '@clear-a11y/engine-at/input-purpose';
import type { AstNode } from '../element.js';
import { angularRoots, jsxRoots, sourceFields, vueRoots, type SourceField } from './fields.js';

/**
 * A small in-repo ESLint plugin for WCAG 1.3.5 Identify Input Purpose. It reads `<input>`,
 * `<select>` and `<textarea>` in JSX, Vue and Angular templates and decides with the same pure
 * functions as engine-at's runtime check (`@clear-a11y/engine-at/input-purpose`): what the field
 * asks for, from its label, fieldset, type and name, and whether its autocomplete token says so.
 * Rule ids are `input-purpose/<rule>`; findings use `repo/input-purpose/<rule>`.
 */

type Kind = 'missing' | 'off' | 'wrong';

interface Hit {
  kind: Kind;
  field: SourceField;
  expected: string;
  found?: string;
}

/** The 1.3.5 hits of one file, computed once and shared by the three rules. */
const cache = new WeakMap<SourceCode, Hit[]>();

function hitsOf(sourceCode: SourceCode): Hit[] {
  const cached = cache.get(sourceCode);
  if (cached) return cached;
  const ast = sourceCode.ast as unknown as AstNode;
  const roots = [
    ...jsxRoots(ast),
    ...vueRoots(ast.templateBody as AstNode | undefined),
    ...angularRoots(ast.templateNodes as AstNode[] | undefined),
  ];
  const hits: Hit[] = [];
  for (const field of sourceFields(roots)) {
    // A label we can't read (`{t('email')}`) may say the field is about someone else ("Friend's
    // email"); the runtime check reads the rendered label instead.
    if (field.labelUnknown) continue;
    const wrong = detectWrongPurpose(field.input);
    if (wrong) {
      // From source we report only what the label says; a guess from type or name alone is a
      // question the runtime check asks with the rendered page in front of it.
      if (wrong.tier === 'likely')
        hits.push({ kind: 'wrong', field, expected: wrong.expected, found: wrong.found });
      continue;
    }
    const token = detectAutocompleteMissing(field.input);
    if (!token) continue;
    hits.push({
      kind: missingTokenTier(field.input.autocomplete) === 'needs-review' ? 'off' : 'missing',
      field,
      expected: token,
    });
  }
  cache.set(sourceCode, hits);
  return hits;
}

/** "autoComplete" in JSX, "autocomplete" in HTML templates. */
const attrName = (hit: Hit) =>
  hit.field.element.info.syntax === 'jsx' ? 'autoComplete' : 'autocomplete';

function ruleFor(kind: Kind, description: string, message: string): Rule.RuleModule {
  return {
    meta: { type: 'problem', docs: { description }, schema: [], messages: { [kind]: message } },
    create(context) {
      return {
        'Program:exit'() {
          for (const hit of hitsOf(context.sourceCode)) {
            if (hit.kind !== kind) continue;
            context.report({
              loc: hit.field.element.loc,
              messageId: kind,
              data: {
                attr: attrName(hit),
                expected: hit.expected,
                found: hit.found ?? '',
                value: hit.field.input.autocomplete ?? '',
              },
            });
          }
        },
      };
    },
  };
}

/**
 * The lint messages end with `Expected token: "<token>".` so the rule map can put the exact
 * attribute into the finding's fix (`expectedToken`).
 */
const autocompleteMissing = ruleFor(
  'missing',
  "Fields that ask for the user's own personal data must have an autocomplete token (WCAG 1.3.5).",
  'This field asks for the user\'s {{expected}} but has no {{attr}} token naming its purpose. Expected token: "{{expected}}".',
);

const autocompleteOff = ruleFor(
  'off',
  'Personal-data fields with autocomplete="off" are asked about (WCAG 1.3.5).',
  'This field seems to ask for the user\'s own {{expected}} but sets {{attr}}="off". Expected token: "{{expected}}".',
);

const autocompleteWrongPurpose = ruleFor(
  'wrong',
  "An autocomplete token must name the purpose the field's label asks for (WCAG 1.3.5, F107).",
  'This field\'s label asks for {{expected}} but {{attr}}="{{value}}" names {{found}}. Expected token: "{{expected}}".',
);

/** The plugin, registered under the `input-purpose` prefix in our fixed lint config. */
export const inputPurposePlugin: ESLint.Plugin = {
  meta: { name: 'clear-a11y-input-purpose' },
  rules: {
    'autocomplete-missing': autocompleteMissing,
    'autocomplete-off': autocompleteOff,
    'autocomplete-wrong-purpose': autocompleteWrongPurpose,
  },
};

/**
 * The token a lint message from this plugin expects (`Expected token: "email".`), if any. Bounded
 * and with one character class, so it stays linear on any input.
 */
export function expectedToken(lintMessage: string): string | undefined {
  return /Expected token: "([a-z0-9 -]{1,80})"/.exec(lintMessage)?.[1];
}
