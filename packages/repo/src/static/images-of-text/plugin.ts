import type { ESLint, Rule } from 'eslint';
import { COMPUTED, type AstNode } from '../element.js';
import {
  angularRoots,
  jsxRoots,
  vueRoots,
  type TemplateChild,
  type TemplateElement,
} from '../input-purpose/fields.js';
import {
  detectSourceImageOfText,
  fileNameOf,
  imagePath,
  resolveSvgFile,
  SOURCE_IMAGE_SIGNALS,
  type SourceImageHit,
  type SourceImageSignal,
} from './detect.js';

/**
 * A small in-repo ESLint plugin for images of text in source (WCAG 1.4.5, #210 lead 1). It reads
 * `<img>`, `<input type="image">` and next/image's `<Image>` in JSX, Vue and Angular templates,
 * finds the image file their source names (a literal path, an `import`ed image or `require()`),
 * and decides with engine-at's markup signals (`detectSourceImageOfText`). The SVG files of the
 * repo that draw words come in through the shared setting `clear-a11y-images.svgText`, read once
 * per scan by `svgTextFiles`. The rule id is `images-of-text/image-of-text`; findings use
 * `repo/images-of-text/image-of-text`.
 */

/** Shared ESLint settings the lint layer passes (`settings['clear-a11y-images']`). */
export interface ImagesOfTextSettings {
  /** Words each SVG file in the repo draws, by absolute path (`svgTextFiles`). */
  svgText?: Readonly<Record<string, string>>;
}

const isElement = (c: TemplateChild): c is TemplateElement => 'info' in c;

/** A literal attribute value, or undefined when absent or computed. */
function literal(el: TemplateElement, ...names: string[]): string | undefined {
  for (const n of names) {
    const v = el.info.attributes[n];
    if (typeof v === 'string' && v !== COMPUTED) return v;
  }
  return undefined;
}

/** Image modules: `import heading from './heading-sale.png'`, by local name. */
function importedImages(program: AstNode): Map<string, string> {
  const out = new Map<string, string>();
  for (const stmt of (program.body ?? []) as AstNode[]) {
    if (stmt.type !== 'ImportDeclaration' || typeof stmt.source?.value !== 'string') continue;
    const path = imagePath(stmt.source.value);
    if (!path) continue;
    for (const spec of (stmt.specifiers ?? []) as AstNode[])
      if (spec.type === 'ImportDefaultSpecifier') out.set(String(spec.local?.name), path);
  }
  return out;
}

/** Local names of next/image's default export (`import Image from 'next/image'`). */
function nextImageNames(program: AstNode): Set<string> {
  const out = new Set<string>();
  for (const stmt of (program.body ?? []) as AstNode[]) {
    const from = stmt.type === 'ImportDeclaration' ? stmt.source?.value : undefined;
    if (from !== 'next/image' && from !== 'next/legacy/image') continue;
    for (const spec of (stmt.specifiers ?? []) as AstNode[])
      if (spec.type === 'ImportDefaultSpecifier') out.add(String(spec.local?.name));
  }
  return out;
}

/** The image path of a source expression: an imported image, `img.src`, or `require('…')`. */
function pathOfExpression(expr: AstNode | null | undefined, imports: Map<string, string>) {
  if (!expr) return undefined;
  if (expr.type === 'Identifier') return imports.get(String(expr.name));
  if (expr.type === 'MemberExpression' && (expr.object as AstNode)?.type === 'Identifier')
    return imports.get(String((expr.object as AstNode).name));
  if (
    expr.type === 'CallExpression' &&
    (expr.callee as AstNode)?.type === 'Identifier' &&
    (expr.callee as AstNode).name === 'require'
  ) {
    const arg = (expr.arguments as AstNode[] | undefined)?.[0];
    return arg?.type === 'Literal' && typeof arg.value === 'string'
      ? imagePath(arg.value)
      : undefined;
  }
  return undefined;
}

/** The image path an element's `src` names, when the source shows it. */
function srcPath(el: TemplateElement, imports: Map<string, string>): string | undefined {
  const value = literal(el, 'src');
  if (value !== undefined) return imagePath(value);
  if (el.info.attributes['src'] !== COMPUTED) return undefined;
  const node = el.node;
  if (el.info.syntax === 'jsx') {
    for (const attr of (node.attributes ?? []) as AstNode[])
      if (attr.type === 'JSXAttribute' && attr.name?.name === 'src')
        return attr.value?.type === 'JSXExpressionContainer'
          ? pathOfExpression(attr.value.expression as AstNode, imports)
          : undefined;
  }
  if (el.info.syntax === 'vue') {
    for (const attr of (node.startTag?.attributes ?? []) as AstNode[]) {
      const arg = attr.key?.argument as AstNode | null | undefined;
      if (attr.directive && attr.key?.name?.name === 'bind' && arg?.name === 'src')
        return pathOfExpression(attr.value?.expression as AstNode, imports);
    }
  }
  return undefined;
}

/** A CSS pixel size written as a literal (`600`, `"600"`, `"600px"`). */
function pixels(el: TemplateElement, name: string): number | undefined {
  const v = literal(el, name);
  if (!v || !/^\d{1,5}(px)?$/.test(v.trim())) return undefined;
  return parseInt(v, 10);
}

const LINK_TAGS = new Set(['a', 'Link', 'NuxtLink', 'RouterLink', 'router-link', 'nuxt-link']);

/** What an ancestor is to the image: a link, a button or a heading, else null. */
function containerKind(el: TemplateElement): 'link' | 'button' | 'heading' | null {
  const tag = el.info.tag;
  const role = literal(el, 'role');
  if (LINK_TAGS.has(tag) || role === 'link') return 'link';
  if (tag === 'button' || role === 'button') return 'button';
  if (/^h[1-6]$/.test(tag) || role === 'heading') return 'heading';
  return null;
}

const IMAGE_TAGS = new Set(['img', 'svg', 'picture', 'Image', 'NuxtImg', 'nuxt-img']);

/** True when the element shows nothing but one image: no text, no expressions, one image. */
function onlyOneImage(el: TemplateElement): boolean {
  let images = 0;
  let other = false;
  const walk = (children: readonly TemplateChild[]) => {
    for (const c of children) {
      if ('text' in c) {
        if (c.text.trim()) other = true;
      } else if ('dynamic' in c) other = true;
      else if (IMAGE_TAGS.has(c.info.tag) || c.info.tag === 'input') {
        if (c.info.tag !== 'picture') images++;
        else walk(c.children);
      } else walk(c.children);
    }
  };
  walk(el.children);
  return images === 1 && !other;
}

const HOME_HREFS = new Set(['/', './', 'index.html', '/index.html', '#top']);

interface Candidate {
  element: TemplateElement;
  hit: SourceImageHit;
  kind: 'link' | 'button' | 'heading' | null;
  file: string;
  svgFile?: string;
}

/** The images of one file that the source says may show text. */
function candidates(ast: AstNode, fromFile: string, settings: ImagesOfTextSettings): Candidate[] {
  const imports = importedImages(ast);
  const nextImage = nextImageNames(ast);
  const svgText = settings.svgText ?? {};
  const svgFiles = Object.keys(svgText);
  const roots = [
    ...jsxRoots(ast),
    ...vueRoots(ast.templateBody as AstNode | undefined),
    ...angularRoots(ast.templateNodes as AstNode[] | undefined),
  ];
  const out: Candidate[] = [];
  const headersWithImage = new Set<TemplateElement>();
  const visit = (el: TemplateElement, ancestors: readonly TemplateElement[]) => {
    const tag = el.info.tag;
    const isImage =
      (tag === 'img' && el.info.isDomElement) ||
      (tag === 'input' && literal(el, 'type')?.toLowerCase() === 'image') ||
      nextImage.has(tag);
    if (isImage && !el.info.hasSpread) {
      const up = [...ancestors].reverse();
      const header = up.find((a) => a.info.tag === 'header' || literal(a, 'role') === 'banner');
      const firstInHeader = !!header && !headersWithImage.has(header);
      if (header) headersWithImage.add(header);
      // The nearest link, button or heading within three levels, if the image is all it shows.
      const container = up.slice(0, 3).find((a) => containerKind(a));
      const kind = container && onlyOneImage(container) ? containerKind(container) : null;
      const link = up.find((a) => containerKind(a) === 'link');
      const href = link ? literal(link, 'href', 'to') : undefined;
      const path = srcPath(el, imports);
      const svgFile = path ? resolveSvgFile(path, fromFile, svgFiles) : undefined;
      const altValue = el.info.attributes['alt'];
      const hit = detectSourceImageOfText({
        alt:
          altValue === undefined
            ? null
            : altValue === COMPUTED
              ? undefined
              : altValue === true
                ? ''
                : altValue,
        title: literal(el, 'title') ?? '',
        fileName: path ? fileNameOf(path) : '',
        svgText: svgFile ? (svgText[svgFile] ?? '') : '',
        ...(pixels(el, 'width') !== undefined && pixels(el, 'height') !== undefined
          ? { width: pixels(el, 'width'), height: pixels(el, 'height') }
          : {}),
        soleContentOf: kind,
        linkedHome: href !== undefined && HOME_HREFS.has(href.trim()),
        firstInHeader,
        inFigure: up.some((a) => a.info.tag === 'figure'),
        hints: [el, ...(container ? [container] : [])]
          .map((e) => `${literal(e, 'id') ?? ''} ${literal(e, 'className', 'class') ?? ''}`)
          .join(' '),
      });
      if (hit) out.push({ element: el, hit, kind, file: path ? fileNameOf(path) : '', svgFile });
    }
    for (const c of el.children) if (isElement(c)) visit(c, [...ancestors, el]);
  };
  for (const r of roots) visit(r, []);
  return out;
}

/** Text for a lint message: no double quotes or line breaks, at most 200 characters. */
const quoted = (text: string) => text.replace(/"/g, "'").replace(/\s+/g, ' ').trim().slice(0, 200);

const REASONS: Record<SourceImageSignal, (c: Candidate) => string> = {
  'svg-text': (c) => `its SVG file, ${c.file}, draws words in <text>`,
  'sole-content': (c) =>
    `it is all a ${c.kind ?? 'link'} shows, and its file name or its size and alt text say it is a line of words`,
  'sentence-alt': (c) =>
    c.kind
      ? `its alt text is a printed sentence, and it is all a ${c.kind} shows`
      : 'its alt text is a printed sentence, on a banner-shaped image',
  'file-name': (c) => `its file name, ${c.file}, says it is text`,
};

/**
 * The lint messages end with `Signal: <signal>.`, then `Container: <kind>.` and `Words: "<text>".`
 * when known, so the rule map can put them into the finding (`imageOfTextParts`).
 */
function messageOf(c: Candidate): string {
  const parts = [
    `This image may show text: ${REASONS[c.hit.signal](c)}.`,
    `Signal: ${c.hit.signal}.`,
    ...(c.kind ? [`Container: ${c.kind}.`] : []),
    ...(c.hit.text ? [`Words: "${quoted(c.hit.text)}".`] : []),
  ];
  return parts.join(' ');
}

const imageOfText: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Images that show words should be real text unless the look is essential (WCAG 1.4.5).',
    },
    schema: [],
  },
  create(context) {
    const settings = (context.settings?.['clear-a11y-images'] ?? {}) as ImagesOfTextSettings;
    return {
      'Program:exit'() {
        const ast = context.sourceCode.ast as unknown as AstNode;
        for (const c of candidates(ast, context.filename, settings))
          context.report({ loc: c.element.loc, message: messageOf(c) });
      },
    };
  },
};

/** The plugin, registered under the `images-of-text` prefix in our fixed lint config. */
export const imagesOfTextPlugin: ESLint.Plugin = {
  meta: { name: 'clear-a11y-images-of-text' },
  rules: { 'image-of-text': imageOfText },
};

/**
 * The signal, container and words from a lint message of this plugin. Bounded and with one
 * character class each, so it stays linear on any input.
 */
export function imageOfTextParts(lintMessage: string): {
  signal?: SourceImageSignal;
  container?: 'link' | 'button' | 'heading';
  words?: string;
} {
  const signal = /Signal: ([a-z-]{1,20})\./.exec(lintMessage)?.[1] as SourceImageSignal | undefined;
  const container = /Container: (link|button|heading)\./.exec(lintMessage)?.[1] as
    'link' | 'button' | 'heading' | undefined;
  const words = /Words: "([^"\n]{1,200})"/.exec(lintMessage)?.[1];
  return {
    ...(signal && SOURCE_IMAGE_SIGNALS.includes(signal) ? { signal } : {}),
    ...(container ? { container } : {}),
    ...(words ? { words } : {}),
  };
}
