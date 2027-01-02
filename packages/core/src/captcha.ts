/**
 * CAPTCHA recognition (#232): the provider signatures and the pure `classifyCaptcha`, shared by
 * engine-at (which reports on CAPTCHAs), engine-states (which never clicks, types into or submits
 * anything with a CAPTCHA) and the AI layer (which never sends a CAPTCHA image to a model: asking a
 * model to describe a text CAPTCHA would be solving it). Pure data and string helpers: no browser,
 * no AI.
 *
 * Everything here reads the host page only: script and frame addresses, container classes, data
 * attributes and the page's own images and fields. Nothing looks inside a provider's frame. The
 * site owner can't change a provider's markup, and probing it would be interacting with a third
 * party's service.
 *
 * Each signature links the provider's embed documentation it was taken from, so it is easy to
 * check and update, and the provider's own accessibility documentation, which engine-at cites in
 * its question.
 */
import { phraseMatcher } from './press-safety.js';

/** The CAPTCHA providers recognized by their host-page markup. */
export const CAPTCHA_PROVIDER_IDS = [
  'recaptcha',
  'hcaptcha',
  'turnstile',
  'friendly-captcha',
  'aws-waf',
  'geetest',
  'arkose',
] as const;
export type CaptchaProviderId = (typeof CAPTCHA_PROVIDER_IDS)[number];

/** A host a provider serves its script or frame from. */
export interface CaptchaHost {
  /** Lower-case host name, such as `www.google.com`. */
  host: string;
  /** Also match any subdomain (`js.hcaptcha.com` for `hcaptcha.com`). */
  subdomains?: boolean;
  /** The path must start with this (lower case), for hosts shared with other services. */
  path?: string;
}

export interface CaptchaProviderSignature {
  id: CaptchaProviderId;
  /** The provider's name as people write it. */
  name: string;
  /** Script and frame hosts, from the provider's embed and content-security-policy docs. */
  hosts: readonly CaptchaHost[];
  /** Container classes the provider's script looks for (whole class tokens). */
  classes: readonly string[];
  /** Class prefixes only this provider uses (`geetest_`). */
  classPrefixes: readonly string[];
  /** Names of the hidden fields the provider's script adds to the form. */
  fields: readonly string[];
  /** The embed documentation the signature was taken from. */
  source: string;
  /** The provider's own accessibility documentation, cited in engine-at's question. */
  accessibilityDoc: string;
}

/**
 * The provider signatures. Sources checked on 2 January 2027; update a signature from the page
 * it links.
 */
export const CAPTCHA_PROVIDERS: readonly CaptchaProviderSignature[] = [
  {
    id: 'recaptcha',
    name: 'reCAPTCHA',
    hosts: [
      { host: 'www.google.com', path: '/recaptcha/' },
      { host: 'www.gstatic.com', path: '/recaptcha/' },
      { host: 'www.recaptcha.net', path: '/recaptcha/' },
      { host: 'recaptcha.google.com', path: '/recaptcha/' },
    ],
    classes: ['g-recaptcha', 'grecaptcha-badge'],
    classPrefixes: [],
    fields: ['g-recaptcha-response'],
    source: 'https://developers.google.com/recaptcha/docs/display',
    accessibilityDoc: 'https://support.google.com/recaptcha/answer/6175971',
  },
  {
    id: 'hcaptcha',
    name: 'hCaptcha',
    hosts: [{ host: 'hcaptcha.com', subdomains: true }],
    classes: ['h-captcha'],
    classPrefixes: [],
    fields: ['h-captcha-response'],
    source: 'https://docs.hcaptcha.com/configuration',
    accessibilityDoc: 'https://www.hcaptcha.com/accessibility',
  },
  {
    id: 'turnstile',
    name: 'Cloudflare Turnstile',
    hosts: [{ host: 'challenges.cloudflare.com' }, { host: 'challenges.cloudflare-cn.com' }],
    classes: ['cf-turnstile'],
    classPrefixes: [],
    fields: ['cf-turnstile-response'],
    source:
      'https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/',
    accessibilityDoc: 'https://developers.cloudflare.com/turnstile/',
  },
  {
    id: 'friendly-captcha',
    name: 'Friendly Captcha',
    hosts: [
      { host: 'cdn.jsdelivr.net', path: '/npm/friendly-challenge@' },
      { host: 'cdn.jsdelivr.net', path: '/npm/@friendlycaptcha/sdk@' },
      { host: 'friendlycaptcha.com', subdomains: true },
      { host: 'friendlycaptcha.eu', subdomains: true },
    ],
    classes: ['frc-captcha'],
    classPrefixes: [],
    fields: ['frc-captcha-solution', 'frc-captcha-response'],
    source: 'https://developer.friendlycaptcha.com/docs/v2/sdk/configuration',
    accessibilityDoc: 'https://friendlycaptcha.com/accessibility/',
  },
  {
    id: 'aws-waf',
    name: 'AWS WAF CAPTCHA',
    hosts: [{ host: 'awswaf.com', subdomains: true }],
    classes: [],
    classPrefixes: [],
    fields: [],
    source:
      'https://docs.aws.amazon.com/waf/latest/developerguide/waf-js-captcha-api-specification.html',
    accessibilityDoc:
      'https://docs.aws.amazon.com/waf/latest/developerguide/waf-captcha-puzzle.html',
  },
  {
    id: 'geetest',
    name: 'GeeTest',
    hosts: [{ host: 'geetest.com', subdomains: true }],
    classes: [],
    classPrefixes: ['geetest_'],
    fields: ['geetest_challenge', 'geetest_validate', 'geetest_seccode'],
    source: 'https://docs.geetest.com/BehaviorVerification/deploy/client/web',
    accessibilityDoc: 'https://docs.geetest.com/BehaviorVerification/Accessibility/accessibility',
  },
  {
    id: 'arkose',
    name: 'Arkose Labs',
    hosts: [
      { host: 'arkoselabs.com', subdomains: true },
      { host: 'funcaptcha.com', subdomains: true },
    ],
    classes: [],
    classPrefixes: [],
    fields: [],
    source: 'https://developer.arkoselabs.com/docs/standard-setup',
    accessibilityDoc: 'https://developer.arkoselabs.com/docs/accessibility-standard',
  },
];

/** The signature of a provider. */
export function captchaProvider(id: CaptchaProviderId): CaptchaProviderSignature {
  return CAPTCHA_PROVIDERS.find((p) => p.id === id) as CaptchaProviderSignature;
}

const cssString = (s: string) => `"${s.replace(/["\\]/g, '\\$&')}"`;

/**
 * CSS selector for provider widgets on the host page: containers by class, elements with
 * `data-sitekey`, and frames from a provider host. For code that runs inside the page.
 */
export const CAPTCHA_PROVIDER_SELECTOR: string = [
  '[data-sitekey]',
  ...CAPTCHA_PROVIDERS.flatMap((p) => [
    ...p.classes.map((c) => `.${c}`),
    ...p.classPrefixes.map((c) => `[class*=${cssString(c)}]`),
    ...p.hosts.map((h) => `iframe[src*=${cssString(h.host + (h.path ?? ''))}]`),
  ]),
].join(', ');

/**
 * CSS selector for anything that may be a CAPTCHA: `CAPTCHA_PROVIDER_SELECTOR` plus elements whose
 * id, class or name holds "captcha", and images whose address or alt text does. It is broad on
 * purpose: code that must never touch a CAPTCHA (the state explorer) stays off everything it
 * matches, and a false match only means a form is left unexplored. Reporting uses
 * `classifyCaptcha`, which is stricter.
 */
export const CAPTCHA_HINT_SELECTOR: string = [
  CAPTCHA_PROVIDER_SELECTOR,
  '[id*="captcha" i]',
  '[class*="captcha" i]',
  '[name*="captcha" i]',
  'img[src*="captcha" i]',
  'img[alt*="captcha" i]',
].join(', ');

/** Whether a widget shows a challenge, runs without one (score-based), or can't be told. */
export type CaptchaMode = 'visible' | 'invisible' | 'unknown';

/**
 * What a home-grown CAPTCHA asks:
 * - `text`: transcribe characters shown in an image;
 * - `image-selection`: pick the pictures that show something (object recognition, which 3.3.8
 *   allows);
 * - `sum`: solve a sum written in text ("What is 3 + 4?");
 * - `question`: another question in a field marked as a CAPTCHA (a riddle).
 */
export type CaptchaChallenge = 'text' | 'image-selection' | 'sum' | 'question';

export type CaptchaMatch =
  | {
      source: 'provider';
      provider: CaptchaProviderId | 'unknown';
      mode: CaptchaMode;
      /** Which signal matched: `script`, `frame`, `class`, `field` or `sitekey`. */
      signal: 'script' | 'frame' | 'class' | 'field' | 'sitekey';
    }
  | {
      source: 'home-grown';
      challenge: CaptchaChallenge;
      /** Which signal matched: `attribute` (id, class or name), `field`, `image` or `question`. */
      signal: 'attribute' | 'field' | 'image' | 'question';
    };

/** What the page says about one element, read from the host page's DOM only. */
export interface CaptchaSignals {
  /** Lower-case element name: `script`, `iframe`, `img`, `canvas`, `svg`, `div`, `input`... */
  tag: string;
  /** `input` type, lower case. */
  type?: string;
  id?: string;
  className?: string;
  name?: string;
  /** `src` of a script, frame or image (as written or resolved). */
  src?: string;
  /** Alt text or accessible name of an image. */
  alt?: string;
  /** Attributes that configure a widget: `data-sitekey`, `data-size`, `data-appearance`... */
  attributes?: Readonly<Record<string, string>>;
  /** A text field sits next to it (same form, fieldset or container). */
  nearTextInput?: boolean;
  /**
   * For an image: the label, placeholder, name and id of that text field, joined. For a text
   * field: its own label, placeholder, name and id.
   */
  fieldText?: string;
  /** Visible instructions around the element (its container's text), capped by the caller. */
  instructions?: string;
}

/** Longest text read from one signal, so huge attributes stay cheap. */
const MAX_SIGNAL = 500;

const lower = (s: string | undefined) => (s ?? '').slice(0, MAX_SIGNAL).toLowerCase();

/** Host and path of a URL, lower case, or undefined when it doesn't parse. */
function hostAndPath(src: string): { host: string; path: string; query: string } | undefined {
  const text = src.trim().slice(0, 2000);
  if (!text) return undefined;
  try {
    const u = new URL(text.startsWith('//') ? `https:${text}` : text);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;
    return { host: u.hostname.toLowerCase(), path: u.pathname.toLowerCase(), query: u.search };
  } catch {
    return undefined;
  }
}

const hostMatches = (h: CaptchaHost, host: string, path: string) =>
  (host === h.host || (h.subdomains === true && host.endsWith(`.${h.host}`))) &&
  (h.path === undefined || path.startsWith(h.path));

/** The provider a script, frame or image address belongs to. Pure. */
export function providerOfUrl(src: string): CaptchaProviderId | undefined {
  const url = hostAndPath(src);
  if (!url) return undefined;
  return CAPTCHA_PROVIDERS.find((p) => p.hosts.some((h) => hostMatches(h, url.host, url.path)))?.id;
}

const classTokens = (className: string | undefined) =>
  lower(className).split(/\s+/).filter(Boolean);

function providerOfClass(className: string | undefined): CaptchaProviderId | undefined {
  const tokens = classTokens(className);
  if (!tokens.length) return undefined;
  return CAPTCHA_PROVIDERS.find(
    (p) =>
      tokens.some((t) => p.classes.includes(t)) ||
      tokens.some((t) => p.classPrefixes.some((prefix) => t.startsWith(prefix))),
  )?.id;
}

const providerOfField = (name: string | undefined): CaptchaProviderId | undefined => {
  const n = lower(name);
  return n ? CAPTCHA_PROVIDERS.find((p) => p.fields.includes(n))?.id : undefined;
};

/**
 * Whether a provider widget runs without showing a challenge, from its markup only:
 * `data-size="invisible"` (reCAPTCHA, hCaptcha), the provider class on a button (reCAPTCHA and
 * hCaptcha bind to the button and run when it is pressed), reCAPTCHA v3's `api.js?render=<key>`
 * and its badge, and Turnstile's `data-appearance="interaction-only"` or `"execute"`.
 */
function modeOf(provider: CaptchaProviderId | 'unknown', s: CaptchaSignals): CaptchaMode {
  const attr = (n: string) => lower(s.attributes?.[n]);
  if (attr('data-size') === 'invisible') return 'invisible';
  const tokens = classTokens(s.className);
  if (provider === 'recaptcha') {
    if (tokens.includes('grecaptcha-badge')) return 'invisible';
    if (s.tag === 'script') {
      const url = hostAndPath(s.src ?? '');
      const render = url ? new URLSearchParams(url.query).get('render') : null;
      if (render && render !== 'explicit' && render !== 'onload') return 'invisible';
      return 'unknown';
    }
  }
  if (provider === 'turnstile') {
    const appearance = attr('data-appearance');
    if (appearance === 'interaction-only' || appearance === 'execute') return 'invisible';
  }
  if ((provider === 'recaptcha' || provider === 'hcaptcha') && s.tag === 'button') {
    return 'invisible';
  }
  if (s.tag === 'script' || s.tag === 'input' || s.tag === 'textarea') return 'unknown';
  return 'visible';
}

/** True when an id, class or name holds "captcha" (or a well-known home-grown library name). */
function attributeSaysCaptcha(s: CaptchaSignals): boolean {
  return [s.id, s.className, s.name].some((v) => {
    const t = lower(v);
    return t.includes('captcha') || t.includes('securimage');
  });
}

/** Words a field next to a CAPTCHA image uses: "Enter the characters shown", "Type the code". */
const CHALLENGE_FIELD = phraseMatcher([
  'captcha',
  'characters',
  'characters shown',
  'letters shown',
  'letters in the image',
  'text in the image',
  'code in the image',
  'code shown',
  'text shown',
  'word shown',
  'words shown',
  'what you see',
  'type the code',
  'enter the code above',
  'security code shown',
]);

/** Instructions of an image-selection challenge: "Select all images with a bicycle". */
const SELECTION = phraseMatcher([
  'select all images',
  'select all the images',
  'select all pictures',
  'select all squares',
  'select all tiles',
  'select each image',
  'select every image',
  'choose all images',
  'choose all pictures',
  'click all images',
  'click each image',
  'tick all images',
  'pick all images',
]);

/** Number words read as numbers in a sum question. */
const NUMBER_WORDS = new Set([
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
]);
const OPERATOR_WORDS = new Set(['plus', 'minus', 'times', 'add', 'subtract']);
const OPERATOR_SYMBOLS = new Set(['+', '-', '−', '–', '×', 'x', '*', '÷', '/']);
/** A question cue: without one, "Age 18 - 65" would read as a sum. */
const QUESTION_CUE = phraseMatcher([
  'what is',
  'what s',
  'whats',
  'how much is',
  'solve',
  'calculate',
  'sum',
  'answer',
  'equals',
  'result',
]);

/**
 * Splits text into number, word and operator tokens by hand (no regular expression over page
 * text). Reads at most `MAX_SIGNAL` characters.
 */
function sumTokens(text: string): string[] {
  const tokens: string[] = [];
  let word = '';
  const flush = () => {
    if (word) tokens.push(word);
    word = '';
  };
  for (const ch of text.slice(0, MAX_SIGNAL).toLowerCase()) {
    if (OPERATOR_SYMBOLS.has(ch) && ch !== 'x') {
      flush();
      tokens.push(ch);
    } else if (ch === '=' || ch === '?') {
      flush();
      tokens.push(ch);
    } else if (/[\p{L}\p{N}]/u.test(ch)) {
      const digit = ch >= '0' && ch <= '9';
      const wordIsNumber = word !== '' && word.charAt(0) >= '0' && word.charAt(0) <= '9';
      if (word && digit !== wordIsNumber) flush();
      word += ch;
    } else flush();
  }
  flush();
  return tokens;
}

const isNumberToken = (t: string) => (t.length <= 3 && /^\d+$/.test(t)) || NUMBER_WORDS.has(t);

/**
 * True when the text asks for a sum: a number, an operator and a number ("3 + 4", "three plus
 * four", "7 x 2"), with a question cue ("What is", "=", "?", "solve"). Pure, linear.
 */
export function isSumQuestion(text: string): boolean {
  const tokens = sumTokens(text);
  const cue = tokens.includes('?') || tokens.includes('=') || QUESTION_CUE.test(text);
  if (!cue) return false;
  for (let i = 0; i + 2 < tokens.length; i++) {
    const op = tokens[i + 1] as string;
    const isOp = OPERATOR_SYMBOLS.has(op) || OPERATOR_WORDS.has(op);
    if (isOp && isNumberToken(tokens[i] as string) && isNumberToken(tokens[i + 2] as string)) {
      return true;
    }
  }
  return false;
}

/**
 * True when a text field's label (or name, id, placeholder) asks for a CAPTCHA answer: a sum
 * question, or words such as "captcha" or "enter the characters shown". For code that must stay
 * off such fields and their forms. Pure.
 */
export function isCaptchaQuestion(fieldText: string): boolean {
  return isSumQuestion(fieldText) || CHALLENGE_FIELD.test(lower(fieldText));
}

const IMAGE_TAGS = new Set(['img', 'canvas', 'svg', 'picture', 'object']);
const TEXT_TYPES = new Set(['', 'text', 'search', 'tel', 'number']);

/**
 * Pure: is this element a CAPTCHA, and which kind? Returns null when it isn't one.
 *
 * Providers, from the host page only: a script or frame address on a provider host
 * (`CAPTCHA_PROVIDERS[].hosts`), a provider's container class, its hidden response field, or any
 * element with `data-sitekey` (provider `unknown` when nothing else names it).
 *
 * Home-grown CAPTCHAs:
 * - An image (`img`, `canvas`, `svg`, image input) whose id, class or name says "captcha", next
 *   to a text field; or whose address or alt text says "captcha" and whose field asks for the
 *   characters shown ("Enter the characters shown"). An address or alt text alone is not enough:
 *   a product photo named `captcha-solver.png` is not a CAPTCHA.
 * - A container marked as a CAPTCHA by id, class or name whose instructions ask to select
 *   pictures: `image-selection`.
 * - A text field whose label asks for a sum (`sum`), or a text field marked as a CAPTCHA by id,
 *   class or name that isn't next to an image (`question`).
 *
 * Words in ordinary page text never make a CAPTCHA on their own.
 */
export function classifyCaptcha(s: CaptchaSignals): CaptchaMatch | null {
  const tag = lower(s.tag);
  const signals = { ...s, tag };

  // Providers.
  if (tag === 'script' || tag === 'iframe') {
    const provider = providerOfUrl(s.src ?? '');
    if (provider) {
      return {
        source: 'provider',
        provider,
        mode: modeOf(provider, signals),
        signal: tag === 'script' ? 'script' : 'frame',
      };
    }
  }
  const byClass = providerOfClass(s.className);
  if (byClass) {
    return {
      source: 'provider',
      provider: byClass,
      mode: modeOf(byClass, signals),
      signal: 'class',
    };
  }
  const byField = tag === 'input' || tag === 'textarea' ? providerOfField(s.name) : undefined;
  if (byField) return { source: 'provider', provider: byField, mode: 'unknown', signal: 'field' };
  if (s.attributes && 'data-sitekey' in s.attributes) {
    return {
      source: 'provider',
      provider: 'unknown',
      mode: modeOf('unknown', signals),
      signal: 'sitekey',
    };
  }

  // Home-grown.
  const marked = attributeSaysCaptcha(s);
  const instructions = lower(s.instructions);
  const fieldAsks = CHALLENGE_FIELD.test(lower(s.fieldText));
  const isImage = IMAGE_TAGS.has(tag) || (tag === 'input' && lower(s.type) === 'image');
  if (isImage) {
    if (marked && SELECTION.test(instructions)) {
      return { source: 'home-grown', challenge: 'image-selection', signal: 'attribute' };
    }
    if (marked && (s.nearTextInput || fieldAsks)) {
      return { source: 'home-grown', challenge: 'text', signal: 'attribute' };
    }
    const named = lower(s.src).includes('captcha') || lower(s.alt).includes('captcha');
    if (named && s.nearTextInput && fieldAsks) {
      return { source: 'home-grown', challenge: 'text', signal: 'image' };
    }
    return null;
  }
  const isTextField = (tag === 'input' && TEXT_TYPES.has(lower(s.type))) || tag === 'textarea';
  if (isTextField) {
    if (isSumQuestion(s.fieldText ?? '')) {
      return { source: 'home-grown', challenge: 'sum', signal: 'question' };
    }
    if (marked) return { source: 'home-grown', challenge: 'question', signal: 'field' };
    return null;
  }
  if (marked && SELECTION.test(instructions)) {
    return { source: 'home-grown', challenge: 'image-selection', signal: 'attribute' };
  }
  return null;
}

/**
 * True when the image is a CAPTCHA by `classifyCaptcha`, or sits inside a provider widget. The AI
 * layer leaves such images out of every judge: a model asked to describe a text CAPTCHA would be
 * solving it. Pure.
 */
export function isCaptchaImage(s: CaptchaSignals & { inProviderWidget?: boolean }): boolean {
  if (s.inProviderWidget) return true;
  return classifyCaptcha(s) !== null;
}
