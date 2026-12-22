/**
 * TypeScript in a Svelte `<script lang="ts">` block turned into JavaScript by blanking the types
 * out, so the Svelte 4 compiler (which reads only JavaScript) can analyse a component's markup
 * with its variables still declared (`bind:value={quantity}` needs `let quantity`). Every type is
 * replaced by spaces, so offsets, lines and columns stay where they were. Parsed in memory with
 * typescript-eslint, the parser the lint layer already uses: nothing in the script runs.
 */
import tseslint from 'typescript-eslint';
import type { AstNode } from '../element.js';
import { walk } from '../page-title/ast.js';

type Range = [number, number];

const rangeOf = (node: AstNode | undefined | null): Range | undefined =>
  Array.isArray(node?.range) ? (node.range as Range) : undefined;

/** Nodes that are types and nothing else: removed whole. */
const TYPE_ONLY = new Set([
  'TSTypeAnnotation',
  'TSTypeParameterDeclaration',
  'TSTypeParameterInstantiation',
  'TSInterfaceDeclaration',
  'TSTypeAliasDeclaration',
  'TSDeclareFunction',
]);

/** TypeScript that has a run-time meaning, so it can't be blanked: the caller falls back. */
const NOT_STRIPPABLE = new Set([
  'TSEnumDeclaration',
  'TSModuleDeclaration',
  'TSParameterProperty',
  'TSImportEqualsDeclaration',
  'TSExportAssignment',
  'Decorator',
]);

/** The ranges of `code` that are TypeScript types, or undefined when it can't be stripped. */
export function typeRanges(code: string): Range[] | undefined {
  let ast: AstNode;
  try {
    ast = (
      tseslint.parser as unknown as {
        parseForESLint: (c: string, o: unknown) => { ast: AstNode };
      }
    ).parseForESLint(code, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      range: true,
      filePath: 'component.ts',
    }).ast;
  } catch {
    return undefined;
  }
  const ranges: Range[] = [];
  let ok = true;
  walk(ast, (node) => {
    if (!ok) return false;
    const type = String(node.type);
    const range = rangeOf(node);
    if (NOT_STRIPPABLE.has(type)) {
      ok = false;
      return false;
    }
    if (!range) return true;
    if (TYPE_ONLY.has(type)) {
      ranges.push(range);
      return false;
    }
    // `import type …`, `export type { … }`, `export interface …`.
    if (
      (type === 'ImportDeclaration' && node.importKind === 'type') ||
      (type === 'ExportNamedDeclaration' &&
        (node.exportKind === 'type' || TYPE_ONLY.has(String(node.declaration?.type))))
    ) {
      ranges.push(range);
      return false;
    }
    // `import { type U, V }`: the specifier and the comma after it.
    if ((type === 'ImportSpecifier' || type === 'ExportSpecifier') && node.importKind === 'type') {
      let end = range[1];
      while (end < code.length && /\s/.test(code.charAt(end))) end++;
      ranges.push([range[0], code.charAt(end) === ',' ? end + 1 : range[1]]);
      return false;
    }
    if (type === 'TSAsExpression' || type === 'TSSatisfiesExpression') {
      const inner = rangeOf(node.expression as AstNode);
      if (inner) ranges.push([inner[1], range[1]]);
      return true;
    }
    if (type === 'TSNonNullExpression') {
      ranges.push([range[1] - 1, range[1]]);
      return true;
    }
    // `a?: number`: the question mark (its annotation is blanked on its own).
    if (type === 'Identifier' && node.optional === true) {
      const name = String(node.name ?? '');
      const q = code.indexOf('?', range[0] + name.length);
      if (q >= 0 && q < range[1]) ranges.push([q, q + 1]);
      return true;
    }
    // `let x!: number`: the definite-assignment mark.
    if (type === 'VariableDeclarator' && node.definite === true) {
      const id = rangeOf(node.id as AstNode);
      const bang = id ? code.indexOf('!', id[0]) : -1;
      if (id && bang >= 0 && bang < id[1]) ranges.push([bang, bang + 1]);
      return true;
    }
    // Class member modifiers (`private x`, `readonly y`) and `abstract` are left: rare in
    // components, and the caller falls back when the compiler rejects them.
    return true;
  });
  return ok ? ranges : undefined;
}

/** `code` with every TypeScript type replaced by spaces, or undefined when it can't be stripped. */
export function stripTypes(code: string): string | undefined {
  const ranges = typeRanges(code);
  if (!ranges) return undefined;
  const chars = code.split('');
  for (const [start, end] of ranges)
    for (let i = Math.max(0, start); i < Math.min(end, chars.length); i++)
      if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
  return chars.join('');
}
