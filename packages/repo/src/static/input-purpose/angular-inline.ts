import type { RepoConfig } from '../../config.js';
import type { RepoDetection } from '../../detect/detect-repo.js';
import {
  eventName,
  forEachAngularComponent,
  isTagChar,
  readAttributes,
  type TemplateTag,
} from '../context-change/angular.js';
import { COMPUTED, type ElementInfo } from '../element.js';
import type { LintMessage } from '../lint.js';
import type { TemplateChild, TemplateElement } from './fields.js';
import { INPUT_PURPOSE_RULES, inputPurposeHits, inputPurposeMessage } from './plugin.js';

/**
 * Input purpose (WCAG 1.3.5) in inline Angular templates: the `template:` string of a
 * `@Component` in a `.ts` file. ESLint lints `.html` templates with the repo's own Angular parser
 * (only with `repo.trustRepoPlugins`), but never the inline ones, so this is a repo-wide pass, like
 * the context-change rules for Angular (`../context-change/angular.ts`): it finds the template
 * with the same code, builds an element tree from it by hand, and reports the same hits as the
 * lint rules (`inputPurposeHits`). It needs no Angular packages and never runs repo code.
 */

/** Elements with no end tag. */
const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);

/** Deepest nesting read; deeper elements are read as having no children. */
const MAX_DEPTH = 256;
/** How far up the open elements an end tag looks for its start tag. */
const MAX_END_TAG_SEARCH = 64;
/** Longest `@if (...) {` block opener skipped in text. */
const MAX_BLOCK_OPENER = 300;

const isLetter = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');

/**
 * `[name]`, `[attr.name]`, `[(name)]`, `bind-name`, `bindon-name` -> "name" (a value source can't
 * show); undefined for any other attribute.
 */
function boundName(attribute: string): string | undefined {
  let inner: string;
  if (attribute.startsWith('[(') && attribute.endsWith(')]')) inner = attribute.slice(2, -2);
  else if (attribute.startsWith('[') && attribute.endsWith(']')) inner = attribute.slice(1, -1);
  else if (attribute.startsWith('bindon-')) inner = attribute.slice(7);
  else if (attribute.startsWith('bind-')) inner = attribute.slice(5);
  else return undefined;
  return inner.startsWith('attr.') ? inner.slice(5) : inner;
}

/** Element info for a start tag, in the shape the Angular template parser gives the lint rules. */
export function angularTagInfo(tag: string, attributes: TemplateTag['attributes']): ElementInfo {
  const out: ElementInfo['attributes'] = {};
  for (const { name, value } of attributes) {
    const bound = boundName(name);
    const event = bound === undefined ? eventName(name) : undefined;
    if (bound !== undefined) out[bound] = COMPUTED;
    else if (event !== undefined) out[`(${event})`] = true;
    else out[name] = value;
  }
  return {
    tag,
    attributes: out,
    hasSpread: false,
    isDomElement: /^[a-z][a-z0-9]*$/.test(tag),
    syntax: 'angular',
  };
}

/**
 * Text with Angular's block syntax taken out: `@if (cond) {`, `} @else {`, `@for (...) {` and
 * `@let x = y;` wrap content, they are not text. A literal `@` is written `&#64;` in a template.
 */
function withoutBlocks(text: string): string {
  let out = '';
  for (let k = 0; k < text.length; k++) {
    const c = text.charAt(k);
    if (c === '{' || c === '}') {
      out += ' ';
      continue;
    }
    if (c === '@' && isLetter(text.charAt(k + 1))) {
      let e = k + 1;
      const limit = Math.min(text.length, k + MAX_BLOCK_OPENER);
      while (e < limit && !'{};'.includes(text.charAt(e))) e++;
      out += ' ';
      // The loop's k++ steps over the `{` or `;` that ends the opener.
      k = e;
      continue;
    }
    out += c;
  }
  return out;
}

/** Text children of a run of template text: `{{ interpolations }}` are text we can't see. */
function textChildren(raw: string, out: TemplateChild[]): void {
  let k = 0;
  while (k < raw.length) {
    const open = raw.indexOf('{{', k);
    const plain = withoutBlocks(raw.slice(k, open < 0 ? raw.length : open));
    if (plain) out.push({ text: plain });
    if (open < 0) return;
    out.push({ dynamic: true });
    const close = raw.indexOf('}}', open + 2);
    k = close < 0 ? raw.length : close + 2;
  }
}

/**
 * Pure: the element tree of an Angular template read as text. `at` is where the template starts
 * in its file (1-based line and column), so each element's `loc` is a position in the file
 * (1-based line, 0-based column, like ESLint's). Comments are skipped, unclosed elements end with
 * their parent, and stray end tags are ignored.
 */
export function angularTemplateRoots(
  html: string,
  at: { line: number; column: number } = { line: 1, column: 1 },
): TemplateElement[] {
  const lineStarts = [0];
  for (let i = 0; i < html.length; i++) if (html.charCodeAt(i) === 10) lineStarts.push(i + 1);
  const locOf = (offset: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((lineStarts[mid] ?? 0) <= offset) lo = mid;
      else hi = mid - 1;
    }
    const column = offset - (lineStarts[lo] ?? 0);
    return { line: at.line + lo, column: lo === 0 ? at.column - 1 + column : column };
  };

  const roots: TemplateChild[] = [];
  const open: Array<{ el: TemplateElement; name: string }> = [];
  const childrenNow = () => open[open.length - 1]?.el.children ?? roots;
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt !== i) textChildren(html.slice(i, lt < 0 ? html.length : lt), childrenNow());
    if (lt < 0) break;
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    const closing = html.charAt(lt + 1) === '/';
    const nameStart = closing ? lt + 2 : lt + 1;
    if (!isLetter(html.charAt(nameStart))) {
      textChildren('<', childrenNow());
      i = lt + 1;
      continue;
    }
    let q = nameStart;
    while (q < html.length && q - nameStart < 200 && isTagChar(html.charAt(q))) q++;
    const name = html.slice(nameStart, q).toLowerCase();
    if (closing) {
      const gt = html.indexOf('>', q);
      i = gt < 0 ? html.length : gt + 1;
      for (let d = open.length - 1; d >= 0 && d >= open.length - MAX_END_TAG_SEARCH; d--)
        if (open[d]?.name === name) {
          open.length = d;
          break;
        }
      continue;
    }
    const { attributes, end } = readAttributes(html, q);
    const selfClosing = html.charAt(end - 1) === '>' && html.charAt(end - 2) === '/';
    const source = html
      .slice(lt, Math.min(end, lt + 400))
      .split(/\s+/)
      .join(' ')
      .trim();
    const el: TemplateElement = {
      info: angularTagInfo(name, attributes),
      children: [],
      loc: locOf(lt),
      node: {
        type: 'AngularInlineElement',
        name,
        snippet: source.length > 200 ? `${source.slice(0, 199)}…` : source,
      },
    };
    childrenNow().push(el);
    if (!selfClosing && !VOID.has(name) && open.length < MAX_DEPTH) open.push({ el, name });
    i = Math.max(end, lt + 1);
  }
  return roots.filter((c): c is TemplateElement => 'info' in c);
}

/**
 * Pure: the input-purpose lint messages of one inline template. `at` is where the template starts
 * in `file` (1-based line and column).
 */
export function inlineInputPurposeMessages(
  html: string,
  file: string,
  at: { line: number; column: number },
): LintMessage[] {
  return inputPurposeHits(angularTemplateRoots(html, at)).map((hit) => {
    const el = hit.field.element;
    return {
      file,
      lintRuleId: `input-purpose/${INPUT_PURPOSE_RULES[hit.kind]}`,
      line: el.loc.line,
      column: el.loc.column + 1,
      message: inputPurposeMessage(hit),
      element: el.info,
      snippet: String(el.node.snippet ?? ''),
    };
  });
}

export interface AngularInlineInputPurposeResult {
  messages: LintMessage[];
  /** Component files whose inline template was read. */
  files: string[];
}

/**
 * Runs the pass on a repo on disk: every `@Component` with an inline `template` in the source
 * folders (with the lint layer's excludes and limits). `templateUrl` templates are `.html` files,
 * which the lint rules read when the Angular parser is loaded.
 */
export async function checkAngularInlineInputPurpose(
  root: string,
  detection: RepoDetection,
  config: RepoConfig,
): Promise<AngularInlineInputPurposeResult> {
  const result: AngularInlineInputPurposeResult = { messages: [], files: [] };
  await forEachAngularComponent(root, detection, config, ({ file, templates }) => {
    for (const t of templates) {
      if (!t.inline) continue;
      result.files.push(file);
      result.messages.push(
        ...inlineInputPurposeMessages(t.inline.html, file, {
          line: t.inline.line,
          column: t.inline.column,
        }),
      );
    }
  });
  result.files = [...new Set(result.files)].sort();
  return result;
}
