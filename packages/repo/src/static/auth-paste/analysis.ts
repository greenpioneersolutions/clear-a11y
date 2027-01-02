/**
 * Paste blocked on password and code fields, read from source (WCAG 3.3.8, failure F109, #232):
 * which fields are password or one-time-code fields, and whether a paste handler cancels the paste
 * without reading what was pasted. Pure: ESTree and vue-eslint-parser nodes in, plain data out, so
 * it is unit-tested without ESLint.
 */
import { COMPUTED, type AstNode, type ElementInfo } from '../element.js';
import { memberPath, type FunctionIndex } from '../context-change/handlers.js';

/** What a secret field asks for: a password, or a one-time code (SMS, email, authenticator app). */
export type SecretField = 'password' | 'one-time-code';

/**
 * Field components read like an `<input>`, by the last part of their name (`Form.Input`): the
 * same exact names the input-purpose rules read. A repo's own `PasswordField` is not read.
 */
const FIELD_COMPONENTS: ReadonlySet<string> = new Set(['Input', 'TextField', 'Field']);

/** `type` values a password or code can be typed into. */
const TEXT_TYPES: ReadonlySet<string> = new Set(['text', 'password', 'tel', 'number']);

/** Words that name a password. Matched inside a longer word too (`newpassword`). */
const PASSWORD_PARTS = ['password', 'passwd', 'passcode'];
/** Words that name a password or a one-time code only as a whole word (`pwd`, not `pwdx`). */
const PASSWORD_WORDS: ReadonlySet<string> = new Set(['pwd']);
const CODE_WORDS: ReadonlySet<string> = new Set([
  'otp',
  'totp',
  'hotp',
  'mfa',
  '2fa',
  'onetimecode',
]);
/**
 * Words that make "code" a sign-in code (and not a promo, postal or discount code). Not
 * "security": engine-at reads a "security code" as a payment card's (`cc-csc`), which is not a
 * sign-in step.
 */
const CODE_QUALIFIERS: ReadonlySet<string> = new Set([
  'verification',
  'verify',
  'auth',
  'authentication',
  'sms',
  'login',
  'signin',
  'onetime',
  'confirmation',
  'confirm',
  'access',
  'otp',
  '2fa',
  'mfa',
]);
/** Words of a payment card field: its "security code" is not a sign-in step. */
const CARD_WORDS: ReadonlySet<string> = new Set(['card', 'cvc', 'cvv', 'csc', 'credit', 'cc']);

/** Longest attribute value read for words: names and labels are short. */
const MAX_WORDS_INPUT = 200;

const isLower = (c: string) => c >= 'a' && c <= 'z';
const isUpper = (c: string) => c >= 'A' && c <= 'Z';
const isDigit = (c: string) => c >= '0' && c <= '9';

/**
 * The words of a name, id or label, lowercased: camelCase, PascalCase, kebab-case, snake_case and
 * spaces are split (`otpCode`, `OTPCode`, `sms-code`, `auth_code` -> two words each). Digits stay
 * in their word (`2fa`, `2FA`). Parsed by hand, one pass, and at most `MAX_WORDS_INPUT` characters.
 */
export function wordsOf(value: string): string[] {
  const s = value.slice(0, MAX_WORDS_INPUT);
  const words: string[] = [];
  let word = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i);
    const alnum = isLower(c) || isUpper(c) || isDigit(c);
    if (!alnum) {
      if (word) words.push(word.toLowerCase());
      word = '';
      continue;
    }
    const prev = s.charAt(i - 1);
    const next = s.charAt(i + 1);
    // A capital starts a word after a small letter (`otpCode`), or ends a run of capitals when a
    // small letter follows it (`OTPCode` -> OTP, Code). After a digit it doesn't (`2FA`).
    const boundary =
      word !== '' && isUpper(c) && (isLower(prev) || (isUpper(prev) && isLower(next)));
    if (boundary) {
      words.push(word.toLowerCase());
      word = '';
    }
    word += c;
  }
  if (word) words.push(word.toLowerCase());
  return words;
}

/** What the words of a field's name, id or label say it asks for, if a secret. */
export function secretFromWords(words: readonly string[]): SecretField | undefined {
  if (words.some((w) => CARD_WORDS.has(w))) return undefined;
  // Pairs written as two words: "one time", "sign in", "log in".
  const joined = words.slice(1).map((w, i) => `${words[i]}${w}`);
  const all = [...words, ...joined];
  if (all.some((w) => CODE_WORDS.has(w))) return 'one-time-code';
  if (words.some((w) => PASSWORD_WORDS.has(w) || PASSWORD_PARTS.some((p) => w.includes(p))))
    return 'password';
  if (words.includes('code') && all.some((w) => CODE_QUALIFIERS.has(w))) return 'one-time-code';
  return undefined;
}

/** A literal attribute value (either spelling), undefined when absent or computed. */
function literal(info: ElementInfo, ...names: string[]): string | undefined {
  for (const n of names) {
    const v = info.attributes[n];
    if (typeof v === 'string' && v !== COMPUTED) return v;
  }
  return undefined;
}

/** The last part of a JSX name: `Form.Input` -> "Input". */
const baseName = (tag: string) => tag.slice(tag.lastIndexOf('.') + 1);

/** Keys that never lead to child nodes (or lead back up). */
const SKIP_KEYS = new Set(['parent', 'loc', 'range', 'tokens', 'comments', 'sourceSpan']);

/** Calls `visit` on every object node directly below `node`. */
function eachChild(node: AstNode, visit: (child: AstNode) => void): void {
  for (const [key, value] of Object.entries(node)) {
    if (SKIP_KEYS.has(key) || !value || typeof value !== 'object') continue;
    if (Array.isArray(value)) {
      for (const v of value) if (v && typeof v === 'object' && typeof v.type === 'string') visit(v);
    } else if (typeof (value as AstNode).type === 'string') visit(value as AstNode);
  }
}

/** The expression bound to a computed attribute: JSX `type={…}` or Vue `:type="…"`. */
function boundExpression(node: AstNode, name: string): AstNode | undefined {
  for (const attr of (node.attributes ?? node.startTag?.attributes ?? []) as AstNode[]) {
    if (attr.type === 'JSXAttribute' && attr.name?.type === 'JSXIdentifier') {
      if (String(attr.name.name) !== name) continue;
      const v = attr.value as AstNode | null;
      if (v?.type === 'JSXExpressionContainer') return v.expression as AstNode;
    } else if (attr.directive && attr.key?.name?.name === 'bind') {
      const arg = attr.key.argument as AstNode | null;
      if (arg?.type === 'VIdentifier' && String(arg.rawName ?? arg.name) === name)
        return (attr.value?.expression as AstNode | null) ?? undefined;
    }
  }
  return undefined;
}

/** True when a short expression can give the string `value` (`show ? 'text' : 'password'`). */
function mayBe(expr: AstNode | undefined, value: string): boolean {
  let found = false;
  let budget = 50;
  const walk = (n: AstNode) => {
    if (found || --budget < 0) return;
    if (n.type === 'Literal' && n.value === value) found = true;
    else if (n.type === 'TemplateLiteral' && n.expressions?.length === 0)
      found = n.quasis?.[0]?.value?.cooked === value;
    else if (
      n.type === 'ConditionalExpression' ||
      n.type === 'LogicalExpression' ||
      n.type === 'TSAsExpression'
    )
      eachChild(n, walk);
  };
  if (expr) walk(expr);
  return found;
}

/**
 * What a template element asks for when it is a password or one-time-code field: an `<input>` (or
 * a field component from `FIELD_COMPONENTS`) whose `type` is `password` (written or in a show /
 * hide toggle), whose `autocomplete` has `current-password`, `new-password` or `one-time-code`, or
 * whose name, id, placeholder, aria-label or `label` prop says password, passcode, OTP, MFA, 2FA or
 * a sign-in code ("verification code", "SMS code"). Payment card fields are left out: a card's
 * security code is not a sign-in step. `node` is the parser's own element node.
 */
export function secretField(info: ElementInfo, node?: AstNode): SecretField | undefined {
  const field =
    (info.isDomElement && info.tag === 'input') ||
    (!info.isDomElement && FIELD_COMPONENTS.has(baseName(info.tag)));
  if (!field) return undefined;
  const type = literal(info, 'type')?.toLowerCase();
  if (type !== undefined && !TEXT_TYPES.has(type)) return undefined;
  const tokens = (literal(info, 'autoComplete', 'autocomplete') ?? '').toLowerCase().split(' ');
  if (tokens.some((t) => t.startsWith('cc-'))) return undefined;
  if (type === 'password') return 'password';
  if (tokens.includes('one-time-code')) return 'one-time-code';
  if (tokens.includes('current-password') || tokens.includes('new-password')) return 'password';
  if (type === undefined && node && mayBe(boundExpression(node, 'type'), 'password'))
    return 'password';
  const words = ['name', 'id', 'placeholder', 'aria-label', 'label'].flatMap((n) => {
    const v = literal(info, n);
    return v ? wordsOf(v) : [];
  });
  return secretFromWords(words);
}

// --- Paste handlers ------------------------------------------------------------------------------

/** How a paste handler cancels the paste: the code as written and its line. */
export interface PasteBlock {
  /** `e.preventDefault()`, `@paste.prevent` or `return false`. */
  code: string;
  /** 1-based line of that code, when the parser gave one. */
  line?: number;
}

/** What one paste handler does with the paste. */
export interface PasteAnalysis {
  /** The first code that cancels the paste, if any. */
  block?: PasteBlock;
  /** It reads what was pasted: `clipboardData`, `getData()` or `navigator.clipboard`. */
  readsClipboard: boolean;
  /**
   * The event goes into code we can't read: a handler passed in from outside (`props.onPaste`),
   * imported, or a call that hands the event to a function that isn't in this file.
   */
  opaque: boolean;
}

/** Most nodes read for one handler, its helpers included. */
const MAX_NODES = 20_000;
/** How many local functions deep a handler is followed (`onPaste` -> `block` -> `cancel`). */
const MAX_DEPTH = 3;

const isFunction = (n: AstNode | undefined | null): boolean =>
  !!n &&
  (n.type === 'ArrowFunctionExpression' ||
    n.type === 'FunctionExpression' ||
    n.type === 'FunctionDeclaration');

/** The name of a function's first parameter (the event), if it is a plain one. */
function firstParam(fn: AstNode): string | undefined {
  let p = (fn.params as AstNode[] | undefined)?.[0];
  if (p?.type === 'AssignmentPattern') p = p.left as AstNode;
  return p?.type === 'Identifier' ? String(p.name) : undefined;
}

/** Local functions a node names: `block`, `this.block`. */
function localTargets(node: AstNode, index: FunctionIndex): readonly AstNode[] {
  if (node.type === 'Identifier') return index.get(String(node.name)) ?? [];
  if (node.type === 'MemberExpression' && (node.object as AstNode)?.type === 'ThisExpression') {
    const p = node.property as AstNode;
    return !node.computed && p?.type === 'Identifier' ? (index.get(String(p.name)) ?? []) : [];
  }
  return [];
}

const lineOf = (node: AstNode): number | undefined => {
  const line = (node.loc as { start?: { line?: unknown } } | undefined)?.start?.line;
  return typeof line === 'number' && line > 0 ? line : undefined;
};

const shortCode = (parts: readonly string[]) => {
  const s = parts.join('.');
  return s.length > 60 ? `…${s.slice(-59)}` : s;
};

/**
 * What a paste handler does: `handler` is what the template binds (a function, a name, a call, or
 * a Vue statement list). It follows the file's own functions up to three deep (`index`, from
 * `indexFunctions`). A call to `<anything>.preventDefault()` cancels the paste; so does
 * `return false` as a statement of a Vue inline handler. Reading `clipboardData`, calling
 * `getData()` or using `navigator.clipboard` reads the paste.
 */
export function analyzePasteHandler(handler: AstNode, index: FunctionIndex): PasteAnalysis {
  const out: PasteAnalysis = { readsClipboard: false, opaque: false };
  const events = new Set<string>(['$event']);
  const followed = new Set<AstNode>();
  let budget = MAX_NODES;

  const enter = (fns: readonly AstNode[], depth: number) => {
    if (depth >= MAX_DEPTH) return;
    for (const fn of fns) {
      if (followed.has(fn)) continue;
      followed.add(fn);
      const param = firstParam(fn);
      if (param) events.add(param);
      walk(fn, depth + 1);
    }
  };
  const walk = (node: AstNode, depth: number) => {
    if (--budget < 0) return;
    if (node.type === 'CallExpression') {
      const callee = node.callee as AstNode;
      const path = memberPath(callee);
      const method = path[path.length - 1] ?? '';
      if (method === 'preventDefault' && path.length > 1) {
        const line = lineOf(node);
        out.block ??= { code: `${shortCode(path)}()`, ...(line ? { line } : {}) };
      } else if (method === 'getData' && path.length > 1) {
        out.readsClipboard = true;
      } else if (!isFunction(callee)) {
        const local = localTargets(callee, index);
        if (local.length) enter(local, depth);
        else if (
          ((node.arguments ?? []) as AstNode[]).some(
            (a) => a.type === 'Identifier' && events.has(String(a.name)),
          )
        )
          out.opaque = true;
      }
    } else if (node.type === 'MemberExpression') {
      const p = node.property as AstNode;
      const name = !node.computed && p?.type === 'Identifier' ? String(p.name) : '';
      if (name === 'clipboardData') out.readsClipboard = true;
      if (name === 'clipboard') {
        const owner = memberPath(node.object as AstNode);
        if (owner[owner.length - 1] === 'navigator') out.readsClipboard = true;
      }
    } else if (node.type === 'Identifier' && node.name === 'clipboardData') {
      // `const { clipboardData } = e`
      out.readsClipboard = true;
    }
    eachChild(node, (c) => walk(c, depth));
  };

  if (handler.type === 'VOnExpression') {
    for (const stmt of (handler.body ?? []) as AstNode[]) {
      const arg = stmt.argument as AstNode | null | undefined;
      if (stmt.type === 'ReturnStatement' && arg?.type === 'Literal' && arg.value === false) {
        const line = lineOf(stmt);
        out.block ??= { code: 'return false', ...(line ? { line } : {}) };
      }
    }
  }
  if (isFunction(handler)) {
    const param = firstParam(handler);
    if (param) events.add(param);
  } else if (handler.type === 'Identifier' || handler.type === 'MemberExpression') {
    // A bare name (`onPaste={block}`, `@paste="block"`): the event goes to that function.
    const local = localTargets(handler, index);
    if (local.length) enter(local, 0);
    else out.opaque = true;
  }
  walk(handler, 0);
  return out;
}

/** One paste handler bound on an element, as the template writes it. */
export interface PasteBinding {
  /** The event as written: `onPaste`, `onPasteCapture`, `@paste`. */
  event: string;
  /** The handler code; null for a Vue `@paste.prevent` with no value. */
  code: AstNode | null;
  /** Vue's `.prevent` modifier, which cancels the paste whatever the handler does. */
  prevent: boolean;
  /** 1-based line of the attribute. */
  line?: number;
}

const JSX_PASTE_EVENTS: ReadonlySet<string> = new Set(['onPaste', 'onPasteCapture']);

/** The paste handlers on one element: JSX `onPaste`/`onPasteCapture`, Vue `@paste`/`v-on:paste`. */
export function pasteBindings(node: AstNode, syntax: ElementInfo['syntax']): PasteBinding[] {
  const out: PasteBinding[] = [];
  if (syntax === 'jsx') {
    for (const attr of (node.attributes ?? []) as AstNode[]) {
      if (attr.type !== 'JSXAttribute' || attr.name?.type !== 'JSXIdentifier') continue;
      const name = String(attr.name.name);
      const value = attr.value as AstNode | null;
      if (!JSX_PASTE_EVENTS.has(name) || value?.type !== 'JSXExpressionContainer') continue;
      const code = value.expression as AstNode;
      const line = lineOf(attr);
      if (code.type !== 'JSXEmptyExpression')
        out.push({ event: name, code, prevent: false, ...(line ? { line } : {}) });
    }
  } else if (syntax === 'vue') {
    for (const attr of (node.startTag?.attributes ?? []) as AstNode[]) {
      if (!attr.directive || attr.key?.name?.name !== 'on') continue;
      const arg = attr.key.argument as AstNode | null;
      const name = arg?.type === 'VIdentifier' ? String(arg.rawName ?? arg.name) : '';
      if (name !== 'paste') continue;
      const modifiers = ((attr.key.modifiers ?? []) as AstNode[]).map((m) => String(m.name));
      const prevent = modifiers.includes('prevent');
      const line = lineOf(attr);
      out.push({
        event: prevent ? '@paste.prevent' : '@paste',
        code: (attr.value?.expression as AstNode | null | undefined) ?? null,
        prevent,
        ...(line ? { line } : {}),
      });
    }
  }
  return out;
}

/**
 * The paste block of one binding to report: the binding cancels the paste (Vue's `.prevent`, or
 * handler code that calls `preventDefault()` or returns false), doesn't read what was pasted (a
 * split code box that cancels the paste to spread the pasted code over its boxes is the correct
 * pattern), and doesn't hand the event to code we can't read. Undefined otherwise.
 */
export function blockedPaste(binding: PasteBinding, index: FunctionIndex): PasteBlock | undefined {
  const analysis = binding.code
    ? analyzePasteHandler(binding.code, index)
    : { readsClipboard: false, opaque: false };
  if (analysis.readsClipboard || analysis.opaque) return undefined;
  if (binding.prevent)
    return { code: binding.event, ...(binding.line ? { line: binding.line } : {}) };
  return analysis.block;
}
