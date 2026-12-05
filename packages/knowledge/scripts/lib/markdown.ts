import { posix } from 'node:path';
import type { CodeExample, FixtureLink } from '../../src/lib/types.ts';

export type FrontmatterValue = string | string[];

const unquote = (v: string) => v.trim().replace(/^(['"])(.*)\1$/, '$2');

/** Parses the small YAML subset our rule docs use: `key: value` and `key: [a, b]`. */
export function parseFrontmatter(source: string): {
  data: Record<string, FrontmatterValue>;
  body: string;
} {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!match) return { data: {}, body: text };
  const data: Record<string, FrontmatterValue> = {};
  for (const line of (match[1] ?? '').split('\n')) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const raw = (kv[2] ?? '').trim();
    const list = /^\[(.*)\]$/.exec(raw);
    data[kv[1] as string] = list
      ? (list[1] ?? '')
          .split(',')
          .map(unquote)
          .filter((v) => v.length > 0)
      : unquote(raw);
  }
  return { data, body: text.slice(match[0].length) };
}

/** Applies `fn` to Markdown text outside fenced code blocks and inline code spans. */
export function mapProse(body: string, fn: (text: string) => string): string {
  let fence: string | undefined;
  return body
    .split('\n')
    .map((line) => {
      const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (marker) {
        if (!fence) fence = marker;
        else if (marker.startsWith(fence)) fence = undefined;
        return line;
      }
      if (fence) return line;
      return line
        .split(/(`[^`]*`)/)
        .map((part) => (part.startsWith('`') ? part : fn(part)))
        .join('');
    })
    .join('\n');
}

export interface Section {
  heading: string;
  body: string;
}

/**
 * Splits Markdown into the text before the first `## ` heading (`intro`, without the `# Title`)
 * and one entry per `## ` section. Headings inside code fences are ignored.
 */
export function splitSections(body: string): {
  title?: string;
  intro: string;
  sections: Section[];
} {
  const lines = body.split('\n');
  let fence: string | undefined;
  let title: string | undefined;
  const intro: string[] = [];
  const sections: Section[] = [];
  let current: Section | undefined;
  for (const line of lines) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence)) fence = undefined;
    }
    const h1 = !fence && !marker ? /^#\s+(.+?)\s*#*\s*$/.exec(line) : null;
    const h2 = !fence && !marker ? /^##\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (h1 && title === undefined && !current && intro.every((l) => !l.trim())) {
      title = h1[1];
      continue;
    }
    if (h2) {
      current = { heading: h2[1] as string, body: '' };
      sections.push(current);
      continue;
    }
    if (current) current.body += `${line}\n`;
    else intro.push(line);
  }
  for (const s of sections) s.body = s.body.trim();
  return { ...(title ? { title } : {}), intro: intro.join('\n').trim(), sections };
}

/** Normalizes a heading for matching: lower case, no backticks or curly quotes. */
export const headingKey = (heading: string) =>
  heading.toLowerCase().replace(/[`*]/g, '').replace(/[‘’]/g, "'").trim();

/** Fenced code blocks in a Markdown section. */
export function codeBlocks(markdown: string): CodeExample[] {
  const out: CodeExample[] = [];
  const re = /^([ \t]*)(`{3,}|~{3,})([^\n`]*)\n([\s\S]*?)\n\1\2[ \t]*$/gm;
  for (const m of markdown.matchAll(re)) {
    out.push({ lang: (m[3] ?? '').trim().split(/\s+/)[0] ?? '', code: m[4] ?? '' });
  }
  return out;
}

const isExternal = (target: string) =>
  /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//');

export interface LinkTargets {
  /** Absolute URL of a repo file online (e.g. a GitHub blob URL). */
  file(repoPath: string): string;
  /** Docs-site URL for a rule doc key ("keyboard/focus-obscured", "static"), if it is one. */
  ruleDoc(repoPath: string): string | undefined;
}

/** Resolves a relative link target in `fromPath` to a normalized repo path and hash. */
export function resolveRelative(fromPath: string, target: string): { path: string; hash: string } {
  const at = target.indexOf('#');
  const rel = at >= 0 ? target.slice(0, at) : target;
  const hash = at >= 0 ? target.slice(at) : '';
  return { path: posix.normalize(posix.join(posix.dirname(fromPath), rel)), hash };
}

/**
 * Makes relative Markdown links absolute so they work wherever the text is shown (an agent, a
 * terminal): rule docs go to the docs site, other repo files to the repository online.
 */
export function absolutizeLinks(markdown: string, fromPath: string, to: LinkTargets): string {
  return mapProse(markdown, (text) =>
    text.replace(
      /\]\(\s*(<[^>]+>|[^)\s]+)(\s+"[^"]*")?\s*\)/g,
      (all, rawTarget: string, title: string | undefined) => {
        const target = rawTarget.replace(/^<|>$/g, '');
        if (isExternal(target) || target.startsWith('#') || target.startsWith('/')) return all;
        const { path, hash } = resolveRelative(fromPath, target);
        const url = to.ruleDoc(path) ?? to.file(path);
        return `](${url}${hash}${title ?? ''})`;
      },
    ),
  );
}

/**
 * Fixture links from an "Examples" section: list items starting "Barrier" are seeded problems,
 * "Correct pattern" ones produce no findings. Only links into `fixtures/` count.
 */
export function fixtureLinks(
  markdown: string,
  fromPath: string,
  fileUrl: (repoPath: string) => string,
): FixtureLink[] {
  const out: FixtureLink[] = [];
  const seen = new Set<string>();
  for (const line of markdown.split('\n')) {
    const item = /^\s*[-*]\s+(.*)$/.exec(line)?.[1];
    if (item === undefined) continue;
    const kind: FixtureLink['kind'] = /^barrier/i.test(item)
      ? 'barrier'
      : /^correct pattern/i.test(item)
        ? 'ok'
        : 'other';
    for (const m of item.matchAll(/\]\(\s*<?([^)\s>]+)>?\s*\)/g)) {
      const target = m[1] as string;
      if (isExternal(target) || target.startsWith('#')) continue;
      const { path } = resolveRelative(fromPath, target);
      if (!path.startsWith('fixtures/') || seen.has(path)) continue;
      seen.add(path);
      out.push({ path, url: fileUrl(path), kind });
    }
  }
  return out;
}

/** "docs/rules/keyboard/keyboard-trap.md" -> "keyboard/keyboard-trap"; ".../static/index.md" -> "static". */
export function docKey(path: string): string {
  return path
    .replace(/^docs\/rules\//, '')
    .replace(/\.md$/, '')
    .replace(/\/index$/, '');
}
