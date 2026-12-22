import type { Rule } from 'eslint';
import { allGenericLinkPhrases } from '@clear-a11y/core';
import type { AstNode } from '../element.js';

/**
 * jsx-a11y's `anchor-ambiguous-text` (WCAG 2.4.4, #195 lead 3), made fit for an audit:
 * - it gets the same generic phrases as the runtime rules (`at/link-text-generic`,
 *   `at/link-purpose-unclear`): every language in `@clear-a11y/core`'s `GENERIC_LINK_PHRASES`,
 *   since source shows no `lang`, plus jsx-a11y's own defaults;
 * - a hit is dropped when source can't show the link's whole name or its context: spread props,
 *   `aria-labelledby`, a computed `aria-label`, an `aria-describedby` or `aria-description`, text
 *   that comes from an expression (`Read more {post.title}` or a visually hidden `{title}`), or a
 *   paragraph, list item or table cell that has its own words around the link;
 * - the message names the link text, so the finding's fix can quote it.
 * Source can't show the rendered context (a heading before the link counts, technique H80), so
 * the finding is a `needs-review` question (rule-map.ts).
 */

/** jsx-a11y's default words, kept so the rule never finds less than the plugin on its own. */
const JSX_A11Y_DEFAULT_WORDS = ['click here', 'here', 'link', 'a link', 'learn more'];

/**
 * The spellings source may use for a phrase: as written, without accents ("leer mas"), and with
 * a typographic apostrophe ("plus d’infos"). jsx-a11y compares text as written, apart from case,
 * spaces and the punctuation it strips.
 */
export function phraseSpellings(phrase: string): string[] {
  const bare = phrase.normalize('NFD').replace(/\p{M}+/gu, '');
  return [...new Set([phrase, bare].flatMap((p) => [p, p.replace(/'/g, '\u2019')]))];
}

/**
 * The `words` option for jsx-a11y's rule: lower case, with no punctuation, the way the plugin
 * compares link text (it lower-cases, collapses spaces and strips `,.?¿!‽¡;:`).
 */
export const AMBIGUOUS_LINK_WORDS: readonly string[] = [
  ...new Set([...JSX_A11Y_DEFAULT_WORDS, ...allGenericLinkPhrases().flatMap(phraseSpellings)]),
].sort();

/**
 * Elements whose own words are the link's programmatically determined context in Understanding
 * 2.4.4: the sentence, paragraph, list item or table cell the link sits in.
 */
const CONTEXT_CONTAINERS = new Set(['p', 'li', 'td', 'th', 'dd', 'dt', 'figcaption', 'caption']);

/** Words around the link in its container that count as context (more than "or" or "and"). */
const MIN_CONTEXT_WORDS = 3;

/** Longest link text quoted in a message. */
const MAX_TEXT = 80;

const tagOf = (el: AstNode): string => {
  const name = (el.openingElement as AstNode | undefined)?.name as AstNode | undefined;
  return name?.type === 'JSXIdentifier' ? String(name.name) : '';
};

/** The JSX attribute `name` of an opening element, or undefined. */
function attr(opening: AstNode, name: string): AstNode | undefined {
  return ((opening.attributes ?? []) as AstNode[]).find(
    (a) => a.type === 'JSXAttribute' && a.name?.type === 'JSXIdentifier' && a.name.name === name,
  );
}

/** A string the attribute holds in source, or undefined when it is absent or computed. */
function literalAttr(opening: AstNode, name: string): string | undefined {
  const value = attr(opening, name)?.value as AstNode | null | undefined;
  if (!value) return undefined;
  if (value.type === 'Literal' && typeof value.value === 'string') return value.value;
  if (value.type !== 'JSXExpressionContainer') return undefined;
  const e = value.expression as AstNode;
  if (e.type === 'Literal' && typeof e.value === 'string') return e.value;
  if (e.type === 'TemplateLiteral' && e.expressions.length === 0)
    return String(e.quasis[0]?.value?.cooked ?? '');
  return undefined;
}

/** True for `aria-hidden`, `aria-hidden="true"` and `aria-hidden={true}`. */
function ariaHidden(opening: AstNode): boolean {
  const a = attr(opening, 'aria-hidden');
  if (!a) return false;
  const value = a.value as AstNode | null;
  if (!value) return true;
  if (value.type === 'Literal') return String(value.value) === 'true';
  const e = value.expression as AstNode | undefined;
  return e?.type === 'Literal' && (e.value === true || e.value === 'true');
}

/** A child expression whose text source shows: `{' '}`, a string, or an empty comment. */
function isStaticExpression(container: AstNode): boolean {
  const e = container.expression as AstNode;
  if (e.type === 'JSXEmptyExpression') return true;
  if (e.type === 'Literal') return typeof e.value === 'string';
  return e.type === 'TemplateLiteral' && e.expressions.length === 0;
}

/** Text of a static expression child. */
const staticText = (container: AstNode): string => {
  const e = container.expression as AstNode;
  if (e.type === 'Literal') return String(e.value);
  if (e.type === 'TemplateLiteral') return String(e.quasis[0]?.value?.cooked ?? '');
  return '';
};

/**
 * True when part of the element's text (outside `aria-hidden` parts) comes from code: an
 * expression, a spread child, or a nested element with a computed `aria-label` or `alt`.
 */
function hasComputedText(el: AstNode, skip?: AstNode): boolean {
  for (const child of (el.children ?? []) as AstNode[]) {
    if (child === skip) continue;
    if (child.type === 'JSXSpreadChild') return true;
    if (child.type === 'JSXExpressionContainer' && !isStaticExpression(child)) return true;
    if (child.type === 'JSXFragment' && hasComputedText(child, skip)) return true;
    if (child.type !== 'JSXElement') continue;
    const opening = child.openingElement as AstNode;
    if (ariaHidden(opening)) continue;
    for (const name of ['aria-label', 'alt'])
      if (attr(opening, name) && literalAttr(opening, name) === undefined) return true;
    if (hasComputedText(child, skip)) return true;
  }
  return false;
}

/** The text the element shows to assistive technology, as written (literal text only). */
function textOf(el: AstNode, skip?: AstNode): string {
  const parts: string[] = [];
  for (const child of (el.children ?? []) as AstNode[]) {
    if (child === skip) continue;
    if (child.type === 'JSXText' || child.type === 'Literal') parts.push(String(child.value));
    else if (child.type === 'JSXExpressionContainer' && isStaticExpression(child))
      parts.push(staticText(child));
    else if (child.type === 'JSXFragment') parts.push(textOf(child, skip));
    else if (child.type === 'JSXElement') {
      const opening = child.openingElement as AstNode;
      if (ariaHidden(opening)) continue;
      const label = literalAttr(opening, 'aria-label') ?? literalAttr(opening, 'alt');
      parts.push(label ?? textOf(child, skip));
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** The link text as written: its literal `aria-label`, else its literal content. */
export function linkTextOf(anchor: AstNode): string {
  const opening = anchor.openingElement as AstNode;
  const text = literalAttr(opening, 'aria-label') ?? textOf(anchor);
  const clean = text.replace(/\s+/g, ' ').replace(/"/g, "'").trim();
  return clean.length > MAX_TEXT ? `${clean.slice(0, MAX_TEXT - 1)}…` : clean;
}

/**
 * Why source can't show the whole name of the link or its description, or undefined when it
 * can: then the text jsx-a11y read is the name people hear.
 */
export function hiddenNameReason(anchor: AstNode): string | undefined {
  const opening = anchor.openingElement as AstNode;
  if (((opening.attributes ?? []) as AstNode[]).some((a) => a.type === 'JSXSpreadAttribute'))
    return 'spread props';
  for (const name of ['aria-labelledby', 'aria-describedby', 'aria-description'])
    if (attr(opening, name)) return name;
  if (attr(opening, 'aria-label'))
    return literalAttr(opening, 'aria-label') === undefined ? 'computed aria-label' : undefined;
  if (hasComputedText(anchor)) return 'text from an expression';
  return undefined;
}

/**
 * True when the paragraph, list item or table cell the link sits in has words of its own around
 * the link (at least three, or text from an expression such as `{item.name}`): that is the
 * link's context in Understanding 2.4.4, and source shows it.
 */
export function hasContainerContext(anchor: AstNode): boolean {
  let inner: AstNode = anchor;
  for (let n = anchor.parent as AstNode | null | undefined; n; n = n.parent) {
    if (n.type === 'JSXFragment') {
      inner = n;
      continue;
    }
    if (n.type !== 'JSXElement') return false;
    if (CONTEXT_CONTAINERS.has(tagOf(n))) {
      if (hasComputedText(n, inner)) return true;
      const words = textOf(n, inner).match(/[\p{L}\p{N}]+/gu) ?? [];
      return words.length >= MIN_CONTEXT_WORDS;
    }
    inner = n;
  }
  return false;
}

/** The message our wrapped rule reports. `ambiguousTextParts` reads it back. */
export const ambiguousTextMessage = (text: string): string =>
  `Ambiguous link text: "${text}". On its own it doesn't say where the link goes, and no sentence, list item or table cell text around it in source does.`;

/** The link text an `anchor-ambiguous-text` message quotes. */
export function ambiguousTextParts(lintMessage: string): { text?: string } {
  const text = /^Ambiguous link text: "([^"\n]{1,80})"/.exec(lintMessage)?.[1];
  return text ? { text } : {};
}

/**
 * Wraps jsx-a11y's `anchor-ambiguous-text`: its own logic decides what is ambiguous, and hits
 * whose name or context source can't show are dropped (see above).
 */
export function withReadableLinkText(rule: Rule.RuleModule): Rule.RuleModule {
  return {
    ...(rule.meta ? { meta: rule.meta } : {}),
    create(context) {
      const report = (descriptor: Rule.ReportDescriptor): void => {
        if (!('node' in descriptor)) return;
        const anchor = (descriptor.node as unknown as AstNode).parent;
        if (anchor?.type !== 'JSXElement') return;
        if (hiddenNameReason(anchor) || hasContainerContext(anchor)) return;
        const text = linkTextOf(anchor);
        if (text) context.report({ node: descriptor.node, message: ambiguousTextMessage(text) });
      };
      // The plugin's rule sees our context with only `report` replaced; options, settings and
      // the source code come from ESLint's own context.
      const wrapped = Object.create(context, { report: { value: report } }) as Rule.RuleContext;
      return rule.create(wrapped);
    },
  };
}
