import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Finding, SourceLocation } from '@clear-a11y/core';
import { detectRepo } from '../detect/detect-repo.js';
import { listSourceFiles } from '../detect/files.js';
import { attributesFromHtml, sourceRefFromAttributes, type SourceRef } from './attributes.js';
import {
  CSS_SOURCE_CONFIDENCE,
  createCssSourceResolver,
  cssRuleRefOf,
  type CssSource,
  type CssSourceOptions,
} from './css-rules.js';
import {
  isDesignTokenCandidate,
  loadDesignTokens,
  withDesignTokens,
  type DesignTokenIndex,
} from './design-tokens.js';
import { normalizeRepoPath, toPosix } from './paths.js';
import { fileFromReactSource, type ReactDebugSource } from './react-fiber.js';
import { cluesFromFinding, scoreCandidates, searchClues, type SourceCandidate } from './search.js';

/**
 * Extra facts about a runtime finding's element, gathered from the live page by the caller (S10
 * runs `sourceAttributesProbe` / `reactDebugSourceProbe` through Playwright). This package never
 * touches a browser itself.
 */
export interface SourceHints {
  /** Source attributes of the nearest ancestor-or-self (see attributes.ts for the convention). */
  attributes?: Record<string, string> | null;
  react?: ReactDebugSource | null;
}

export interface MapFindingsOptions {
  /** Per-finding hints from the live page. */
  hints?: (
    finding: Finding,
  ) => SourceHints | null | undefined | Promise<SourceHints | null | undefined>;
  /** Only set `finding.source` at or above this confidence. Default 0.8. */
  minConfidence?: number;
  /** Repo-relative source files to search (default: detected source folders). */
  files?: readonly string[];
  /**
   * Maps the CSS rule a focus or color finding names to a repo stylesheet by reading the style
   * sheet and its source map from the page's own local server (see css-rules.ts). On by default
   * (the global `fetch`); `false` turns it off.
   */
  css?: CssSourceOptions | false;
  /**
   * Names the design token behind a contrast finding's failing color (`evidence.data.designTokens`
   * and a sentence in the fix; see design-tokens.ts). On by default: the repo's token definitions
   * are read on first use, once per call, and only when a contrast finding is present. Pass an
   * index, or a shared loader (`createDesignTokenLoader`) to read the repo once across calls;
   * `false` turns it off.
   */
  designTokens?: DesignTokenIndex | (() => Promise<DesignTokenIndex>) | false;
}

export type MappingStrategy =
  'attribute' | 'react-debug-source' | 'css-rule' | SourceCandidate['strategy'];

const SEARCH_EXTENSIONS = ['js', 'jsx', 'mjs', 'ts', 'tsx', 'vue', 'svelte', 'html'];

export { normalizeRepoPath };

interface Resolved {
  location: SourceLocation;
  strategy: MappingStrategy;
  confidence: number;
}

/** Repo source files and their contents, loaded on first use. */
class SourceIndex {
  private texts?: Map<string, string>;
  private known?: Set<string>;
  constructor(
    private readonly root: string,
    private readonly files?: readonly string[],
  ) {}

  private async list(): Promise<string[]> {
    if (this.files) return [...this.files].map(toPosix);
    const detection = await detectRepo(this.root);
    const dirs = detection.sourceDirs.length ? detection.sourceDirs : ['.'];
    return (await listSourceFiles(this.root, dirs, { extensions: SEARCH_EXTENSIONS })).files;
  }

  async has(file: string): Promise<boolean> {
    this.known ??= new Set(await this.list());
    if (this.known.has(file)) return true;
    // Attribute paths can point at files outside the searched folders (or test files).
    return stat(join(this.root, file)).then(
      (s) => s.isFile(),
      () => false,
    );
  }

  async contents(): Promise<Map<string, string>> {
    if (this.texts) return this.texts;
    const files = await this.list();
    this.texts = new Map();
    for (const f of files) {
      const text = await readFile(join(this.root, f), 'utf-8').catch(() => undefined);
      if (text !== undefined) this.texts.set(f, text);
    }
    return this.texts;
  }
}

async function fromRef(
  ref: SourceRef,
  root: string,
  index: SourceIndex,
): Promise<SourceLocation | undefined> {
  const file = normalizeRepoPath(ref.file, root);
  if (!file || !(await index.has(file))) return undefined;
  return { file, line: ref.line, ...(ref.column !== undefined ? { column: ref.column } : {}) };
}

async function resolve(
  finding: Finding,
  hints: SourceHints | null | undefined,
  root: string,
  index: SourceIndex,
): Promise<{ best?: Resolved; candidates: SourceCandidate[] }> {
  // 1. Attribute convention: from the page probe, else from the element's own HTML snippet.
  const attrs = hints?.attributes ?? attributesFromHtml(finding.evidence.html);
  const ref = sourceRefFromAttributes(attrs);
  if (ref) {
    const location = await fromRef(ref, root, index);
    if (location)
      return { best: { location, strategy: 'attribute', confidence: 1 }, candidates: [] };
  }
  // 2. React dev-build debug info.
  if (hints?.react) {
    const r = hints.react;
    const location = await fromRef(
      { file: fileFromReactSource(r.fileName), line: r.lineNumber, column: r.columnNumber },
      root,
      index,
    );
    if (location) {
      const best = {
        location,
        strategy: 'react-debug-source' as const,
        confidence: r.fromStack ? 0.6 : 0.95,
      };
      return { best, candidates: [] };
    }
  }
  // 3. Literal search for id / test id / class / text.
  const clues = cluesFromFinding(finding);
  if (!clues.id && !clues.testId && !clues.classes.length && !clues.text) return { candidates: [] };
  const candidates = scoreCandidates(searchClues(await index.contents(), clues));
  const top = candidates[0];
  return {
    ...(top
      ? {
          best: {
            location: { file: top.file, line: top.line },
            strategy: top.strategy,
            confidence: top.confidence,
          },
        }
      : {}),
    candidates,
  };
}

/** The finding with `evidence.data.cssSource` set. */
function withCssSource(f: Finding, css: CssSource | undefined): Finding {
  if (!css) return f;
  return {
    ...f,
    evidence: {
      ...f.evidence,
      data: { ...f.evidence.data, cssSource: { file: css.file, line: css.line, via: css.via } },
    },
  };
}

/**
 * Best-effort runtime -> source mapping. For each finding without `source`, tries the attribute
 * convention, React debug info (via `hints`), then a literal search for the element's id, test id,
 * class and text. `source` is only set when the confidence reaches `minConfidence` (default 0.8);
 * otherwise the top candidates are kept in `evidence.data.sourceCandidates` for a human. Never
 * guesses a location. Returns new finding objects; inputs are not modified.
 *
 * A finding whose evidence names the CSS rule responsible (engine-keyboard's focus style rules,
 * engine-visual's color rule and layout causes) also gets `evidence.data.cssSource` (`file`,
 * `line`, `via`) when that rule is found in a repo stylesheet (css-rules.ts), whether it has a
 * `source` or not. When the element itself can't be located, that stylesheet line becomes the
 * finding's `source` (strategy `css-rule`): it is where the fix goes. An existing or element
 * `source` is never replaced.
 *
 * A contrast finding whose failing color is the color of a design token in the repo (a CSS custom
 * property, a Sass variable or a W3C Design Tokens JSON token) also gets
 * `evidence.data.designTokens` and a sentence in its fix naming the token (design-tokens.ts).
 */
export async function mapFindingsToSource(
  findings: readonly Finding[],
  repoPath: string,
  options: MapFindingsOptions = {},
): Promise<Finding[]> {
  const min = options.minConfidence ?? 0.8;
  const index = new SourceIndex(repoPath, options.files);
  const cssResolver =
    options.css === false ? undefined : createCssSourceResolver(repoPath, options.css ?? {});
  const tokenOption = options.designTokens;
  let tokens: Promise<DesignTokenIndex | undefined> | undefined;
  const tokenIndex = () =>
    (tokens ??=
      tokenOption === false
        ? Promise.resolve(undefined)
        : typeof tokenOption === 'function'
          ? tokenOption().catch(() => undefined)
          : tokenOption
            ? Promise.resolve(tokenOption)
            : loadDesignTokens(repoPath).catch(() => undefined));
  const out: Finding[] = [];
  for (const original of findings) {
    const ref = cssResolver ? cssRuleRefOf(original) : undefined;
    const css = ref && cssResolver ? await cssResolver(ref, original.page.url) : undefined;
    const styled = withCssSource(original, css);
    const f = isDesignTokenCandidate(styled)
      ? withDesignTokens(styled, await tokenIndex())
      : styled;
    if (f.source) {
      out.push(f);
      continue;
    }
    const { best, candidates } = await resolve(f, await options.hints?.(f), repoPath, index);
    const cssConfidence = css ? CSS_SOURCE_CONFIDENCE[css.via] : 0;
    if (best && best.confidence >= min) {
      out.push({
        ...f,
        source: best.location,
        evidence: {
          ...f.evidence,
          data: {
            ...f.evidence.data,
            sourceMatch: { strategy: best.strategy, confidence: best.confidence },
          },
        },
      });
    } else if (css && cssConfidence >= min) {
      out.push({
        ...f,
        source: { file: css.file, line: css.line },
        evidence: {
          ...f.evidence,
          data: {
            ...f.evidence.data,
            sourceMatch: { strategy: 'css-rule', via: css.via, confidence: cssConfidence },
            ...(candidates.length ? { sourceCandidates: candidates.slice(0, 3) } : {}),
          },
        },
      });
    } else if (candidates.length || best) {
      const list = candidates.length
        ? candidates
        : best
          ? [{ ...best.location, strategy: best.strategy, confidence: best.confidence }]
          : [];
      out.push({
        ...f,
        evidence: {
          ...f.evidence,
          data: { ...f.evidence.data, sourceCandidates: list.slice(0, 3) },
        },
      });
    } else out.push(f);
  }
  return out;
}
