import type { ESLint, Rule, SourceCode } from 'eslint';
import {
  detectAutocompleteMissing,
  detectWrongPurpose,
  missingTokenTier,
} from '@clear-a11y/engine-at/input-purpose';
import type { AstNode } from '../element.js';
import {
  angularRoots,
  jsxRoots,
  sourceFields,
  vueRoots,
  type SourceField,
  type SourceFieldOptions,
  type TemplateElement,
} from './fields.js';

/**
 * A small in-repo ESLint plugin for WCAG 1.3.5 Identify Input Purpose. It reads `<input>`,
 * `<select>` and `<textarea>` in JSX, Vue and Angular templates, and library field components in
 * JSX (`<TextField>`, `<Input>`; see `FIELD_COMPONENTS`), and decides with the same pure functions
 * as engine-at's runtime check (`@clear-a11y/engine-at/input-purpose`): what the field asks for,
 * from its label, fieldset, type and name, and whether its autocomplete token says so. Rule ids
 * are `input-purpose/<rule>`; findings use `repo/input-purpose/<rule>`. Inline Angular templates
 * (in `.ts` files) are read by a repo-wide pass with the same hits (`angular-inline.ts`).
 */

export type InputPurposeKind = 'missing' | 'off' | 'wrong';

export interface InputPurposeHit {
  kind: InputPurposeKind;
  field: SourceField;
  expected: string;
  found?: string;
}

/** The rule (under `input-purpose/`) that reports each kind of hit. */
export const INPUT_PURPOSE_RULES: Readonly<Record<InputPurposeKind, string>> = {
  missing: 'autocomplete-missing',
  off: 'autocomplete-off',
  wrong: 'autocomplete-wrong-purpose',
};

/** Pure: the 1.3.5 hits among the fields of some parsed templates. */
export function inputPurposeHits(
  roots: readonly TemplateElement[],
  options: SourceFieldOptions = {},
): InputPurposeHit[] {
  const hits: InputPurposeHit[] = [];
  for (const field of sourceFields(roots, options)) {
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
  return hits;
}

/** Module names whose components render native views, not HTML (React Native and Expo). */
const isNativeModule = (source: string) =>
  source === 'react-native' ||
  source.startsWith('react-native-') ||
  source.startsWith('@react-native') ||
  source === 'expo' ||
  source.startsWith('expo-');

/**
 * True when a module imports from React Native or Expo. Its `<TextInput>` is a native view, not an
 * HTML field, so component fields are not read in it.
 */
export function importsNative(program: AstNode): boolean {
  return ((program.body ?? []) as AstNode[]).some(
    (n) =>
      n.type === 'ImportDeclaration' &&
      typeof n.source?.value === 'string' &&
      isNativeModule(n.source.value),
  );
}

/** The 1.3.5 hits of one file, computed once and shared by the three rules. */
const cache = new WeakMap<SourceCode, InputPurposeHit[]>();

function hitsOf(sourceCode: SourceCode): InputPurposeHit[] {
  const cached = cache.get(sourceCode);
  if (cached) return cached;
  const ast = sourceCode.ast as unknown as AstNode;
  const roots = [
    ...jsxRoots(ast),
    ...vueRoots(ast.templateBody as AstNode | undefined),
    ...angularRoots(ast.templateNodes as AstNode[] | undefined),
  ];
  const hits = inputPurposeHits(roots, { components: !importsNative(ast) });
  cache.set(sourceCode, hits);
  return hits;
}

/** "autoComplete" in JSX, "autocomplete" in HTML templates. */
const attrName = (hit: InputPurposeHit) =>
  hit.field.element.info.syntax === 'jsx' ? 'autoComplete' : 'autocomplete';

/**
 * The lint messages end with `Expected token: "<token>".` so the rule map can put the exact
 * attribute into the finding's fix (`expectedToken`).
 */
const MESSAGES: Readonly<Record<InputPurposeKind, string>> = {
  missing:
    'This field asks for the user\'s {{expected}} but has no {{attr}} token naming its purpose. Expected token: "{{expected}}".',
  off: 'This field seems to ask for the user\'s own {{expected}} but sets {{attr}}="off". Expected token: "{{expected}}".',
  wrong:
    'This field\'s label asks for {{expected}} but {{attr}}="{{value}}" names {{found}}. Expected token: "{{expected}}".',
};

function messageData(hit: InputPurposeHit): Record<string, string> {
  return {
    attr: attrName(hit),
    expected: hit.expected,
    found: hit.found ?? '',
    value: hit.field.input.autocomplete ?? '',
  };
}

/** Pure: the lint message text of a hit, as ESLint would write it. */
export function inputPurposeMessage(hit: InputPurposeHit): string {
  const data = messageData(hit);
  return MESSAGES[hit.kind].replace(/\{\{(\w+)\}\}/g, (_, key: string) => data[key] ?? '');
}

function ruleFor(kind: InputPurposeKind, description: string): Rule.RuleModule {
  return {
    meta: {
      type: 'problem',
      docs: { description },
      schema: [],
      messages: { [kind]: MESSAGES[kind] },
    },
    create(context) {
      return {
        'Program:exit'() {
          for (const hit of hitsOf(context.sourceCode)) {
            if (hit.kind !== kind) continue;
            context.report({ loc: hit.field.element.loc, messageId: kind, data: messageData(hit) });
          }
        },
      };
    },
  };
}

const autocompleteMissing = ruleFor(
  'missing',
  "Fields that ask for the user's own personal data must have an autocomplete token (WCAG 1.3.5).",
);

const autocompleteOff = ruleFor(
  'off',
  'Personal-data fields with autocomplete="off" are asked about (WCAG 1.3.5).',
);

const autocompleteWrongPurpose = ruleFor(
  'wrong',
  "An autocomplete token must name the purpose the field's label asks for (WCAG 1.3.5, F107).",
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
