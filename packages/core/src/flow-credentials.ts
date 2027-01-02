import type { Flow } from './flow.js';

/**
 * Credentials in recorded flows (ADR 0036). A `type` step's value is literal text or exactly one
 * placeholder, resolved when the run starts:
 *
 * - `${env:CLEAR_A11Y_FLOW_NAME}` reads an environment variable. Only `CLEAR_A11Y_FLOW_` names.
 * - `${secret:name}` reads `name` from the local secrets file.
 *
 * Everything here is pure: the environment and the secrets are passed in, nothing reads a file or
 * `process.env`. Errors name placeholders, never values.
 */

/** Environment variable names a flow may read start with this. */
export const FLOW_ENV_PREFIX = 'CLEAR_A11Y_FLOW_';
/** Default path of the local secrets file, relative to the folder the scan runs in. */
export const DEFAULT_FLOW_SECRETS_FILE = '.clear-a11y/secrets.json';
/** What a redacted value is replaced with. */
export const REDACTED = '[redacted]';
/** Values shorter than this are masked in fields but not replaced in free text. */
export const MIN_REDACT_LENGTH = 4;

const MAX_ENV_NAME = 128;
const MAX_SECRET_NAME = 64;
const MAX_SECRET_VALUE = 1000;
// Anchored, one character class each: linear matching (no ReDoS). Lengths are checked first.
const ENV_NAME_RE = /^CLEAR_A11Y_FLOW_[A-Z0-9_]+$/;
const SECRET_NAME_RE = /^[A-Za-z0-9_-]+$/;

export type FlowPlaceholderKind = 'env' | 'secret';

export interface FlowPlaceholder {
  kind: FlowPlaceholderKind;
  name: string;
}

/** A parsed `type` value: literal text (with `$${` unescaped) or one placeholder. */
export type FlowValue =
  | { kind: 'literal'; text: string }
  | { kind: 'env'; name: string }
  | { kind: 'secret'; name: string };

export type ParseFlowValueResult = { ok: true; value: FlowValue } | { ok: false; error: string };

/** The placeholder as written in a flow: `${env:NAME}` or `${secret:name}`. */
export function placeholderText(p: FlowPlaceholder): string {
  return `\${${p.kind}:${p.name}}`;
}

/** Why `name` can't be used in `${env:...}`, or undefined when it can. */
export function flowEnvNameProblem(name: string): string | undefined {
  if (name.length > MAX_ENV_NAME) return `is longer than ${MAX_ENV_NAME} characters`;
  if (!name.startsWith(FLOW_ENV_PREFIX)) {
    return `must start with ${FLOW_ENV_PREFIX}; a flow can read only those environment variables`;
  }
  if (!ENV_NAME_RE.test(name)) {
    return 'may use only upper-case letters, digits and underscores after the prefix';
  }
  return undefined;
}

/** Why `name` can't be used in `${secret:...}`, or undefined when it can. */
export function flowSecretNameProblem(name: string): string | undefined {
  if (name.length === 0) return 'must not be empty';
  if (name.length > MAX_SECRET_NAME) return `is longer than ${MAX_SECRET_NAME} characters`;
  if (!SECRET_NAME_RE.test(name)) return 'may use only letters, digits, dashes and underscores';
  return undefined;
}

/**
 * Parses a `type` step's value. A value that starts with `${` must be exactly one placeholder.
 * In literal text every `$${` stands for `${`, and an unescaped `${` anywhere else is refused, so
 * a typo like `pass${env:X}` can't be typed as it stands. Parsed by hand: no regex over the value.
 */
export function parseFlowValue(raw: string): ParseFlowValueResult {
  if (raw.startsWith('${')) {
    if (!raw.endsWith('}')) {
      return { ok: false, error: 'starts with ${ but is not one placeholder; write $${ for text' };
    }
    const inner = raw.slice(2, -1);
    const colon = inner.indexOf(':');
    if (colon < 0 || inner.includes('}') || inner.includes('{')) {
      return {
        ok: false,
        error:
          'must be exactly one placeholder (${env:NAME} or ${secret:name}) and nothing else; write $${ for text',
      };
    }
    const kind = inner.slice(0, colon);
    const name = inner.slice(colon + 1);
    if (kind === 'env') {
      const problem = flowEnvNameProblem(name);
      if (problem) return { ok: false, error: `placeholder \${env:...}: the name ${problem}` };
      return { ok: true, value: { kind: 'env', name } };
    }
    if (kind === 'secret') {
      const problem = flowSecretNameProblem(name);
      if (problem) return { ok: false, error: `placeholder \${secret:...}: the name ${problem}` };
      return { ok: true, value: { kind: 'secret', name } };
    }
    return {
      ok: false,
      error: `uses an unknown placeholder kind; only \${env:NAME} and \${secret:name} are supported`,
    };
  }
  let text = '';
  let i = 0;
  while (i < raw.length) {
    if (raw.startsWith('$${', i)) {
      text += '${';
      i += 3;
    } else if (raw.startsWith('${', i)) {
      return {
        ok: false,
        error:
          'contains ${ inside text; a placeholder must be the whole value (write $${ for text)',
      };
    } else {
      text += raw[i];
      i++;
    }
  }
  return { ok: true, value: { kind: 'literal', text } };
}

/** A placeholder with the step numbers (from 0) that use it. */
export interface FlowPlaceholderUse extends FlowPlaceholder {
  steps: number[];
}

/** Every placeholder a flow uses, once each, in the order they first appear. */
export function flowPlaceholders(flow: Pick<Flow, 'steps'>): FlowPlaceholderUse[] {
  const byKey = new Map<string, FlowPlaceholderUse>();
  flow.steps.forEach((step, i) => {
    if (step.do !== 'type') return;
    const parsed = parseFlowValue(step.value);
    if (!parsed.ok || parsed.value.kind === 'literal') return;
    const key = `${parsed.value.kind}:${parsed.value.name}`;
    const use = byKey.get(key);
    if (use) use.steps.push(i);
    else byKey.set(key, { kind: parsed.value.kind, name: parsed.value.name, steps: [i] });
  });
  return [...byKey.values()];
}

/** Where values may come from. Pass `process.env` and the secrets file's contents. */
export interface FlowValueSources {
  env: Readonly<Record<string, string | undefined>>;
  /** Names and values from the local secrets file. Omit when there is no file. */
  secrets?: Readonly<Record<string, string>>;
  /**
   * The server's operator list (`CLEAR_A11Y_FLOW_ENVS`): when given, only these env names
   * resolve, and they must still start with `CLEAR_A11Y_FLOW_`.
   */
  allowedEnv?: readonly string[];
  /** false on the server and the remote MCP endpoint: `${secret:}` is refused. Default true. */
  allowSecrets?: boolean;
}

/** Why one placeholder didn't resolve. Never holds a value. */
export interface FlowPlaceholderProblem extends FlowPlaceholder {
  reason: 'missing' | 'not-allowed';
  message: string;
}

export type ResolveFlowValuesResult =
  | {
      ok: true;
      /** The text to type at each `type` step, by step number (from 0). */
      values: ReadonlyMap<number, string>;
      /** Every value resolved from a placeholder, to build the run's redaction set. */
      resolved: ReadonlyArray<{ placeholder: string; value: string }>;
    }
  | { ok: false; problems: FlowPlaceholderProblem[] };

/**
 * Resolves every value a flow types, before its first step (ADR 0036, section 1). If any
 * placeholder is missing or not allowed, nothing resolves: the flow must not start. An empty
 * value counts as missing.
 */
export function resolveFlowValues(
  flow: Pick<Flow, 'steps'>,
  sources: FlowValueSources,
): ResolveFlowValuesResult {
  const problems: FlowPlaceholderProblem[] = [];
  const byPlaceholder = new Map<string, string>();
  const allowSecrets = sources.allowSecrets ?? true;
  for (const use of flowPlaceholders(flow)) {
    const shown = placeholderText(use);
    if (use.kind === 'env') {
      if (flowEnvNameProblem(use.name) !== undefined) {
        problems.push({
          ...pick(use),
          reason: 'not-allowed',
          message: `${shown}: a flow can read only ${FLOW_ENV_PREFIX} variables`,
        });
        continue;
      }
      if (sources.allowedEnv && !sources.allowedEnv.includes(use.name)) {
        problems.push({
          ...pick(use),
          reason: 'not-allowed',
          message: `${shown}: not in this server's list of flow variables (CLEAR_A11Y_FLOW_ENVS)`,
        });
        continue;
      }
      const value = Object.hasOwn(sources.env, use.name) ? sources.env[use.name] : undefined;
      if (typeof value !== 'string' || value === '') {
        problems.push({
          ...pick(use),
          reason: 'missing',
          message: `${shown}: the environment variable ${use.name} is not set`,
        });
        continue;
      }
      byPlaceholder.set(shown, value);
    } else {
      if (!allowSecrets) {
        problems.push({
          ...pick(use),
          reason: 'not-allowed',
          message: `${shown}: secrets files are not available here; use an \${env:${FLOW_ENV_PREFIX}...} placeholder`,
        });
        continue;
      }
      const secrets = sources.secrets;
      const value =
        secrets !== undefined && Object.hasOwn(secrets, use.name) ? secrets[use.name] : undefined;
      if (typeof value !== 'string' || value === '') {
        problems.push({
          ...pick(use),
          reason: 'missing',
          message: `${shown}: "${use.name}" is not in the secrets file`,
        });
        continue;
      }
      byPlaceholder.set(shown, value);
    }
  }
  if (problems.length > 0) return { ok: false, problems };

  const values = new Map<number, string>();
  flow.steps.forEach((step, i) => {
    if (step.do !== 'type') return;
    const parsed = parseFlowValue(step.value);
    if (!parsed.ok) return;
    const v = parsed.value;
    values.set(i, v.kind === 'literal' ? v.text : (byPlaceholder.get(placeholderText(v)) ?? ''));
  });
  const resolved = [...byPlaceholder].map(([placeholder, value]) => ({ placeholder, value }));
  return { ok: true, values, resolved };
}

function pick(p: FlowPlaceholder): FlowPlaceholder {
  return { kind: p.kind, name: p.name };
}

/** The attributes of a field that decide whether it is for a secret. */
export interface FlowFieldInfo {
  type?: string | null;
  autocomplete?: string | null;
}

const SECRET_AUTOCOMPLETE = new Set(['current-password', 'new-password', 'one-time-code']);

/**
 * True when a field is clearly for a secret (ADR 0036, section 1): `<input type="password">`, or
 * an `autocomplete` token of `current-password`, `new-password`, `one-time-code` or a `cc-`
 * payment token.
 */
export function isSecretField(field: FlowFieldInfo): boolean {
  if ((field.type ?? '').trim().toLowerCase() === 'password') return true;
  const autocomplete = (field.autocomplete ?? '').slice(0, 1000).toLowerCase();
  for (const token of autocomplete.split(/\s+/)) {
    if (SECRET_AUTOCOMPLETE.has(token) || token.startsWith('cc-')) return true;
  }
  return false;
}

/**
 * Why a `type` step may not type its value into this field, or undefined when it may. Literal text
 * is refused in password, one-time-code and payment fields: they need a placeholder.
 */
export function literalIntoSecretFieldProblem(
  value: string,
  field: FlowFieldInfo,
): string | undefined {
  const parsed = parseFlowValue(value);
  if (!parsed.ok || parsed.value.kind !== 'literal') return undefined;
  if (!isSecretField(field)) return undefined;
  return 'this field is for a password, one-time code or payment detail; use a placeholder (${env:CLEAR_A11Y_FLOW_...} or ${secret:name}) instead of literal text';
}

/** The run's redaction set (ADR 0036, section 4). */
export interface RedactionSet {
  /** Every resolved value, including short ones: mask the fields they were typed into. */
  readonly fieldValues: readonly string[];
  /** Placeholders whose values are too short to replace in free text (warn about these). */
  readonly shortPlaceholders: readonly string[];
  /** `text` with every value, in every form `redactionForms` lists, replaced by `[redacted]`. */
  redact(text: string): string;
  /**
   * A deep copy of `value` with every string inside it redacted: in values and in object and Map
   * keys, through arrays, plain objects, Maps, Sets and Errors. Keys that become the same keep
   * apart as `[redacted]`, `[redacted]#2`. Class instances come out as plain data (their `toJSON()`
   * or own properties); dates are copied and binary data is left as it is.
   */
  redactDeep<T>(value: T): T;
}

/** `value` with the five characters HTML escapes replaced by their entities. */
function htmlEscaped(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * `value` serialized as a CSS identifier, exactly as `CSS.escape` does (CSSOM, "serialize an
 * identifier"): NUL becomes U+FFFD; U+0001 to U+001F and U+007F become a hex escape with a
 * trailing space (`\1 `); ASCII letters, digits, `-`, `_` and code points from U+0080 stay as they
 * are; anything else gets a backslash (`\.`, `\@`, `\ `). With `leading` (the default) the value
 * starts the identifier, as in `#1234abcd!`: a first digit, or a digit after a first `-`, becomes
 * a hex escape (`\31 234abcd\!`), and a lone `-` becomes `\-`. Pass `leading: false` for a value
 * inside an identifier (`#account-1234`), where digits stay as they are. Built one code unit at a
 * time, no regex. Pure.
 */
export function cssEscapeIdentifier(value: string, leading = true): string {
  let out = '';
  const first = value.charCodeAt(0);
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    const isDigit = c >= 0x30 && c <= 0x39;
    if (c === 0) out += '\uFFFD';
    else if ((c >= 0x01 && c <= 0x1f) || c === 0x7f) out += `\\${c.toString(16)} `;
    else if (leading && isDigit && (i === 0 || (i === 1 && first === 0x2d))) {
      out += `\\${c.toString(16)} `;
    } else if (leading && i === 0 && c === 0x2d && value.length === 1) out += '\\-';
    else if (
      c >= 0x80 ||
      c === 0x2d ||
      c === 0x5f ||
      isDigit ||
      (c >= 0x41 && c <= 0x5a) ||
      (c >= 0x61 && c <= 0x7a)
    ) {
      out += value.charAt(i);
    } else out += `\\${value.charAt(i)}`;
  }
  return out;
}

/**
 * The CSS-escaped forms of `value` in selectors: at the start of an identifier and inside one
 * (`cssEscapeIdentifier`), each also without the trailing space of a final hex escape (a selector
 * trimmed at the end of a message), and each with its backslashes doubled, as a selector quoted
 * in a JSON or JavaScript string shows it. Only forms that differ from the value itself. Pure.
 */
function cssEscapedForms(value: string): string[] {
  const forms = new Set<string>();
  for (const escaped of [cssEscapeIdentifier(value), cssEscapeIdentifier(value, false)]) {
    if (escaped === value) continue;
    forms.add(escaped);
    if (escaped.endsWith(' ')) forms.add(escaped.slice(0, -1));
  }
  for (const form of [...forms]) {
    if (form.includes('\\')) forms.add(form.replace(/\\/g, '\\\\'));
  }
  return [...forms];
}

/**
 * The forms a value can take in page text, URLs, markup and selectors, case-folded (`foldCase`):
 * as typed, URL-encoded, form-encoded (`+` for spaces), HTML-escaped, with runs of spaces
 * collapsed (as `innerText` and our snippets print them), and CSS-escaped as `CSS.escape` puts it
 * in a selector built from an `id` or class that holds the value (`cssEscapedForms`). Pure.
 */
export function redactionForms(value: string): string[] {
  const forms = new Set<string>([value]);
  try {
    const encoded = encodeURIComponent(value);
    forms.add(encoded);
    forms.add(encoded.replace(/%20/g, '+'));
    // RFC 3986 strict and HTML form encoding (`URLSearchParams`) also encode ! ' ( ) * and ~.
    const strict = encoded.replace(
      /[!'()*~]/g,
      (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    forms.add(strict);
    forms.add(strict.replace(/%20/g, '+'));
    forms.add(new URLSearchParams({ v: value }).toString().slice(2));
  } catch {
    // A lone surrogate can't be URL-encoded; the other forms are still redacted.
  }
  forms.add(htmlEscaped(value));
  forms.add(htmlEscaped(value).replace(/&#39;/g, '&#x27;'));
  const collapsed = value.trim().replace(/\s+/g, ' ');
  if (collapsed.length >= MIN_REDACT_LENGTH) forms.add(collapsed);
  for (const form of cssEscapedForms(value)) forms.add(form);
  return [...new Set([...forms].map(foldCase))];
}

/**
 * `text` lower-cased one character at a time, keeping its length: a character whose lower case
 * is longer (`İ` becomes `i` plus a combining dot) keeps only the first letter of it, or itself
 * when that letter isn't a whole character. Matching folded text against folded values ignores
 * case and keeps every index of the folded text an index of the original. Pure.
 */
export function foldCase(text: string): string {
  let out = '';
  for (const ch of text) {
    const lower = ch.toLowerCase();
    if (lower.length === ch.length) out += lower;
    else if (ch.length === 1 && !isSurrogate(lower.charCodeAt(0))) out += lower.charAt(0);
    else out += ch;
  }
  return out;
}

function isSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdfff;
}

/** The HTML entities markup uses for the characters it escapes, by name. */
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** One entity at the sticky position: a name above, a decimal or a hex code point. */
const ENTITY = /&(?:([A-Za-z]{2,4})|#(\d{1,7})|#[xX]([0-9A-Fa-f]{1,6}));/y;

/**
 * `text` with its HTML entities (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;` and numeric ones)
 * decoded, and for each code unit of the result the span of `text` it came from (`starts[k]` to
 * `ends[k]`), so a match in the decoded text replaces the original characters. Markup mixes
 * escaped and raw characters (`outerHTML` leaves `'` raw in attributes), which no single escaped
 * form of a value covers. Pure.
 */
export function decodeEntities(text: string): {
  decoded: string;
  starts: number[];
  ends: number[];
} {
  let decoded = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let i = 0;
  while (i < text.length) {
    let chunk = text.charAt(i);
    let next = i + 1;
    if (chunk === '&') {
      ENTITY.lastIndex = i;
      const m = ENTITY.exec(text);
      if (m) {
        let ch: string | undefined;
        if (m[1] !== undefined) ch = NAMED_ENTITIES[m[1].toLowerCase()];
        else {
          const cp =
            m[2] !== undefined ? Number.parseInt(m[2], 10) : Number.parseInt(m[3] ?? '', 16);
          if (cp > 0 && cp <= 0x10ffff && !isSurrogate(cp)) ch = String.fromCodePoint(cp);
        }
        if (ch !== undefined) {
          chunk = ch;
          next = i + m[0].length;
        }
      }
    }
    for (let k = 0; k < chunk.length; k++) {
      starts.push(i);
      ends.push(next);
    }
    decoded += chunk;
    i = next;
  }
  return { decoded, starts, ends };
}

/** Text that ends with an ellipsis: a snippet cut at a length cap. */
const ELLIPSES = ['…', '...'];

/**
 * Builds the redaction set from the values a run resolved. Values shorter than 4 characters are
 * still listed for field masking but are not replaced in free text. Every form of each value
 * (`redactionForms`) is matched ignoring case, since CSS `text-transform` changes the case of
 * `innerText`. Replacement is one left-to-right pass that tries longer forms first, so a value
 * inside another is never half-replaced and `[redacted]` itself is never rewritten. A text cut at
 * a length cap (it ends with an ellipsis) whose end is the start of a value, at least 4
 * characters of it, has that end replaced too. No regex is built from a value.
 */
export function createRedactionSet(
  resolved: ReadonlyArray<{ placeholder: string; value: string }>,
): RedactionSet {
  const fieldValues = [...new Set(resolved.map((r) => r.value).filter((v) => v !== ''))];
  const shortPlaceholders = resolved
    .filter((r) => r.value !== '' && r.value.length < MIN_REDACT_LENGTH)
    .map((r) => r.placeholder);
  const needles = new Set<string>();
  for (const v of fieldValues) {
    if (v.length < MIN_REDACT_LENGTH) continue;
    for (const form of redactionForms(v)) if (form.length >= MIN_REDACT_LENGTH) needles.add(form);
  }
  const sorted = [...needles].sort((a, b) => b.length - a.length);

  /** Where a cut-off start of a value begins at the end of `core` (case-folded), or -1. */
  const cutValueStart = (core: string): number => {
    if (core.length < MIN_REDACT_LENGTH) return -1;
    const last = core.slice(-MIN_REDACT_LENGTH);
    let best = -1;
    for (const n of sorted) {
      for (let j = n.indexOf(last); j >= 0; j = n.indexOf(last, j + 1)) {
        const k = j + MIN_REDACT_LENGTH;
        if (k > core.length) break;
        if (core.endsWith(n.slice(0, k))) {
          const start = core.length - k;
          if (best < 0 || start < best) best = start;
        }
      }
    }
    return best;
  };

  /** The first (longest) needle `hay` holds at `i`, or undefined. */
  const needleAt = (hay: string, i: number): string | undefined =>
    sorted.find((n) => hay.startsWith(n, i));

  const redact = (text: string): string => {
    if (sorted.length === 0) return text;
    // Same length as `text`, so its indexes are the text's.
    const hay = foldCase(text);
    // The text with its entities decoded, for markup that mixes escaped and raw characters.
    const { decoded, starts, ends } = decodeEntities(text);
    const decodedHay = decoded.length === text.length ? undefined : foldCase(decoded);
    /** Decoded index of each original index where a decoded character starts. */
    const decodedAt = new Map<number, number>();
    if (decodedHay !== undefined) {
      for (let k = decoded.length - 1; k >= 0; k--) decodedAt.set(starts[k] ?? 0, k);
    }
    const ellipsis = ELLIPSES.find((e) => hay.endsWith(e));
    const tail = ellipsis ? cutValueStart(hay.slice(0, hay.length - ellipsis.length)) : -1;
    if (
      tail < 0 &&
      !sorted.some((n) => hay.includes(n) || (decodedHay !== undefined && decodedHay.includes(n)))
    ) {
      return text;
    }
    const coreEnd = text.length - (ellipsis?.length ?? 0);
    let out = '';
    let i = 0;
    let plainStart = 0;
    while (i < text.length) {
      const hit = needleAt(hay, i);
      let end = hit !== undefined ? i + hit.length : -1;
      const k = decodedAt.get(i);
      if (decodedHay !== undefined && k !== undefined) {
        const decodedHit = needleAt(decodedHay, k);
        const decodedEnd =
          decodedHit !== undefined ? (ends[k + decodedHit.length - 1] ?? text.length) : -1;
        if (decodedEnd > end) end = decodedEnd;
      }
      if (end > i) {
        out += text.slice(plainStart, i) + REDACTED;
        i = end;
        plainStart = i;
        continue;
      }
      if (ellipsis && tail >= 0 && i >= tail && i < coreEnd) {
        return out + text.slice(plainStart, i) + REDACTED + ellipsis;
      }
      i++;
    }
    return out + text.slice(plainStart);
  };

  const redactDeep = <T>(value: T): T => walk(value, redact, new WeakMap()) as T;

  return { fieldValues, shortPlaceholders, redact, redactDeep };
}

/**
 * A deep copy of `value` with every string redacted, in values and in keys (ADR 0036, section 4).
 * Findings and the scan result are JSON data, so everything comes out as what `JSON.stringify`
 * would write, except that the types below are kept:
 * - strings are redacted; other primitives and functions are returned as they are;
 * - arrays and plain objects are copied; object keys are redacted too, and keys that become the
 *   same after redaction are all kept (`[redacted]`, `[redacted]#2`, in the original order);
 * - a Map becomes a new Map with its keys and values walked (string keys as object keys are); a Set
 *   becomes a new Set with its values walked (strings that become the same are kept apart the same
 *   way, so the Set keeps its size);
 * - a Date is copied: it holds a number, never text;
 * - binary data (an ArrayBuffer, a Buffer, a typed array, a DataView) is returned unchanged:
 *   nothing in a scan decodes it as text, screenshots are masked when they are taken, and
 *   replacing bytes would corrupt an image without proving the value is gone;
 * - a RegExp is returned unchanged unless its text holds a value, when it becomes the redacted
 *   text (`/[redacted]/i`): a redacted pattern could fail to compile or match something else;
 * - an Error is copied with the same prototype, its own `name`, `message`, `stack` and `cause`
 *   redacted (they aren't enumerable, so a plain walk would miss them);
 * - a boxed string, number or boolean becomes its primitive, redacted;
 * - any other object (a class instance) becomes a plain object: its `toJSON()` result when it has
 *   one (a URL becomes its redacted `href`), otherwise its own enumerable properties, walked.
 * An object met again (shared, or a cycle) maps to the same copy, so a cycle stays a cycle and the
 * walk ends.
 */
function walk(
  value: unknown,
  redact: (s: string) => string,
  seen: WeakMap<object, unknown>,
): unknown {
  if (typeof value === 'string') return redact(value);
  if (typeof value !== 'object' || value === null) return value;
  const known = seen.get(value);
  if (known !== undefined) return known;
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    seen.set(value, out);
    for (const item of value) out.push(walk(item, redact, seen));
    return out;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) {
    const out: Record<string, unknown> = {};
    seen.set(value, out);
    copyEntries(value, out, redact, seen);
    return out;
  }
  if (value instanceof Map) return walkMap(value, redact, seen);
  if (value instanceof Set) return walkSet(value, redact, seen);
  if (value instanceof Date) {
    const out = new Date(value.getTime());
    seen.set(value, out);
    return out;
  }
  if (isBinary(value)) return value;
  if (value instanceof RegExp) {
    const text = String(value);
    const redacted = redact(text);
    return redacted === text ? value : redacted;
  }
  if (value instanceof Error) return walkError(value, redact, seen);
  if (value instanceof String || value instanceof Number || value instanceof Boolean) {
    return walk(value.valueOf(), redact, seen);
  }
  const toJSON: unknown = (value as { toJSON?: unknown }).toJSON;
  if (typeof toJSON === 'function') {
    let json: unknown = value;
    try {
      json = (toJSON as () => unknown).call(value);
    } catch {
      // Fall back to the own properties below.
    }
    if (json !== value) {
      const out = walk(json, redact, seen);
      if (typeof out === 'object' && out !== null) seen.set(value, out);
      return out;
    }
  }
  const out: Record<string, unknown> = {};
  seen.set(value, out);
  copyEntries(value, out, redact, seen);
  return out;
}

/** Binary data: returned unchanged by `walk` (see there). */
function isBinary(value: object): boolean {
  return (
    ArrayBuffer.isView(value) ||
    value instanceof ArrayBuffer ||
    (typeof SharedArrayBuffer !== 'undefined' && value instanceof SharedArrayBuffer)
  );
}

/**
 * The redacted form of each of `names` (distinct strings, such as an object's keys), kept
 * distinct: a name redaction didn't change keeps its place, and a redacted name that is taken gets
 * the first free `#2`, `#3`, ... suffix, in the order given.
 */
function redactNames(names: readonly string[], redact: (s: string) => string): string[] {
  const out = names.map(redact);
  if (out.every((name, i) => name === names[i])) return out;
  const taken = new Set(out.filter((name, i) => name === names[i]));
  return out.map((name, i) => {
    if (name === names[i]) return name;
    let unique = name;
    for (let n = 2; taken.has(unique); n++) unique = `${name}#${n}`;
    taken.add(unique);
    return unique;
  });
}

/** Copies the own enumerable properties of `from` into `to`, keys and values redacted. */
function copyEntries(
  from: object,
  to: Record<string, unknown>,
  redact: (s: string) => string,
  seen: WeakMap<object, unknown>,
): void {
  const entries = Object.entries(from);
  const keys = redactNames(
    entries.map(([k]) => k),
    redact,
  );
  entries.forEach(([, v], i) => {
    const key = keys[i] ?? '';
    const copy = walk(v, redact, seen);
    // A `__proto__` key (from JSON.parse) is data: assigning it would set the prototype.
    if (key === '__proto__') {
      Object.defineProperty(to, key, {
        value: copy,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } else to[key] = copy;
  });
}

function walkMap(
  value: Map<unknown, unknown>,
  redact: (s: string) => string,
  seen: WeakMap<object, unknown>,
): Map<unknown, unknown> {
  const out = new Map<unknown, unknown>();
  seen.set(value, out);
  const entries = [...value.entries()];
  const names = redactNames(
    entries.flatMap(([k]) => (typeof k === 'string' ? [k] : [])),
    redact,
  );
  let s = 0;
  for (const [k, v] of entries) {
    const key = typeof k === 'string' ? names[s++] : walk(k, redact, seen);
    out.set(key, walk(v, redact, seen));
  }
  return out;
}

function walkSet(
  value: Set<unknown>,
  redact: (s: string) => string,
  seen: WeakMap<object, unknown>,
): Set<unknown> {
  const out = new Set<unknown>();
  seen.set(value, out);
  const items = [...value];
  const names = redactNames(
    items.flatMap((item) => (typeof item === 'string' ? [item] : [])),
    redact,
  );
  let s = 0;
  for (const item of items)
    out.add(typeof item === 'string' ? names[s++] : walk(item, redact, seen));
  return out;
}

function walkError(
  value: Error,
  redact: (s: string) => string,
  seen: WeakMap<object, unknown>,
): Error {
  const out = Object.create(Object.getPrototypeOf(value) as object | null) as Error;
  seen.set(value, out);
  for (const prop of ['name', 'message', 'stack', 'cause']) {
    if (!Object.hasOwn(value, prop)) continue;
    // V8 makes `stack` an accessor: read it, and store the redacted text as a plain property.
    const text: unknown = (value as unknown as Record<string, unknown>)[prop];
    Object.defineProperty(out, prop, {
      value: walk(text, redact, seen),
      enumerable: false,
      writable: true,
      configurable: true,
    });
  }
  copyEntries(value, out as unknown as Record<string, unknown>, redact, seen);
  return out;
}

export type ParseSecretsResult =
  { ok: true; secrets: Record<string, string> } | { ok: false; error: string };

/**
 * Parses the secrets file's text: a JSON object of names to string values. When `keep` is given,
 * only those names are kept, so the rest never stay in memory (ADR 0036, section 2). Errors name
 * keys, never values. Reading the file, and its git and permission checks, are the caller's job.
 */
export function parseSecretsFile(text: string, keep?: readonly string[]): ParseSecretsResult {
  if (text.length > 256 * 1024)
    return { ok: false, error: 'the secrets file is larger than 256 KiB' };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // The parser's message can quote part of the file, so it isn't passed on.
    return { ok: false, error: 'the secrets file is not valid JSON' };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'the secrets file must be a JSON object of names and values' };
  }
  const secrets: Record<string, string> = {};
  for (const [name, v] of Object.entries(value)) {
    if (keep && !keep.includes(name)) continue;
    const problem = flowSecretNameProblem(name);
    if (problem) {
      return { ok: false, error: `secret name ${JSON.stringify(name.slice(0, 64))} ${problem}` };
    }
    if (typeof v !== 'string') {
      return { ok: false, error: `secret "${name}" must be a string` };
    }
    if (v.length > MAX_SECRET_VALUE) {
      return { ok: false, error: `secret "${name}" is longer than ${MAX_SECRET_VALUE} characters` };
    }
    secrets[name] = v;
  }
  return { ok: true, secrets };
}

/**
 * Why a secrets file with these permission bits must not be read, or undefined when it may: on
 * macOS and Linux, a file other users can read or write is refused, like `ssh` does with keys.
 * Pass `stat.mode`; skip this check on Windows.
 */
export function secretsFileModeProblem(
  mode: number,
  path = DEFAULT_FLOW_SECRETS_FILE,
): string | undefined {
  if ((mode & 0o077) === 0) return undefined;
  const octal = (mode & 0o777).toString(8).padStart(3, '0');
  return `${path} can be read or changed by other users (mode ${octal}); run \`chmod 600 ${path}\``;
}
