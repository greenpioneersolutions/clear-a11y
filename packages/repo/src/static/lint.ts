import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Linter, type SourceCode } from 'eslint';
import type { RepoConfig } from '../config.js';
import type { RepoDetection } from '../detect/detect-repo.js';
import { listSourceFiles } from '../detect/files.js';
import {
  enclosingComponent,
  fromAngularElement,
  fromJsxOpeningElement,
  fromVueElement,
  type AstNode,
  type ElementInfo,
} from './element.js';
import {
  angularConfig,
  jsxConfig,
  loadAngularPlugin,
  reactNativeConfig,
  vueConfig,
  type AngularPlugin,
} from './eslint-config.js';
import { svgTextFiles } from './images-of-text/svg-files.js';
import { checkPageLanguageSources } from './page-language/sources.js';
import { checkHtmlTemplates, nextSetsLang } from './page-language/templates.js';
import { checkAngularContextChanges } from './context-change/angular.js';
import { checkAngularInlineInputPurpose } from './input-purpose/angular-inline.js';
import { lintSvelteSource, loadSvelteCompiler, type SvelteCompiler } from './svelte/lint.js';

/** One accessibility lint hit, before it becomes a Finding. */
export interface LintMessage {
  /** Repo-relative POSIX path. */
  file: string;
  /**
   * Normalized lint rule id: "jsx-a11y/alt-text", "vuejs-accessibility/alt-text",
   * "angular-template/alt-text", "react-native/pressable-role", "svelte/a11y_missing_attribute".
   */
  lintRuleId: string;
  line: number;
  /** 1-based column. */
  column: number;
  /** The plugin's own message text. */
  message: string;
  element?: ElementInfo;
  component?: string;
  /** Opening tag source, whitespace collapsed and truncated. */
  snippet?: string;
}

export interface LintFileResult {
  messages: LintMessage[];
  /** Parse error: the file could not be linted. */
  error?: string;
}

export type SourceKind = 'jsx' | 'vue' | 'angular';

export const kindOfFile = (file: string): SourceKind =>
  file.endsWith('.vue') ? 'vue' : file.endsWith('.html') ? 'angular' : 'jsx';

/** "@angular-eslint/template/alt-text" -> "angular-template/alt-text". */
export const normalizeRuleId = (ruleId: string): string =>
  ruleId.replace(/^@angular-eslint\/template\//, 'angular-template/');

const snippetOf = (text: string) => {
  const s = text.replace(/\s+/g, ' ').trim();
  return s.length > 200 ? `${s.slice(0, 199)}…` : s;
};

const pascal = (s: string) =>
  s
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');

const contains = (node: AstNode, index: number, start: number, end: number) =>
  !!node && start <= index && index < end;

/** Innermost Vue template element containing `index`. */
function findVueElement(node: AstNode | undefined, index: number): AstNode | undefined {
  if (!node || !Array.isArray(node.range) || !contains(node, index, node.range[0], node.range[1]))
    return undefined;
  for (const child of (node.children ?? []) as AstNode[]) {
    const hit = findVueElement(child, index);
    if (hit) return hit;
  }
  return node.type === 'VElement' ? node : undefined;
}

/** Innermost Angular template element containing `index` (template-parser nodes use sourceSpan). */
function findAngularElement(nodes: readonly AstNode[], index: number): AstNode | undefined {
  for (const node of nodes) {
    const span = node.sourceSpan;
    if (!span || !contains(node, index, span.start.offset, span.end.offset)) continue;
    const inner = findAngularElement((node.children ?? []) as AstNode[], index);
    if (inner) return inner;
    if (typeof node.name === 'string' && Array.isArray(node.attributes)) return node;
  }
  return undefined;
}

interface Located {
  element?: ElementInfo;
  component?: string;
  snippet?: string;
}

function locate(sc: SourceCode, file: string, line: number, column: number): Located {
  let index: number;
  try {
    index = sc.getIndexFromLoc({ line, column: Math.max(0, column - 1) });
  } catch {
    return {};
  }
  const kind = kindOfFile(file);
  const ast = sc.ast as unknown as AstNode;
  if (kind === 'vue' && ast.templateBody) {
    const el = findVueElement(ast.templateBody, index);
    if (el) {
      const [s, e] = el.startTag.range as [number, number];
      return {
        element: fromVueElement(el),
        component: pascal(basename(file, '.vue')),
        snippet: snippetOf(sc.text.slice(s, e)),
      };
    }
  }
  if (kind === 'angular') {
    const el = findAngularElement((ast.templateNodes ?? []) as AstNode[], index);
    const name = pascal(basename(file, '.html'));
    if (!el) return { component: name };
    const span = el.startSourceSpan ?? el.sourceSpan;
    return {
      element: fromAngularElement(el),
      component: name,
      snippet: snippetOf(sc.text.slice(span.start.offset, span.end.offset)),
    };
  }
  let node = sc.getNodeByRangeIndex(index) as AstNode | null;
  if (node?.type === 'JSXElement') node = node.openingElement as AstNode;
  while (node && node.type !== 'JSXOpeningElement') node = node.parent ?? null;
  if (!node) return {};
  return {
    element: fromJsxOpeningElement(node),
    component: enclosingComponent(node),
    snippet: snippetOf(sc.text.slice(...(node.range as [number, number]))),
  };
}

/**
 * Lints one file's source in memory with our fixed config. No file system access, no config
 * lookup, inline `eslint-disable` comments ignored (a repo can't hide barriers from an audit).
 */
export function lintSource(
  linter: Linter,
  configs: Linter.Config[],
  code: string,
  file: string,
  root = '/repo',
): LintFileResult {
  const messages = linter.verify(code, configs, {
    filename: join(root, file),
    allowInlineConfig: false,
    reportUnusedDisableDirectives: false,
  });
  const fatal = messages.find((m) => m.fatal);
  if (fatal) return { messages: [], error: `${fatal.message} (line ${fatal.line})` };
  const sc = linter.getSourceCode();
  return {
    messages: messages
      .filter((m) => m.ruleId)
      .map((m) => ({
        file,
        lintRuleId: normalizeRuleId(m.ruleId as string),
        line: m.line,
        column: m.column,
        message: m.message,
        ...locate(sc, file, m.line, m.column),
      })),
  };
}

export interface LintRepoOptions {
  /** Pre-loaded Angular plugin (tests); otherwise loaded from the repo when trusted. */
  angular?: AngularPlugin;
  /**
   * Svelte compiler to use (tests); `null` acts as if svelte were not installed. Otherwise
   * `svelte/compiler` is imported from this package's own resolution, never from the repo.
   */
  svelte?: SvelteCompiler | null;
}

export interface LintRepoResult {
  messages: LintMessage[];
  /** Files that could not be parsed. */
  errors: Array<{ file: string; message: string }>;
  /** Files linted, repo-relative. */
  files: string[];
  /** Coverage gaps worth telling the user about (skipped frameworks, file limits). */
  notices: string[];
  /**
   * True when `repo.maxFiles` cut the file list or files over `repo.maxFileBytes` were skipped,
   * so some source files were not linted (run analytics narrows the run to `pages`).
   */
  truncated: boolean;
  /**
   * True when the repo has Angular templates but the template rules were not loaded
   * (`repo.trustRepoPlugins` off, or the plugin failed to load), so they were not linted.
   * Frameworks with no lint rules at all (`detection.unsupported`) do not set it.
   */
  angularSkipped: boolean;
  /**
   * True when the repo has Svelte components but the Svelte compiler (an optional peer dependency)
   * is not installed next to @clear-a11y/repo, so `.svelte` files were not linted.
   */
  svelteSkipped: boolean;
}

const EXTENSIONS: Record<SourceKind, string[]> = {
  jsx: ['jsx', 'tsx', 'js'],
  vue: ['vue'],
  angular: ['html'],
};

/** Runs the accessibility lint layer over a repo's source files. Reads files; never runs repo code. */
export async function lintRepo(
  root: string,
  detection: RepoDetection,
  config: RepoConfig,
  options: LintRepoOptions = {},
): Promise<LintRepoResult> {
  const notices: string[] = [];
  const configs: Linter.Config[] = [];
  const kinds: SourceKind[] = [];
  let angularSkipped = false;
  // SVG files in the repo that draw words, for the images-of-text rule (read as text, #210).
  const images = { svgText: await svgTextFiles(root, config) };
  if (detection.linters.includes('jsx')) {
    configs.push(
      ...jsxConfig({ nextI18n: await nextSetsLang(root, detection, config.maxFileBytes) }, images),
    );
    kinds.push('jsx');
  }
  if (detection.linters.includes('react-native')) {
    // React Native components are JSX: same files and parser, our own rules on top of jsx-a11y.
    configs.push(...reactNativeConfig());
    if (!kinds.includes('jsx')) kinds.push('jsx');
  }
  if (detection.linters.includes('vue')) {
    configs.push(...vueConfig(images));
    kinds.push('vue');
  }
  if (detection.linters.includes('angular')) {
    let ng = options.angular;
    if (!ng && config.trustRepoPlugins) {
      const loaded = await loadAngularPlugin(root);
      if (loaded.ok) ng = loaded.value;
      else notices.push(`Angular templates were not linted: ${loaded.reason}.`);
    } else if (!ng) {
      notices.push(
        'Angular templates were not linted: the Angular template rules must be loaded from the ' +
          "repo's own node_modules, which runs code from the repo. Set repo.trustRepoPlugins " +
          'to true in your config (or pass --trust-repo-plugins) for repos you trust.',
      );
    }
    if (ng) {
      configs.push(...angularConfig(ng, images));
      kinds.push('angular');
    } else {
      angularSkipped = true;
    }
  }
  let svelte: SvelteCompiler | undefined;
  let svelteSkipped = false;
  if (detection.linters.includes('svelte')) {
    // Imported from our own resolution; `options.svelte` (tests) stands in for it, null for absent.
    const loaded =
      options.svelte === undefined
        ? await loadSvelteCompiler()
        : options.svelte === null
          ? await loadSvelteCompiler(() => Promise.reject(new Error('not installed')))
          : ({ ok: true, compiler: options.svelte } as const);
    if (loaded.ok) svelte = loaded.compiler;
    else {
      svelteSkipped = true;
      notices.push(`Svelte components were not linted: ${loaded.reason}.`);
    }
  }
  for (const f of detection.unsupported)
    notices.push(`${f} components were not linted: the static layer has no ${f} rules yet.`);

  const dirs = config.include ?? detection.sourceDirs;
  const listed = await listSourceFiles(root, dirs, {
    extensions: [...kinds.flatMap((k) => EXTENSIONS[k]), ...(svelte ? ['svelte'] : [])],
    exclude: config.exclude,
    maxFiles: config.maxFiles,
    maxFileBytes: config.maxFileBytes,
  });
  if (listed.truncated)
    notices.push(
      `Only the first ${config.maxFiles} source files were linted (repo.maxFiles); narrow repo.include to scan the rest.`,
    );
  if (listed.tooLarge.length)
    notices.push(
      `${listed.tooLarge.length} file(s) larger than ${config.maxFileBytes} bytes were skipped: ${listed.tooLarge.slice(0, 5).join(', ')}${listed.tooLarge.length > 5 ? ', …' : ''}.`,
    );

  const linter = new Linter({ configType: 'flat', cwd: root });
  const messages: LintMessage[] = [];
  const errors: LintRepoResult['errors'] = [];
  for (const file of listed.files) {
    const code = await readFile(join(root, file), 'utf-8');
    const r =
      svelte && file.endsWith('.svelte')
        ? lintSvelteSource(svelte, code, file)
        : lintSource(linter, configs, code, file, root);
    if (r.error) errors.push({ file, message: r.error });
    messages.push(...r.messages);
  }
  // Whole HTML documents (index.html templates) are checked for the page language as text, in
  // every repo: no lint plugin reads plain HTML (#209).
  const templates = await checkHtmlTemplates(root, detection, config);
  messages.push(...templates.messages);
  // The page language across files: a multi-locale app with one lang written in, and Nuxt's
  // htmlAttrs.lang (#209 item 4).
  const sources = await checkPageLanguageSources(root, detection, config);
  messages.push(...sources.messages);
  // Angular templates' change and focus handlers, followed into the component class (#231): a
  // repo-wide pass that needs no Angular packages, so it runs even when angularSkipped is set.
  const ngChanges = await checkAngularContextChanges(root, detection, config);
  messages.push(...ngChanges.messages);
  // Input purpose in inline Angular templates (`template:` in a .ts component), which no lint
  // parser reads: also a repo-wide pass with no Angular packages (#208).
  const ngPurpose = await checkAngularInlineInputPurpose(root, detection, config);
  messages.push(...ngPurpose.messages);
  const files = [
    ...new Set([
      ...listed.files,
      ...templates.documents,
      ...sources.files,
      ...ngChanges.files,
      ...ngPurpose.files,
    ]),
  ].sort();
  const truncated = listed.truncated || listed.tooLarge.length > 0;
  return { messages, errors, files, notices, truncated, angularSkipped, svelteSkipped };
}
