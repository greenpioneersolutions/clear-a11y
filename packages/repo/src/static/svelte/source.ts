/**
 * Prepares a `.svelte` file's text for the compiler. Every change keeps each character's offset,
 * line and column, so the compiler's positions point at the file as written. Pure, linear scans by
 * hand: the text is untrusted, so no regex runs over it except fixed-string global replaces.
 */

/** Same length as "svelte-ignore", so offsets don't move. */
const NEUTRAL_IGNORE = 'svelte-unseen';

/**
 * `<!-- svelte-ignore a11y_… -->` comments, which silence the compiler's warnings, made inert: a
 * repo can't hide barriers from an audit (the ESLint layers ignore `eslint-disable` comments the
 * same way).
 */
export function neutralizeSvelteIgnores(code: string): string {
  return code.replace(/svelte-ignore/g, NEUTRAL_IGNORE);
}

/** Every character but line breaks as a space. */
const blank = (text: string): string => text.replace(/[^\r\n]/g, ' ');

const isTagNameEnd = (c: string) =>
  c === '>' || c === '/' || c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';

/**
 * `code` with the contents of every `<tag …>…</tag>` block (`style` or `script`) replaced by
 * `map(contents, startTag)`, which must keep the length and the line breaks; undefined when `map`
 * gives up on a block. Tags are kept.
 */
export function mapBlocks(
  code: string,
  tag: 'style' | 'script',
  map: (contents: string, startTag: string) => string | undefined,
): string | undefined {
  const open = `<${tag}`;
  const close = `</${tag}`;
  let out = '';
  let from = 0;
  for (;;) {
    let start = code.indexOf(open, from);
    // Skip `<styles>`, `<script-x>` and similar: the tag name must end right there.
    while (start >= 0 && !isTagNameEnd(code.charAt(start + open.length)))
      start = code.indexOf(open, start + open.length);
    if (start < 0) break;
    const tagEnd = code.indexOf('>', start + open.length);
    if (tagEnd < 0) break;
    const end = code.indexOf(close, tagEnd + 1);
    if (end < 0) break;
    const contents = code.slice(tagEnd + 1, end);
    const mapped = map(contents, code.slice(start, tagEnd + 1));
    if (mapped === undefined || mapped.length !== contents.length) return undefined;
    out += code.slice(from, tagEnd + 1) + mapped;
    from = end;
  }
  return out + code.slice(from);
}

/**
 * The contents of every `<tag …>…</tag>` block blanked out, tags kept. Accessibility warnings come
 * from the markup, so blanking styles avoids compile errors on preprocessor languages
 * (`<style lang="scss">`), and blanking scripts lets a compiler that can't read the script still
 * read the markup.
 */
export function blankBlocks(code: string, tag: 'style' | 'script'): string {
  return mapBlocks(code, tag, blank) ?? code;
}

/** A start tag that says its script is TypeScript (`lang="ts"`, `lang='typescript'`). */
export function isTypeScriptTag(startTag: string): boolean {
  const t = startTag.toLowerCase();
  return ['lang="ts"', "lang='ts'", 'lang="typescript"', "lang='typescript'", 'lang=ts'].some((s) =>
    t.includes(s),
  );
}

/** How much of the scripts the compiler gets. */
export type ScriptMode = 'as-is' | 'strip-types' | 'blank';

/**
 * What the compiler reads: ignore comments made inert, styles blanked, and the scripts as written,
 * with TypeScript types blanked out (`stripTypes`), or blanked. Undefined when the scripts can't
 * be read that way.
 */
export function prepareSvelteSource(
  code: string,
  mode: ScriptMode = 'as-is',
  stripTypes?: (script: string) => string | undefined,
): string | undefined {
  const base = blankBlocks(neutralizeSvelteIgnores(code), 'style');
  if (mode === 'blank') return blankBlocks(base, 'script');
  if (mode === 'strip-types') {
    let changed = false;
    const out = mapBlocks(base, 'script', (contents, startTag) => {
      if (!isTypeScriptTag(startTag) || !stripTypes) return contents;
      changed = true;
      return stripTypes(contents);
    });
    // Nothing to strip: the as-is attempt already read these scripts.
    return changed ? out : undefined;
  }
  return base;
}
