import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import {
  CAPTCHA_HINT_SELECTOR,
  CAPTCHA_PROVIDER_SELECTOR,
  classifyCaptcha,
  type CaptchaChallenge,
  type CaptchaMatch,
  type CaptchaMode,
  type CaptchaProviderId,
  type Finding,
} from '@clear-a11y/core';
import {
  CAPTCHA_ALT_ANSWER_QUESTION,
  captchaAltAnswerRule,
  looksLikeAnswer,
} from '../rules/captcha-alt-answer.js';
import { captchaAlternatives, captchaNoAlternativeRule } from '../rules/captcha-no-alternative.js';
import {
  providerInfo,
  providerQuestion,
  providerWcag,
  summarizeProviders,
  captchaProviderRule,
  type ProviderSighting,
} from '../rules/captcha-provider.js';
import {
  captchaPurposeMissingRule,
  detectCaptchaPurposeMissing,
} from '../rules/captcha-purpose-missing.js';
import {
  captchaSignInRule,
  decideCaptchaSignIn,
  isAuthForm,
  signInMethods,
} from '../rules/captcha-sign-in.js';
import { atFinding, quote } from './findings.js';

/** Most elements read per page. */
const MAX_ELEMENTS = 200;
/** Most buttons and links read per page for other sign-in methods. */
const MAX_CONTROLS = 300;

interface RawCaptchaElement {
  selector: string;
  tag: string;
  type: string;
  id: string;
  className: string;
  name: string;
  src: string;
  /** Alt text or accessible name (aria-labelledby, aria-label, alt, title, legend). */
  alt: string;
  attributes: Record<string, string>;
  nearTextInput: boolean;
  fieldText: string;
  instructions: string;
  visible: boolean;
  inProviderWidget: boolean;
  /** Selector of the nearest ancestor that was read too (a CAPTCHA container), or ''. */
  container: string;
  /** Index into `forms`, or -1. */
  form: number;
  /** What sits in the challenge's form or container: an `<audio>`, and button and link names. */
  scope: { audio: boolean; controls: string[] };
  html: string;
}

interface RawForm {
  selector: string;
  currentPassword: boolean;
  otp: boolean;
  names: string;
}

interface RawCaptchaPage {
  elements: RawCaptchaElement[];
  forms: RawForm[];
  /** Names of the page's visible buttons and links, for other sign-in methods. */
  controls: string[];
}

/** One CAPTCHA found on the page, as the report's inventory would list it. */
export interface CaptchaInventoryEntry {
  selector: string;
  source: 'provider' | 'home-grown';
  /** Provider id (`unknown` for a bare data-sitekey widget); absent for home-grown ones. */
  provider?: CaptchaProviderId | 'unknown';
  providerName?: string;
  accessibilityDoc?: string;
  mode: CaptchaMode;
  /** What a home-grown CAPTCHA asks; absent for providers (we don't open their challenge). */
  challenge?: CaptchaChallenge;
  /** Signals that matched (script, frame, class, field, sitekey, attribute, image, question). */
  signals: string[];
  /** Selector of the form it sits in, if any. */
  form?: string;
  signIn: boolean;
  /** The purpose text found (alt text, legend, instructions), for home-grown ones. */
  purposeText?: string;
  /** Alternatives found next to it, or `["none found"]`. Home-grown ones only. */
  alternatives?: string[];
  /** Other sign-in methods on the page, or `["none found"]`, when it sits in a sign-in form. */
  signInMethods?: string[];
}

export interface CaptchaCheckResult {
  findings: Finding[];
  inventory: CaptchaInventoryEntry[];
}

/**
 * Reads the host page's DOM for CAPTCHAs: script and frame addresses, elements the broad CAPTCHA
 * selector matches, and the text fields of forms (for sum questions). Never looks inside a
 * provider's frame, and never clicks, types or submits anything. Self-contained: runs in the page.
 */
function readCaptchaPage(args: {
  hint: string;
  provider: string;
  max: number;
  maxControls: number;
}): RawCaptchaPage {
  const h = window.__clearA11y!;
  const clean = (s: string | null | undefined, max = 300) =>
    (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const textOf = (el: Element | null | undefined, max = 300) =>
    el ? clean((el as HTMLElement).innerText ?? el.textContent, max) : '';
  const byIds = (ids: string | null) =>
    (ids ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => textOf(document.getElementById(id), 200))
      .join(' ');
  const matches = (el: Element, sel: string) => {
    try {
      return el.matches(sel);
    } catch {
      return false;
    }
  };
  const closest = (el: Element, sel: string) => {
    try {
      return el.closest(sel);
    } catch {
      return null;
    }
  };
  const nameOf = (el: Element): string => {
    const labelled = clean(byIds(el.getAttribute('aria-labelledby')));
    if (labelled) return labelled;
    const label = clean(el.getAttribute('aria-label'));
    if (label) return label;
    if (el instanceof HTMLInputElement) return clean(el.value || el.getAttribute('alt'));
    return textOf(el, 120) || clean(el.getAttribute('title'));
  };
  const imageName = (el: Element): string => {
    const labelled = clean(byIds(el.getAttribute('aria-labelledby')));
    if (labelled) return labelled;
    const label = clean(el.getAttribute('aria-label'));
    if (label) return label;
    if (el.hasAttribute('alt')) return clean(el.getAttribute('alt'));
    if (el.localName === 'svg') {
      const title = el.querySelector('title');
      if (title) return clean(title.textContent);
    }
    if (el.localName === 'fieldset') {
      const legend = el.querySelector('legend');
      if (legend) return textOf(legend);
    }
    return clean(el.getAttribute('title'));
  };
  const fieldLabel = (el: Element): string => {
    const input = el as HTMLInputElement;
    const labels = input.labels ? Array.from(input.labels).map((l) => textOf(l, 200)) : [];
    return clean(
      [
        ...labels,
        el.getAttribute('aria-label'),
        byIds(el.getAttribute('aria-labelledby')),
        el.getAttribute('placeholder'),
        el.getAttribute('name'),
        el.id,
      ].join(' '),
    );
  };
  const TEXT_TYPES = ['', 'text', 'search', 'tel', 'number'];
  const isTextField = (el: Element) =>
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLInputElement && TEXT_TYPES.includes(el.type.toLowerCase()));

  const forms = Array.from(document.forms);
  const formOf = (el: Element): number => {
    const owner = (el as HTMLInputElement).form ?? el.closest('form');
    return owner ? forms.indexOf(owner) : -1;
  };

  // What to read: scripts and frames, everything the CAPTCHA selector matches, and text fields.
  const picked: Element[] = [];
  const seen = new Set<Element>();
  const add = (el: Element) => {
    if (seen.has(el) || picked.length >= args.max) return;
    seen.add(el);
    picked.push(el);
  };
  for (const el of Array.from(document.querySelectorAll('script[src], iframe[src]'))) add(el);
  try {
    for (const el of Array.from(document.querySelectorAll(args.hint))) add(el);
  } catch {
    // An invalid selector reads nothing more.
  }
  for (const el of Array.from(document.querySelectorAll('input, textarea'))) {
    if (isTextField(el) && h.isVisible(el)) add(el);
  }

  const ATTRS = ['data-sitekey', 'data-size', 'data-appearance', 'data-execution', 'data-badge'];
  const elements = picked.map((el): RawCaptchaElement => {
    const tag = el.localName;
    const attributes: Record<string, string> = {};
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v !== null) attributes[a] = clean(v, 80);
    }
    const near = el.closest('fieldset, form') ?? el.parentElement?.parentElement ?? document.body;
    const fields = isTextField(el)
      ? [el]
      : Array.from(near.querySelectorAll('input, textarea')).filter(
          (f) => isTextField(f) && h.isVisible(f),
        );
    const scopeEl =
      el.closest('form') ?? el.closest('fieldset, section, article, aside, main') ?? document.body;
    const controls = Array.from(
      scopeEl.querySelectorAll(
        'button, a[href], input[type=button], input[type=submit], input[type=image], [role=button], [role=link]',
      ),
    )
      .filter((c) => h.isVisible(c))
      .slice(0, 50)
      .map(nameOf);
    const own = tag !== 'img' && tag !== 'canvas' && tag !== 'svg' && matches(el, args.hint);
    const around = own
      ? el
      : closest(el.parentElement ?? document.body, `fieldset, form, ${args.hint}`);
    let container = '';
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (seen.has(p)) {
        container = h.selector(p);
        break;
      }
    }
    return {
      selector: h.selector(el),
      tag,
      type: el instanceof HTMLInputElement ? el.type.toLowerCase() : '',
      id: el.id,
      className: clean(el.getAttribute('class'), 200),
      name: clean(el.getAttribute('name'), 80),
      src: clean(el.getAttribute('src'), 500),
      alt: isTextField(el) ? '' : imageName(el),
      attributes,
      nearTextInput: fields.length > 0,
      fieldText: clean(fields.map(fieldLabel).join(' ')),
      instructions: textOf(around),
      visible: h.isVisible(el),
      inProviderWidget: Boolean(closest(el.parentElement ?? document.body, args.provider)),
      container,
      form: formOf(el),
      scope: { audio: scopeEl.querySelector('audio') !== null, controls },
      html: tag === 'script' ? clean(el.outerHTML, 200) : h.snippet(el),
    };
  });

  const rawForms = forms.map((form): RawForm => {
    const passwords = Array.from(form.querySelectorAll('input[type=password]'));
    const heading = form.querySelector('h1, h2, h3, h4, h5, h6, legend');
    let before = form.previousElementSibling;
    while (before && !/^H[1-6]$/.test(before.tagName)) before = before.previousElementSibling;
    const submit = form.querySelector(
      'button[type=submit], button:not([type]), input[type=submit]',
    );
    return {
      selector: h.selector(form),
      currentPassword: passwords.some(
        (p) => !(p.getAttribute('autocomplete') ?? '').toLowerCase().includes('new-password'),
      ),
      otp: form.querySelector('[autocomplete~="one-time-code" i]') !== null,
      names: clean(
        [
          form.getAttribute('aria-label'),
          byIds(form.getAttribute('aria-labelledby')),
          form.id.replace(/[-_]/g, ' '),
          form.getAttribute('name'),
          (form.getAttribute('action') ?? '').replace(/[-_/.]/g, ' '),
          textOf(heading, 120),
          textOf(before, 120),
          submit ? nameOf(submit) : '',
        ].join(' '),
        600,
      ),
    };
  });

  const controls = Array.from(
    document.querySelectorAll('button, a[href], input[type=button], [role=button], [role=link]'),
  )
    .filter((c) => h.isVisible(c))
    .slice(0, args.maxControls)
    .map(nameOf)
    .filter(Boolean);

  return { elements, forms: rawForms, controls };
}

const CHALLENGE_WORDS: Record<CaptchaChallenge, string> = {
  text: 'type the characters shown in an image',
  'image-selection': 'pick the pictures that show something',
  sum: 'solve a sum',
  question: 'answer a question',
};

const listMethods = (methods: readonly string[]) =>
  methods
    .map((m) =>
      m === 'passkey'
        ? 'a passkey'
        : m === 'email-link'
          ? 'an emailed sign-in link'
          : m.replace('account: ', 'sign-in with '),
    )
    .join(', ');

/**
 * Pure: the findings and the inventory for what the page read. Exported for unit tests.
 */
export function analyzeCaptchas(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  raw: RawCaptchaPage,
): CaptchaCheckResult {
  const findings: Finding[] = [];
  const inventory: CaptchaInventoryEntry[] = [];
  const authForms = raw.forms.map((f) => isAuthForm(f));
  const pageHasSignIn = authForms.some(Boolean);
  const methods = signInMethods(raw.controls);
  const formSelector = (i: number) => (i >= 0 ? raw.forms[i]?.selector : undefined);

  const matched: { e: RawCaptchaElement; m: CaptchaMatch }[] = [];
  for (const e of raw.elements) {
    const m = classifyCaptcha(e);
    if (m) matched.push({ e, m });
  }

  // Providers: one question per provider on the page.
  const sightings: ProviderSighting[] = matched.flatMap(({ e, m }) =>
    m.source === 'provider'
      ? [
          {
            provider: m.provider,
            mode: m.mode,
            signal: m.signal,
            selector: e.selector,
            widget: !['script', 'input', 'textarea'].includes(e.tag),
            signIn: e.form >= 0 && authForms[e.form] === true,
          },
        ]
      : [],
  );
  for (const summary of summarizeProviders(sightings, pageHasSignIn)) {
    const info = providerInfo(summary.provider);
    const entry: CaptchaInventoryEntry = {
      selector: summary.selector,
      source: 'provider',
      provider: summary.provider,
      providerName: info.name,
      ...(info.accessibilityDoc ? { accessibilityDoc: info.accessibilityDoc } : {}),
      mode: summary.mode,
      signals: summary.signals,
      signIn: summary.signIn,
      ...(summary.signIn ? { signInMethods: methods.length ? methods : ['none found'] } : {}),
    };
    inventory.push(entry);
    const name = info.name === 'a CAPTCHA service' ? 'A CAPTCHA service' : info.name;
    findings.push(
      atFinding(ctx, captchaProviderRule, {
        selector: summary.selector,
        message: `${name} is on this page${summary.signIn ? ' as part of signing in' : ''}${summary.mode === 'invisible' ? ', in invisible (score-based) mode' : ''}. Whether blind, deafblind and keyboard users can complete it depends on how it is set up, which only a person can check.`,
        confidence: 0.5,
        wcag: providerWcag(summary),
        question: providerQuestion(summary),
        evidence: { data: { captcha: entry } },
      }),
    );
  }

  // Home-grown: skip anything inside a provider widget, and the parts of an image-selection check.
  const selectionContainers = new Set(
    matched
      .filter(({ m }) => m.source === 'home-grown' && m.challenge === 'image-selection')
      .map(({ e }) => e.selector),
  );
  const homeGrown = matched.filter(
    ({ e, m }) =>
      m.source === 'home-grown' && !e.inProviderWidget && !selectionContainers.has(e.container),
  );
  // The answer field of an image CAPTCHA (name="captcha") is part of that CAPTCHA, not a second one.
  const imageForms = new Set(
    homeGrown
      .filter(({ e, m }) => m.source === 'home-grown' && m.challenge !== 'question' && e.form >= 0)
      .filter(({ m }) => m.source === 'home-grown' && m.challenge !== 'sum')
      .map(({ e }) => e.form),
  );
  const imageContainers = new Set(
    homeGrown
      .filter(
        ({ m }) =>
          m.source === 'home-grown' &&
          (m.challenge === 'text' || m.challenge === 'image-selection'),
      )
      .map(({ e }) => e.container)
      .filter(Boolean),
  );
  const challenges = homeGrown.filter(
    ({ e, m }) =>
      !(
        m.source === 'home-grown' &&
        m.challenge === 'question' &&
        (imageForms.has(e.form) || (e.container !== '' && imageContainers.has(e.container)))
      ),
  );
  const done = new Set<string>();
  for (const { e, m } of challenges) {
    if (m.source !== 'home-grown' || done.has(e.selector)) continue;
    done.add(e.selector);
    const signIn = e.form >= 0 && authForms[e.form] === true;
    const visual = m.challenge === 'text' || m.challenge === 'image-selection';
    const alternatives = visual
      ? captchaAlternatives({ audioElement: e.scope.audio, controls: e.scope.controls })
      : [];
    const purposeText =
      m.challenge === 'image-selection'
        ? [e.alt, e.instructions].filter(Boolean).join(' ')
        : m.challenge === 'text'
          ? e.alt
          : e.fieldText;
    const form = formSelector(e.form);
    const entry: CaptchaInventoryEntry = {
      selector: e.selector,
      source: 'home-grown',
      mode: 'visible',
      challenge: m.challenge,
      signals: [m.signal],
      ...(form ? { form } : {}),
      signIn,
      purposeText,
      ...(visual ? { alternatives: alternatives.length ? alternatives : ['none found'] } : {}),
      ...(signIn ? { signInMethods: methods.length ? methods : ['none found'] } : {}),
    };
    inventory.push(entry);
    const evidence = { html: e.html, data: { captcha: entry } };
    const role = m.challenge === 'text' ? 'img' : undefined;

    if (visual) {
      if (m.challenge === 'text' && e.alt && looksLikeAnswer(e.alt)) {
        findings.push(
          atFinding(ctx, captchaAltAnswerRule, {
            selector: e.selector,
            ...(role ? { role } : {}),
            name: e.alt,
            message: `This CAPTCHA image's alt text ${quote(e.alt)} looks like the answer itself. It lets bots through, and it still doesn't tell screen reader users that the image is a security check.`,
            confidence: 0.6,
            question: CAPTCHA_ALT_ANSWER_QUESTION,
            evidence,
          }),
        );
      } else if (detectCaptchaPurposeMissing({ text: purposeText })) {
        findings.push(
          atFinding(ctx, captchaPurposeMissingRule, {
            selector: e.selector,
            ...(role ? { role } : {}),
            ...(e.alt ? { name: e.alt } : {}),
            message: `This CAPTCHA's text alternative ${quote(purposeText)} doesn't say it is a CAPTCHA or security check. Screen reader users hear it without knowing they are being asked to prove they are human, or that they should look for another way.`,
            confidence: 0.7,
            evidence,
          }),
        );
      }
      if (alternatives.length === 0) {
        findings.push(
          atFinding(ctx, captchaNoAlternativeRule, {
            selector: e.selector,
            ...(role ? { role } : {}),
            ...(e.alt ? { name: e.alt } : {}),
            message:
              "This CAPTCHA has no audio version and no other way past it in its form. Blind and low-vision users can't solve an image they can't see, so they can't send the form.",
            confidence: 0.6,
            evidence,
          }),
        );
      }
    }

    const tier = decideCaptchaSignIn({ challenge: m.challenge, signIn, methods });
    if (tier) {
      const asks = CHALLENGE_WORDS[m.challenge];
      const shown =
        m.challenge === 'sum' || m.challenge === 'question' ? ` (${quote(e.fieldText)})` : '';
      findings.push(
        atFinding(ctx, captchaSignInRule, {
          selector: e.selector,
          message:
            tier === 'likely'
              ? `This sign-in form asks people to ${asks}${shown}, and the page offers no other way to sign in. That is a cognitive function test, which people with dyslexia, dyscalculia, memory or cognitive disabilities may not pass, so they can't get into their account.`
              : `This sign-in form asks people to ${asks}${shown}. The page also offers ${listMethods(methods)}, which may let people sign in without the test.`,
          confidence: tier === 'likely' ? 0.7 : 0.5,
          tier,
          ...(tier === 'needs-review'
            ? {
                question: `This sign-in form asks people to ${asks}${shown}, and the page also offers ${listMethods(methods)}. Does that other way let people sign in without solving it?`,
              }
            : {}),
          evidence,
        }),
      );
    }
  }
  return { findings, inventory };
}

/** Reads the page and returns the CAPTCHA findings and inventory (#232). */
export async function runCaptchaChecks(ctx: PageContext): Promise<CaptchaCheckResult> {
  await ensureHelpers(ctx.page);
  const raw = await ctx.page
    .evaluate(readCaptchaPage, {
      hint: CAPTCHA_HINT_SELECTOR,
      provider: CAPTCHA_PROVIDER_SELECTOR,
      max: MAX_ELEMENTS,
      maxControls: MAX_CONTROLS,
    })
    .catch((err: unknown) => {
      ctx.log.debug('engine-at: CAPTCHA read failed', { error: String(err) });
      return null;
    });
  if (!raw) return { findings: [], inventory: [] };
  return analyzeCaptchas(ctx, raw);
}

/**
 * The CAPTCHAs on the page as structured data (provider, mode, challenge, form, purpose text,
 * alternatives and other sign-in methods), for a caller that lists every CAPTCHA in a scan. Reads
 * the host page only; never touches the CAPTCHA.
 */
export async function readCaptchaInventory(ctx: PageContext): Promise<CaptchaInventoryEntry[]> {
  return (await runCaptchaChecks(ctx)).inventory;
}

export type { RawCaptchaPage, RawCaptchaElement, RawForm };
