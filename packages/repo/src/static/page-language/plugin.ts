import type { ESLint, Rule } from 'eslint';
import { COMPUTED, fromJsxOpeningElement, type AstNode } from '../element.js';
import { judgeHtmlLang, problemMessage, type HtmlLangProblem } from './html-lang.js';

/**
 * A small in-repo ESLint plugin for the page language in JSX (3.1.1, #209 item 4). It reads the
 * document's root element: `<html>` (a Next.js App Router `app/layout.tsx`, a server-rendered
 * shell) and `<Html>` imported from `next/document` (a Pages Router `pages/_document.tsx`).
 *
 * jsx-a11y's `html-has-lang` already reports `<html>` with no `lang` or `lang=""`; these rules add
 * what it leaves out:
 * - `html-lang-invalid`: a literal `lang` that isn't a valid language tag, on either element;
 * - `html-lang-missing` and `html-lang-empty`: `<Html>` with no `lang` or `lang=""`. Next.js fills
 *   in `lang` from the active locale when `next.config` sets `i18n`, so a repo that does (shared
 *   setting `clear-a11y.nextI18n`) gets no `html-lang-missing`.
 * Rule ids are `page-language/<rule>`; findings use `repo/page-language/<rule>`.
 */

/** Shared ESLint settings the lint layer passes (`settings['clear-a11y']`). */
export interface PageLanguageSettings {
  /** Some `next.config.*` in the repo sets `i18n`. */
  nextI18n?: boolean;
}

/** The local name `Html` is imported under from `next/document`, if any. */
function nextHtmlName(program: AstNode): string | undefined {
  for (const stmt of (program.body ?? []) as AstNode[]) {
    if (stmt.type !== 'ImportDeclaration' || stmt.source?.value !== 'next/document') continue;
    for (const spec of (stmt.specifiers ?? []) as AstNode[])
      if (
        spec.type === 'ImportSpecifier' &&
        (spec.imported?.name ?? spec.imported?.value) === 'Html'
      )
        return String(spec.local?.name);
  }
  return undefined;
}

type Which = HtmlLangProblem['kind'];

function ruleFor(which: Which, description: string): Rule.RuleModule {
  return {
    meta: { type: 'problem', docs: { description }, schema: [] },
    create(context) {
      const settings = (context.settings?.['clear-a11y'] ?? {}) as PageLanguageSettings;
      let html: string | undefined;
      return {
        Program(node) {
          html = nextHtmlName(node as unknown as AstNode);
        },
        JSXOpeningElement(node: Rule.Node) {
          const n = node as unknown as AstNode;
          if (n.name?.type !== 'JSXIdentifier') return;
          const tag = String(n.name.name);
          const isNext = !!html && tag === html;
          if (tag !== 'html' && !isNext) return;
          const info = fromJsxOpeningElement(n);
          const value = info.attributes['lang'];
          const problem = judgeHtmlLang({
            lang:
              value === undefined
                ? undefined
                : value === COMPUTED
                  ? null
                  : value === true
                    ? ''
                    : value,
            dynamic: info.hasSpread,
          });
          if (!problem || problem.kind !== which) return;
          // jsx-a11y/html-has-lang covers <html> with no lang or lang="".
          if (!isNext && which !== 'invalid') return;
          if (which === 'missing' && settings.nextI18n) return;
          context.report({ node, message: problemMessage(problem, tag) });
        },
      };
    },
  };
}

/** The plugin, registered under the `page-language` prefix in our fixed lint config. */
export const pageLanguagePlugin: ESLint.Plugin = {
  meta: { name: 'clear-a11y-page-language' },
  rules: {
    'html-lang-missing': ruleFor(
      'missing',
      "Next.js's <Html> must have a lang attribute unless i18n sets it (WCAG 3.1.1).",
    ),
    'html-lang-empty': ruleFor('empty', 'Next.js\'s <Html> must not have lang="" (WCAG 3.1.1).'),
    'html-lang-invalid': ruleFor(
      'invalid',
      'lang on <html> or <Html> must be a valid language tag (WCAG 3.1.1).',
    ),
  },
};
