import {
  FLOW_FORMAT,
  FLOW_KEYS,
  FLOW_LIMITS,
  FLOW_VERSION,
  flowCssProblem,
  flowUrlProblem,
  parseFlow,
  type FlowInput,
  type FlowIssue,
  type FlowTarget,
} from './flow.js';
import {
  foldCase,
  MIN_REDACT_LENGTH,
  placeholderText,
  redactionForms,
} from './flow-credentials.js';

/**
 * Converts a Chrome DevTools Recorder export into a recorded flow (ADR 0035, section 6).
 *
 * The conversion is explicit and offline: it reads the recording as data and writes a flow file
 * for a person to read before using it. Nothing in the recording runs. Recorder's
 * `waitForExpression` holds JavaScript and `customStep` holds anything at all; neither is copied.
 *
 * Typed text is the main risk: a recording stores what was typed, passwords included, and a
 * converted flow gets committed. So every `change` step's text is replaced by a `${secret:name}`
 * placeholder (ADR 0036), never copied (ADR 0035, section 6). Typed values (each `change` value,
 * character keys pressed one at a time, and the joined text of `change` steps in a row, such as a
 * one-time code split over six boxes) are also kept out of selectors, URLs, names and hints, in
 * every form `redactionForms` lists and URL-decoded, and every string the flow took from the
 * recording is checked for them before it is returned. Fields that look secret (by their
 * selectors) or text that looks like a card number or a token are searched for down to 3
 * characters, other text down to 4 (`MIN_REDACT_LENGTH`). Fragments are dropped from addresses,
 * and an address with a query parameter that looks like a credential (`token`, `code`...) is not
 * copied.
 *
 * Steps the flow format can't express (other tabs or frames, `customStep`, a click with no usable
 * selector...) become TODO steps: `{ "do": "TODO", ... }`. `parseFlow` refuses a flow with a TODO
 * step, so the file can't run until a person replaces each one.
 */

/** Limits on the recording itself. Checked before anything else. */
export const RECORDER_LIMITS = {
  /** Largest recording, in UTF-8 bytes. */
  maxBytes: 1024 * 1024,
  /** Most steps in one recording. */
  maxSteps: 1000,
  /** Longest selector considered. Longer ones are skipped. */
  maxSelector: 1000,
  /** Most selectors considered per step. */
  maxSelectorsPerStep: 30,
} as const;

/** The `do` value of a step the converter couldn't convert. Not a flow step kind. */
export const RECORDER_TODO = 'TODO';

/** A step left for a person to replace. `parseFlow` refuses it, so the flow can't run as it is. */
export interface RecorderTodoStep {
  do: typeof RECORDER_TODO;
  /** The step's number in the recording, from 1. */
  recordedStep: number;
  /** The Recorder step type (`click`, `customStep`...). */
  recordedType: string;
  /** Selectors from the recording, as a hint. Never ones that hold typed text. */
  recordedSelectors?: string[];
  /** What to do. */
  note: string;
}

export type ConvertedFlowStep = FlowInput['steps'][number] | RecorderTodoStep;

/** The converted flow: a flow file, possibly with TODO steps. */
export type ConvertedFlow = Omit<FlowInput, 'steps'> & { steps: ConvertedFlowStep[] };

export interface RecorderWarning {
  /** The step's number in the recording, from 1, when the warning is about one step. */
  step?: number;
  message: string;
}

export interface RecorderToFlowOptions {
  /** The flow's id. Default: from the recording's title, or `recorded-flow`. */
  id?: string;
}

export interface RecorderToFlowResult {
  flow: ConvertedFlow;
  warnings: RecorderWarning[];
  /** How many TODO steps the flow has. While there are any, `parseFlow` refuses it. */
  todos: number;
  /** The placeholders the flow uses, as written (`${secret:password}`), in order. */
  placeholders: string[];
  /** True when `parseFlow` accepts the flow as it is. */
  valid: boolean;
  /** `parseFlow`'s issues when it doesn't (TODO steps, or a limit). */
  issues: FlowIssue[];
}

/** A recording the converter refuses: too large, not JSON, not a Recorder export. */
export class RecorderConversionError extends Error {
  override name = 'RecorderConversionError';
}

// --- small helpers ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function hasControlChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
}

/** Plain text a flow accepts as a name, label or text: trimmed, not empty, short, no controls. */
function plain(s: string): string | undefined {
  const t = s.trim();
  if (t.length === 0 || t.length > FLOW_LIMITS.maxText || hasControlChar(t)) return undefined;
  return t;
}

/** Lower-case words of `s`: runs of letters and digits, split at camelCase. Read by hand. */
export function recorderWords(s: string): string[] {
  const words: string[] = [];
  let word = '';
  let prevLower = false;
  for (const ch of s.slice(0, 2000)) {
    const isLower = ch >= 'a' && ch <= 'z';
    const isUpper = ch >= 'A' && ch <= 'Z';
    const isDigit = ch >= '0' && ch <= '9';
    if (!isLower && !isUpper && !isDigit) {
      if (word) words.push(word);
      word = '';
      prevLower = false;
      continue;
    }
    if (isUpper && prevLower && word) {
      words.push(word);
      word = '';
    }
    word += ch.toLowerCase();
    prevLower = isLower || isDigit;
  }
  if (word) words.push(word);
  return words;
}

/** Lower-case slug of letters, digits and dashes, at most `max` characters. */
function slug(s: string, max: number): string {
  let out = recorderWords(s).join('-').slice(0, max);
  while (out.endsWith('-')) out = out.slice(0, -1);
  return out;
}

// --- secret fields ---------------------------------------------------------------------------

/** Parts of a field's selectors that mark it as secret, matched anywhere (lower case). */
const SECRET_SUBSTRINGS = [
  'password',
  'passwd',
  'passcode',
  'passphrase',
  'secret',
  'token',
  'cvv',
  'cvc',
  'iban',
  'card',
  'one-time-code',
  'onetimecode',
  'apikey',
  'api-key',
  'api_key',
  'securitycode',
  'security-code',
];
/** Words that mark a field as secret when they are a whole word (`pin`, not "shipping"). */
const SECRET_WORDS = [
  'pin',
  'otp',
  'ssn',
  'pwd',
  'pass',
  'cc',
  'mfa',
  '2fa',
  'totp',
  'security',
  'routing',
  'sortcode',
];

/**
 * True when a field's selectors (its accessible name, label, id, name attribute, type or
 * autocomplete, as Recorder wrote them) suggest it holds a secret: a password, passcode, PIN,
 * one-time code, payment card (`cc-*` autocomplete), CVV, IBAN, SSN, token or secret.
 */
export function looksSecretField(selectorTexts: readonly string[]): boolean {
  for (const raw of selectorTexts) {
    const text = raw.slice(0, RECORDER_LIMITS.maxSelector);
    const lower = text.toLowerCase();
    if (SECRET_SUBSTRINGS.some((s) => lower.includes(s))) return true;
    const words = recorderWords(text);
    if (words.some((w) => SECRET_WORDS.includes(w))) return true;
  }
  return false;
}

/** True when typed text looks like a card or account number, or a token, whatever the field. */
export function looksSecretValue(value: string): boolean {
  let digits = 0;
  let letters = 0;
  let other = 0;
  let space = false;
  for (const ch of value) {
    if (ch >= '0' && ch <= '9') digits++;
    else if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) letters++;
    else if (ch === ' ' || ch === '-') space = true;
    else other++;
  }
  // 12 or more digits with only spaces and dashes between them: a card, IBAN or account number.
  if (digits >= 12 && letters === 0 && other === 0) return true;
  // A long run with letters and digits and no spaces: an API key, token or generated password.
  if (!space && value.length >= 20 && letters > 0 && digits > 0) return true;
  return false;
}

// --- selectors -------------------------------------------------------------------------------

type Candidate = { target: FlowTarget; rank: number };

/** `aria/Name[role="button"]` as name and role. Read by hand. */
function parseAria(body: string): { name: string; role?: string } {
  const marker = '[role="';
  if (body.endsWith('"]')) {
    const at = body.lastIndexOf(marker);
    if (at >= 0) {
      return { name: body.slice(0, at), role: body.slice(at + marker.length, -2) };
    }
  }
  return { name: body };
}

/** `//*[@id="email"]`, the one XPath shape with a CSS equivalent we copy. Read by hand. */
function xpathId(body: string): string | undefined {
  const head = '//*[@id="';
  if (!body.startsWith(head) || !body.endsWith('"]')) return undefined;
  const id = body.slice(head.length, -2);
  if (id.length === 0 || id.length > 100) return undefined;
  const first = id.charAt(0);
  if (!((first >= 'a' && first <= 'z') || (first >= 'A' && first <= 'Z') || first === '_')) {
    return undefined;
  }
  for (const ch of id) {
    const ok =
      (ch >= 'a' && ch <= 'z') ||
      (ch >= 'A' && ch <= 'Z') ||
      (ch >= '0' && ch <= '9') ||
      ch === '_' ||
      ch === '-';
    if (!ok) return undefined;
  }
  return `#${id}`;
}

function isLabel(s: string): boolean {
  if (s.length === 0 || s.length > FLOW_LIMITS.maxLabel) return false;
  for (const ch of s) {
    const ok =
      (ch >= 'a' && ch <= 'z') ||
      (ch >= 'A' && ch <= 'Z') ||
      (ch >= '0' && ch <= '9') ||
      ch === '-';
    if (!ok) return false;
  }
  return true;
}

const ROLE_OK = (role: string) => {
  if (role.length === 0 || role.length > FLOW_LIMITS.maxLabel) return false;
  for (const ch of role) if (!((ch >= 'a' && ch <= 'z') || ch === '-')) return false;
  return role.charAt(0) !== '-';
};

/** Selector strings of a step, flattening Recorder's one-part chains; longer chains are skipped. */
function selectorStrings(step: Json): { plain: string[]; chained: number } {
  const out: string[] = [];
  let chained = 0;
  const list = Array.isArray(step['selectors']) ? step['selectors'] : [];
  for (const sel of list.slice(0, RECORDER_LIMITS.maxSelectorsPerStep)) {
    if (typeof sel === 'string') out.push(sel);
    else if (Array.isArray(sel)) {
      if (sel.length === 1 && typeof sel[0] === 'string') out.push(sel[0]);
      else chained++;
    }
  }
  return { plain: out.filter((s) => s.length <= RECORDER_LIMITS.maxSelector), chained };
}

/**
 * The best flow target among a step's selectors: `aria/` with a role as role and name, `aria/`
 * without one as a label (for typing) or text, `text/` as text, `//*[@id="x"]` as `#x`, then CSS
 * that `flowCssProblem` accepts. `pierce/` and other XPath are never used.
 */
function pickTarget(
  selectors: readonly string[],
  forTyping: boolean,
  leaks: (s: string) => boolean,
): { target?: FlowTarget; leaked: boolean } {
  const candidates: Candidate[] = [];
  let leaked = false;
  for (const sel of selectors) {
    if (leaks(sel)) {
      leaked = true;
      continue;
    }
    if (sel.startsWith('aria/')) {
      const { name, role } = parseAria(sel.slice(5));
      const n = plain(name);
      if (!n) continue;
      if (role !== undefined && ROLE_OK(role))
        candidates.push({ target: { role, name: n }, rank: 0 });
      else if (role === undefined)
        candidates.push({ target: forTyping ? { label: n } : { text: n }, rank: 1 });
    } else if (sel.startsWith('text/')) {
      const t = plain(sel.slice(5));
      if (t) candidates.push({ target: { text: t }, rank: 2 });
    } else if (sel.startsWith('xpath/')) {
      const css = xpathId(sel.slice(6));
      if (css && flowCssProblem(css) === undefined) candidates.push({ target: { css }, rank: 3 });
    } else if (sel.startsWith('pierce/')) {
      // Reaches into shadow roots, which CSS can't; never used.
    } else {
      const css = sel.trim();
      if (css.includes('>>>')) continue;
      if (flowCssProblem(css) === undefined) candidates.push({ target: { css }, rank: 4 });
    }
  }
  candidates.sort((a, b) => a.rank - b.rank);
  const best = candidates[0];
  return best ? { target: best.target, leaked } : { leaked };
}

function describeTarget(t: FlowTarget): string {
  if ('role' in t) return `${t.role} "${t.name}"`;
  if ('label' in t) return `field "${t.label}"`;
  if ('text' in t) return `"${t.text}"`;
  return `css "${t.css}"`;
}

// --- the conversion --------------------------------------------------------------------------

const MODIFIERS = ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph'];

function isPrintableKey(key: string): boolean {
  const chars = [...key];
  if (chars.length !== 1) return false;
  const code = key.codePointAt(0) ?? 0;
  return code >= 0x20 && code !== 0x7f;
}

function utf8Over(s: string, limit: number): boolean {
  if (s.length > limit) return true;
  return new TextEncoder().encode(s).length > limit;
}

function readRecording(input: unknown): Json {
  let value: unknown = input;
  if (typeof input === 'string') {
    if (utf8Over(input, RECORDER_LIMITS.maxBytes)) {
      throw new RecorderConversionError(
        `The recording is larger than ${RECORDER_LIMITS.maxBytes / 1024} KiB.`,
      );
    }
    try {
      value = JSON.parse(input);
    } catch {
      throw new RecorderConversionError('The recording is not JSON.');
    }
  } else {
    let text: string | undefined;
    try {
      text = JSON.stringify(input);
    } catch {
      text = undefined;
    }
    if (text === undefined) throw new RecorderConversionError('The recording is not JSON.');
    if (utf8Over(text, RECORDER_LIMITS.maxBytes)) {
      throw new RecorderConversionError(
        `The recording is larger than ${RECORDER_LIMITS.maxBytes / 1024} KiB.`,
      );
    }
  }
  if (!isObject(value) || !Array.isArray(value['steps'])) {
    throw new RecorderConversionError(
      'This is not a Chrome DevTools Recorder export: it needs a "steps" list. In the Recorder panel, use Export > JSON.',
    );
  }
  if (value['steps'].length > RECORDER_LIMITS.maxSteps) {
    throw new RecorderConversionError(
      `The recording has more than ${RECORDER_LIMITS.maxSteps} steps. Record a shorter journey.`,
    );
  }
  return value;
}

const typeName = (step: Json): string => {
  const t = step['type'];
  if (typeof t !== 'string' || t.length === 0 || t.length > 40) return 'unknown';
  for (const ch of t) if (!((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z'))) return 'unknown';
  return t;
};

/** Query parameter words that suggest the value is a credential (a magic link, a reset code). */
const SECRET_PARAM_WORDS = [
  'token',
  'code',
  'key',
  'auth',
  'session',
  'sid',
  'sig',
  'signature',
  'password',
  'pass',
  'otp',
  'nonce',
  'state',
  'jwt',
  'ticket',
  'magic',
  'secret',
];
/** Parts of a query parameter name that suggest a credential wherever they appear. */
const SECRET_PARAM_PARTS = ['token', 'passw', 'secret', 'auth', 'session', 'signature', 'jwt'];

/**
 * The first query parameter of `url` whose name looks like a credential (`token`, `code`,
 * `access_token`, `sessionId`...), as a name safe to print, or undefined. Never its value.
 */
export function secretQueryParam(url: URL): string | undefined {
  for (const name of new Set([...url.searchParams.keys()].slice(0, 100))) {
    const lower = name.toLowerCase();
    const secret =
      recorderWords(name).some((w) => SECRET_PARAM_WORDS.includes(w)) ||
      SECRET_PARAM_PARTS.some((p) => lower.includes(p));
    if (!secret) continue;
    let safe = name.length <= 40;
    for (const ch of name) {
      const ok =
        (ch >= 'a' && ch <= 'z') ||
        (ch >= 'A' && ch <= 'Z') ||
        (ch >= '0' && ch <= '9') ||
        ch === '_' ||
        ch === '-' ||
        ch === '.';
      if (!ok) safe = false;
    }
    return safe ? `"${name}"` : 'a parameter';
  }
  return undefined;
}

/** Steps that may sit between the parts of one value typed across several steps. */
const BETWEEN_PARTS = ['keyDown', 'keyUp', 'click'];

/**
 * Every value typed in the recording that must stay out of the flow, with the shortest length
 * searched for: each `change` value, each run of character keys pressed one at a time (joined),
 * and the joined text of `change` steps in a row (a one-time code split over six boxes).
 * Secret-looking fields and values are searched for down to 3 characters, others down to 4.
 */
function typedValuesOf(rawSteps: readonly Json[]): { value: string; min: number }[] {
  const out: { value: string; min: number }[] = [];
  let keys = '';
  let parts: string[] = [];
  let partsSecret = false;
  const flushKeys = () => {
    if (keys.trim().length > 0) out.push({ value: keys, min: 3 });
    keys = '';
  };
  const flushParts = () => {
    if (parts.length > 1)
      out.push({ value: parts.join(''), min: partsSecret ? 3 : MIN_REDACT_LENGTH });
    parts = [];
    partsSecret = false;
  };
  for (const step of rawSteps) {
    const type = step['type'];
    const key = typeof step['key'] === 'string' ? step['key'] : '';
    if (type === 'keyUp' || (type === 'keyDown' && MODIFIERS.includes(key))) continue;
    if (type === 'keyDown' && isPrintableKey(key)) {
      keys += key;
      continue;
    }
    flushKeys();
    if (type === 'change' && typeof step['value'] === 'string') {
      const value = step['value'];
      const secret = looksSecretField(selectorStrings(step).plain) || looksSecretValue(value);
      out.push({ value, min: secret ? 3 : MIN_REDACT_LENGTH });
      parts.push(value);
      partsSecret ||= secret || value.trim().length < MIN_REDACT_LENGTH;
      continue;
    }
    if (typeof type === 'string' && BETWEEN_PARTS.includes(type)) continue;
    flushParts();
  }
  flushKeys();
  flushParts();
  return out;
}

/** The case-folded forms of each value (`redactionForms`), long enough to search for. */
function withheldForms(values: readonly { value: string; min: number }[]): string[] {
  const forms = new Set<string>();
  for (const { value, min } of values) {
    const trimmed = value.trim();
    if (trimmed.length < min) continue;
    for (const form of redactionForms(trimmed)) if (form.length >= min) forms.add(form);
  }
  return [...forms];
}

/**
 * Converts a Chrome DevTools Recorder export (JSON text or the parsed value) into a flow.
 * Throws `RecorderConversionError` when the recording can't be read or is over a limit.
 */
export function recorderToFlow(
  input: unknown,
  options: RecorderToFlowOptions = {},
): RecorderToFlowResult {
  if (options.id !== undefined && !isLabel(options.id)) {
    throw new RecorderConversionError(
      `The flow id may use only letters, digits and dashes, up to ${FLOW_LIMITS.maxLabel} characters.`,
    );
  }
  const recording = readRecording(input);
  const rawSteps = (recording['steps'] as unknown[]).map((s) => (isObject(s) ? s : {}));
  const warnings: RecorderWarning[] = [];
  const warn = (message: string, step?: number) =>
    warnings.push(step === undefined ? { message } : { step, message });

  // 1. Decide, before anything is written, which typed values stay out of the flow.
  const withheld = withheldForms(typedValuesOf(rawSteps));
  const secretField = new Map<number, boolean>();
  rawSteps.forEach((step, index) => {
    if (step['type'] === 'change')
      secretField.set(index, looksSecretField(selectorStrings(step).plain));
  });
  const holds = (s: string): boolean => {
    const folded = foldCase(s);
    return withheld.some((f) => folded.includes(f));
  };
  /** True when `s`, or `s` URL-decoded (with `+` as a space too), holds a typed value. */
  const leaks = (s: string): boolean => {
    if (holds(s)) return true;
    if (!s.includes('%') && !s.includes('+')) return false;
    return holds(decodeURIComponentSafe(s)) || holds(decodeURIComponentSafe(s.replace(/\+/g, ' ')));
  };

  // 2. Walk the steps.
  const steps: ConvertedFlowStep[] = [];
  const placeholders: string[] = [];
  const secretPlaceholders: string[] = [];
  const placeholderFor = new Map<string, string>();
  const usedNames = new Set<string>();
  const usedStates = new Set<string>();
  /** Strings of targets named in warnings, for the last check. */
  const shownTargets: string[] = [];
  const show = (t: FlowTarget): string => {
    shownTargets.push(...targetStrings(t));
    return describeTarget(t);
  };
  let start: string | undefined;
  let firstNavigateProblem: string | undefined;
  let scans = 0;
  let scansCapped = false;
  let addedScans = 0;
  let scrolls = 0;
  let viewportDropped = false;
  let selectorLeaks = 0;
  let typesSecret = false;
  let todos = 0;
  const held = new Set<string>();
  let typedRun: { first: number; count: number; space: boolean } | undefined;

  const todo = (index: number, step: Json, note: string, selectors?: readonly string[]) => {
    const hint = (selectors ?? [])
      .filter((s) => !leaks(s) && !hasControlChar(s))
      .slice(0, 5)
      .map((s) => (s.length > 200 ? `${s.slice(0, 200)}…` : s));
    steps.push({
      do: RECORDER_TODO,
      recordedStep: index + 1,
      recordedType: typeName(step),
      ...(hint.length ? { recordedSelectors: hint } : {}),
      note,
    });
    todos++;
    warn(`TODO: ${note}`, index + 1);
  };

  const stateLabel = (url: string | undefined, fallback: string): string => {
    let base = '';
    if (url) {
      try {
        const u = new URL(url);
        const parts = u.pathname.split('/').filter((p) => p.length > 0);
        const last = parts[parts.length - 1];
        base = last ? slug(decodeURIComponentSafe(last), 30) : 'home';
      } catch {
        base = '';
      }
    }
    if (!base || leaks(base)) base = fallback;
    let label = base;
    for (let n = 2; usedStates.has(label.toLowerCase()); n++) label = `${base}-${n}`;
    usedStates.add(label.toLowerCase());
    return label;
  };

  const addScan = (url: string | undefined, fallback: string) => {
    if (scans >= FLOW_LIMITS.maxScanSteps) {
      if (!scansCapped) {
        warn(
          `A flow may have at most ${FLOW_LIMITS.maxScanSteps} scan steps; no more were added after that.`,
        );
      }
      scansCapped = true;
      return;
    }
    steps.push({ do: 'scan', state: stateLabel(url, fallback) });
    scans++;
    addedScans++;
  };

  /** The navigation a step's assertedEvents say it caused, as a checked URL, if any. */
  const navigationOf = (step: Json): { url?: string } | undefined => {
    const events = Array.isArray(step['assertedEvents']) ? step['assertedEvents'] : [];
    for (const e of events.slice(0, 10)) {
      if (isObject(e) && e['type'] === 'navigation') {
        const url = typeof e['url'] === 'string' ? e['url'] : undefined;
        return url && flowUrlProblem(url) === undefined && !leaks(url) ? { url } : {};
      }
    }
    return undefined;
  };

  const timeoutOf = (step: Json): { timeoutMs?: number } => {
    const t = step['timeout'];
    return typeof t === 'number' && Number.isInteger(t) && t > 0 && t <= FLOW_LIMITS.maxTimeoutMs
      ? { timeoutMs: t }
      : {};
  };

  const flushTyped = () => {
    if (!typedRun) return;
    const run = typedRun;
    typedRun = undefined;
    if (run.count === 1 && run.space) {
      steps.push({ do: 'press', key: 'Space' });
      return;
    }
    const at = run.first;
    steps.push({
      do: RECORDER_TODO,
      recordedStep: at + 1,
      recordedType: 'keyDown',
      note: `${run.count} character keys were pressed here; they were not copied. If they typed text, replace this with a type step whose value is a placeholder.`,
    });
    todos++;
    warn('TODO: character keys pressed one by one were not copied.', at + 1);
  };

  const afterNavigation = (index: number, step: Json) => {
    const nav = navigationOf(step);
    if (!nav) return;
    if (nav.url && start) {
      const u = new URL(nav.url);
      const path = u.pathname;
      if (path && path !== '/' && u.origin === new URL(start).origin) {
        steps.push({ do: 'waitFor', url: path });
      }
    }
    addScan(nav.url, `step-${index + 1}`);
  };

  rawSteps.forEach((step, index) => {
    const n = index + 1;
    const type = typeName(step);
    if (type !== 'keyDown' && type !== 'keyUp') flushTyped();

    // Other tabs and frames are refused, whatever the step.
    const tab = step['target'];
    if (tab !== undefined && tab !== 'main') {
      todo(
        index,
        step,
        `Recorder ${type} step in another tab or window. Flows run in one tab; replace or remove this step.`,
      );
      return;
    }
    const frame = step['frame'];
    if (Array.isArray(frame) && frame.length > 0) {
      todo(
        index,
        step,
        `Recorder ${type} step inside a frame. Flows act on the top document only; replace or remove this step.`,
        selectorStrings(step).plain,
      );
      return;
    }

    switch (type) {
      case 'setViewport': {
        if (!viewportDropped) {
          warn(
            'setViewport was dropped: a flow runs at the viewports in your config (or its own "viewports" list).',
            n,
          );
        }
        viewportDropped = true;
        return;
      }
      case 'navigate': {
        const raw = typeof step['url'] === 'string' ? step['url'] : '';
        const problem = flowUrlProblem(raw);
        let reason: string | undefined;
        let u: URL | undefined;
        if (problem) {
          reason = `it ${problem}`;
        } else {
          u = new URL(raw);
          // A fragment can carry a token (`#access_token=`) and is never needed to load the page.
          u.hash = '';
          const param = secretQueryParam(u);
          if (leaks(u.href)) reason = 'it holds text typed in the recording';
          else if (param) {
            reason = `its query parameter ${leaks(param) ? 'a parameter' : param} looks like a credential (a token, code or session id)`;
          }
        }
        if (reason || !u) {
          if (start === undefined && !firstNavigateProblem) firstNavigateProblem = reason;
          todo(
            index,
            step,
            `Recorder navigate step whose address can't be copied: ${reason ?? 'it is not a URL'}. Replace it with a go step to an address without it.`,
          );
          return;
        }
        if (start === undefined) {
          start = u.href;
          addScan(u.href, 'start');
          return;
        }
        const s = new URL(start);
        steps.push({
          do: 'go',
          url: u.origin === s.origin ? `${u.pathname}${u.search}` : u.href,
        });
        addScan(u.href, `step-${n}`);
        return;
      }
      case 'click':
      case 'doubleClick': {
        const { plain: sels, chained } = selectorStrings(step);
        const button = step['button'];
        if (button !== undefined && button !== 'primary') {
          todo(
            index,
            step,
            `Recorder ${type} with the ${buttonName(button)} mouse button. Flows click with the primary button only; replace or remove this step.`,
            sels,
          );
          return;
        }
        const picked = pickTarget(sels, false, leaks);
        if (picked.leaked) selectorLeaks++;
        if (!picked.target) {
          todo(
            index,
            step,
            `Recorder ${type} with no selector a flow can use${chained ? ' (it reaches into a shadow root)' : ''}. Replace this with a click step on a role and name, label, text or css target.`,
            sels,
          );
          return;
        }
        if (type === 'doubleClick') {
          warn(
            `doubleClick on ${show(picked.target)} became one click: flows have no double click.`,
            n,
          );
        }
        if (typeof step['duration'] === 'number' && step['duration'] > 0) {
          warn(`The long press on ${show(picked.target)} became a plain click.`, n);
        }
        steps.push({ do: 'click', target: picked.target, ...timeoutOf(step) });
        afterNavigation(index, step);
        return;
      }
      case 'change': {
        const { plain: sels, chained } = selectorStrings(step);
        if (typeof step['value'] !== 'string') {
          todo(index, step, 'Recorder change step with no text.', sels);
          return;
        }
        const picked = pickTarget(sels, true, leaks);
        if (picked.leaked) selectorLeaks++;
        if (!picked.target) {
          todo(
            index,
            step,
            `Recorder change step with no selector a flow can use${chained ? ' (it reaches into a shadow root)' : ''}. Replace this with a type step on a label, role and name, or css target; its text was not copied, so give it a placeholder.`,
            sels,
          );
          return;
        }
        const secret = secretField.get(index) === true;
        if (secret) typesSecret = true;
        let value: string;
        if (step['value'] === '') {
          // Clearing a field types nothing, so there is nothing to hide.
          value = '';
        } else {
          const key = JSON.stringify(picked.target);
          let name = placeholderFor.get(key);
          if (name === undefined) {
            const t = picked.target;
            const from =
              'role' in t ? t.name : 'label' in t ? t.label : 'text' in t ? t.text : t.css;
            let base = slug(from, 40);
            if (!base || leaks(base)) base = `field-${placeholderFor.size + 1}`;
            name = base;
            for (let k = 2; usedNames.has(name); k++) name = `${base}-${k}`;
            usedNames.add(name);
            placeholderFor.set(key, name);
            const text = placeholderText({ kind: 'secret', name });
            placeholders.push(text);
            if (secret) secretPlaceholders.push(text);
          }
          value = placeholderText({ kind: 'secret', name });
        }
        if ('role' in picked.target && ['combobox', 'listbox'].includes(picked.target.role)) {
          warn(
            `${show(picked.target)} may be a drop-down list. If it is a <select>, change this step to a select step with the option's visible text.`,
            n,
          );
        }
        steps.push({ do: 'type', target: picked.target, value, ...timeoutOf(step) });
        afterNavigation(index, step);
        return;
      }
      case 'keyDown':
      case 'keyUp': {
        const key = typeof step['key'] === 'string' ? step['key'] : '';
        if (MODIFIERS.includes(key)) {
          if (type === 'keyDown') held.add(key);
          else held.delete(key);
          return;
        }
        if (type === 'keyUp') {
          // A key that submitted a form can carry the navigation on its keyUp.
          if (navigationOf(step) && steps[steps.length - 1]?.do === 'press') {
            afterNavigation(index, step);
          }
          return;
        }
        const combo = [...held].filter((k) => k !== 'Shift');
        if (isPrintableKey(key) && combo.length === 0) {
          if (typedRun) typedRun.count++;
          else typedRun = { first: index, count: 1, space: key === ' ' };
          if (typedRun.count > 1) typedRun.space = false;
          return;
        }
        flushTyped();
        if (combo.length > 0 || held.has('Shift')) {
          todo(
            index,
            step,
            'Recorder key combination (a key pressed with Control, Alt, Meta or Shift). Flows press one key at a time; replace or remove this step.',
          );
          return;
        }
        const named = key === 'Space' ? 'Space' : key;
        if ((FLOW_KEYS as readonly string[]).includes(named)) {
          steps.push({ do: 'press', key: named, ...timeoutOf(step) });
          afterNavigation(index, step);
          return;
        }
        todo(
          index,
          step,
          `Recorder key press of a key flows don't support. Flows press ${FLOW_KEYS.join(', ')}.`,
        );
        return;
      }
      case 'scroll': {
        scrolls++;
        return;
      }
      case 'hover': {
        const picked = pickTarget(selectorStrings(step).plain, false, leaks);
        warn(
          `hover${picked.target ? ` on ${show(picked.target)}` : ''} was dropped: flows don't hover. If the next step needs what the hover shows, change the flow to click or press a key instead.`,
          n,
        );
        return;
      }
      case 'waitForElement': {
        const { plain: sels } = selectorStrings(step);
        if (step['visible'] === false || step['count'] === 0) {
          warn(
            'waitForElement that waits for an element to go away was dropped: flows wait only for things to appear.',
            n,
          );
          return;
        }
        const picked = pickTarget(sels, false, leaks);
        if (picked.leaked) selectorLeaks++;
        if (!picked.target) {
          todo(
            index,
            step,
            'Recorder waitForElement with no selector a flow can use. Replace this with a waitFor step on a target, a text or a url, or remove it.',
            sels,
          );
          return;
        }
        const extra =
          (step['operator'] !== undefined && step['operator'] !== '>=') ||
          (typeof step['count'] === 'number' && step['count'] !== 1) ||
          step['attributes'] !== undefined ||
          step['properties'] !== undefined;
        if (extra) {
          warn(
            `waitForElement on ${show(picked.target)} became a wait until it is visible; its count, attribute and property conditions were dropped.`,
            n,
          );
        }
        steps.push({ do: 'waitFor', target: picked.target, ...timeoutOf(step) });
        return;
      }
      case 'waitForExpression': {
        warn(
          'waitForExpression was dropped and its JavaScript not copied: flows never run code. Add a waitFor step on a target, text or url if the next step needs it.',
          n,
        );
        return;
      }
      case 'close':
      case 'emulateNetworkConditions': {
        warn(`${type} was dropped: flows don't close pages or change network conditions.`, n);
        return;
      }
      case 'customStep': {
        todo(
          index,
          step,
          'Recorder customStep (an extension-defined step, which flows never run). Replace or remove this step.',
        );
        return;
      }
      default: {
        todo(index, step, `Recorder step of a type flows don't support (${type}).`);
      }
    }
  });
  flushTyped();

  if (start === undefined) {
    throw new RecorderConversionError(
      firstNavigateProblem
        ? `The recording's first page load can't be the flow's start because its address can't be copied: ${firstNavigateProblem}. No later page load could start the flow either. Record again from a page whose address doesn't need it, or write the flow's start by hand.`
        : 'The recording has no navigate step, so the flow has nowhere to start. Record from a page load.',
    );
  }
  const last = steps[steps.length - 1];
  if (!last || last.do !== 'scan') addScan(undefined, 'end');

  if (scrolls) {
    warn(
      `${scrolls} scroll step${scrolls === 1 ? ' was' : 's were'} dropped: the flow scrolls to each element it acts on.`,
    );
  }
  if (selectorLeaks) {
    warn(
      `${selectorLeaks} step${selectorLeaks === 1 ? ' had' : 's had'} a selector holding typed text; those selectors were not copied.`,
    );
  }
  if (addedScans) {
    warn(
      `Added ${addedScans} scan step${addedScans === 1 ? '' : 's'}: one at the start, after each navigation and at the end. Rename them, remove the ones you don't need, and add more where the page changes without a navigation (a dialog, a form error).`,
    );
  }
  if (placeholders.length) {
    warn(
      `Typed text was not copied. Set ${placeholders.length === 1 ? 'this value' : 'these values'} before running the flow, in .clear-a11y/secrets.json (never committed) or by changing each to \${env:CLEAR_A11Y_FLOW_<NAME>} for CI: ${placeholders.join(', ')}.`,
    );
  }
  if (secretPlaceholders.length) {
    warn(
      `Fields that look secret (password, PIN, one-time code, card, token): ${secretPlaceholders.join(', ')}. Use a test account, never a real one.`,
    );
  }
  if (typesSecret) {
    warn(
      'This flow signs in by typing. If your config sets auth.storageState, add "startSignedOut": true, or remove the sign-in steps and start from the saved session.',
    );
  }

  // 3. The flow file.
  const title = typeof recording['title'] === 'string' ? recording['title'] : '';
  const titleText = plain(title);
  const nameFromTitle = titleText !== undefined && !leaks(titleText);
  const name =
    nameFromTitle && titleText ? titleText : 'Recorded flow (from Chrome DevTools Recorder)';
  let id = options.id ?? '';
  if (!id) {
    id = slug(nameFromTitle && titleText ? titleText : '', FLOW_LIMITS.maxLabel);
    if (!id || leaks(id)) id = 'recorded-flow';
  }
  const flow: ConvertedFlow = {
    format: FLOW_FORMAT,
    version: FLOW_VERSION,
    id,
    name,
    start,
    steps,
  };

  if (steps.length > FLOW_LIMITS.maxSteps) {
    throw new RecorderConversionError(
      `The converted flow has ${steps.length} steps; a flow may have at most ${FLOW_LIMITS.maxSteps}. Split the recording into shorter journeys.`,
    );
  }

  // 4. A last check: no typed value in any string the flow took from the recording (addresses,
  // target names, labels, texts and CSS, hints, the title), checked as raw strings. Keys, our own
  // wording and numbers are left out: they can't hold typed text, and a typed "name" or "123"
  // would otherwise match them.
  if ([...recordedStrings(flow, nameFromTitle), ...shownTargets].some(leaks)) {
    throw new RecorderConversionError(
      'Typed text from the recording appears elsewhere in it (a page address, a label or the title), so no flow was written. Convert a recording made with different test data.',
    );
  }

  const parsed = parseFlow(flow);
  return {
    flow,
    warnings,
    todos,
    placeholders,
    valid: parsed.ok,
    issues: parsed.ok ? [] : parsed.issues,
  };
}

/** A Recorder mouse button, named from a fixed list so no recording text reaches a note. */
function buttonName(button: unknown): string {
  return typeof button === 'string' &&
    ['secondary', 'auxiliary', 'back', 'forward'].includes(button)
    ? button
    : 'non-primary';
}

/** The strings of a target, as taken from the recording. */
function targetStrings(t: FlowTarget): string[] {
  if ('role' in t) return [t.role, t.name];
  if ('label' in t) return [t.label];
  if ('text' in t) return [t.text];
  return [t.css];
}

/** Every string in the flow that was taken from the recording (not the converter's own words). */
function recordedStrings(flow: ConvertedFlow, nameFromTitle: boolean): string[] {
  const out = [flow.start, ...(nameFromTitle ? [flow.name] : [])];
  for (const s of flow.steps) {
    if (s.do === RECORDER_TODO) out.push(...(s.recordedSelectors ?? []));
    else if (s.do === 'go') out.push(s.url);
    else if (s.do === 'waitFor') {
      if (s.url !== undefined) out.push(s.url);
      if (s.text !== undefined) out.push(s.text);
      if (s.target) out.push(...targetStrings(s.target));
    } else if (s.do !== 'scan' && 'target' in s && s.target) out.push(...targetStrings(s.target));
  }
  return out;
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
