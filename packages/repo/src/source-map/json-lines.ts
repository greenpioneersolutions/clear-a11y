/**
 * A small JSON parser that also records the 1-based line of every object member's key, for
 * design token files (design-tokens.ts), so a token can be reported at its line. Strict JSON only
 * (no comments, no trailing commas). Linear in the input, with a nesting limit, and never a
 * backtracking regex: the files are untrusted repo content.
 */

/** Deepest nesting of objects and arrays accepted. */
export const MAX_JSON_DEPTH = 64;

export interface JsonWithLines {
  value: unknown;
  /** For each parsed object: the line of each of its keys. */
  lines: WeakMap<object, Map<string, number>>;
}

class Cursor {
  i = 0;
  line = 1;
  constructor(readonly s: string) {}
}

class JsonError extends Error {}

function skipSpace(p: Cursor): void {
  while (p.i < p.s.length) {
    const c = p.s[p.i];
    if (c === '\n') {
      p.line++;
      p.i++;
    } else if (c === ' ' || c === '\t' || c === '\r') p.i++;
    else return;
  }
}

function parseString(p: Cursor): string {
  const start = p.i;
  let k = p.i + 1;
  while (k < p.s.length) {
    const c = p.s[k];
    if (c === '\\') k += 2;
    else if (c === '"') break;
    else if (c === '\n') throw new JsonError('line break in a string');
    else k++;
  }
  if (k >= p.s.length) throw new JsonError('unterminated string');
  p.i = k + 1;
  // The slice is one complete JSON string literal: let the platform decode its escapes.
  return JSON.parse(p.s.slice(start, k + 1)) as string;
}

const NUMBER_CHARS = new Set('-+0123456789.eE');

function parseNumber(p: Cursor): number {
  const start = p.i;
  while (p.i < p.s.length && NUMBER_CHARS.has(p.s[p.i] as string)) p.i++;
  const text = p.s.slice(start, p.i);
  const n = text ? Number(text) : NaN;
  if (!Number.isFinite(n)) throw new JsonError('bad number');
  return n;
}

function parseValue(p: Cursor, lines: JsonWithLines['lines'], depth: number): unknown {
  if (depth > MAX_JSON_DEPTH) throw new JsonError('too deep');
  skipSpace(p);
  const c = p.s[p.i];
  if (c === '{') return parseObject(p, lines, depth);
  if (c === '[') return parseArray(p, lines, depth);
  if (c === '"') return parseString(p);
  for (const [word, value] of [
    ['true', true],
    ['false', false],
    ['null', null],
  ] as const) {
    if (p.s.startsWith(word, p.i)) {
      p.i += word.length;
      return value;
    }
  }
  return parseNumber(p);
}

function parseObject(
  p: Cursor,
  lines: JsonWithLines['lines'],
  depth: number,
): Record<string, unknown> {
  p.i++; // {
  // No prototype: a "__proto__" key is an ordinary member, never the object's prototype.
  const obj = Object.create(null) as Record<string, unknown>;
  const keyLines = new Map<string, number>();
  lines.set(obj, keyLines);
  skipSpace(p);
  if (p.s[p.i] === '}') {
    p.i++;
    return obj;
  }
  for (;;) {
    skipSpace(p);
    if (p.s[p.i] !== '"') throw new JsonError('expected a key');
    const line = p.line;
    const key = parseString(p);
    skipSpace(p);
    if (p.s[p.i] !== ':') throw new JsonError('expected a colon');
    p.i++;
    const value = parseValue(p, lines, depth + 1);
    Object.defineProperty(obj, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    keyLines.set(key, line);
    skipSpace(p);
    const next = p.s[p.i];
    p.i++;
    if (next === '}') return obj;
    if (next !== ',') throw new JsonError('expected a comma');
  }
}

function parseArray(p: Cursor, lines: JsonWithLines['lines'], depth: number): unknown[] {
  p.i++; // [
  const out: unknown[] = [];
  skipSpace(p);
  if (p.s[p.i] === ']') {
    p.i++;
    return out;
  }
  for (;;) {
    out.push(parseValue(p, lines, depth + 1));
    skipSpace(p);
    const next = p.s[p.i];
    p.i++;
    if (next === ']') return out;
    if (next !== ',') throw new JsonError('expected a comma');
  }
}

/** Parses JSON text and the line of each object key. Undefined when the text isn't valid JSON. */
export function parseJsonWithLines(text: string): JsonWithLines | undefined {
  const p = new Cursor(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  const lines: JsonWithLines['lines'] = new WeakMap();
  try {
    const value = parseValue(p, lines, 0);
    skipSpace(p);
    if (p.i !== p.s.length) return undefined;
    return { value, lines };
  } catch (err) {
    if (err instanceof JsonError || err instanceof SyntaxError) return undefined;
    throw err;
  }
}
