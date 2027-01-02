import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  detectPageLanguage,
  pageLanguageMismatchRule,
  type PageLanguageResult,
} from '../rules/page-language-mismatch.js';
import { keepAwayFromCaptcha } from './captcha-guard.js';
import type { AtConfig } from './config.js';
import { closeLanguages, languageName, primaryLanguage } from './content-language.js';
import { atFinding, quote } from './findings.js';
import type { ProbeDriver } from './interaction-probes.js';
import { pageTextOf, readPageLanguage } from './language-checks.js';
import { loadLanguageDetector, type LanguageDetector } from './language-detector.js';
import { scriptName, writtenIn } from './language-script.js';
import type { StatusObservation } from './status-messages.js';

/**
 * Language switchers in single-page apps (#209, 3.1.1). Many apps have a "Français" or "Deutsch"
 * button that rewrites the text in place and leaves `<html lang>` alone, so a screen reader keeps
 * reading the new language with the old one's pronunciation. engine-at presses one such control
 * per page (in the default state, from a fresh load) and judges the page's language again.
 * Switchers that load another address are pages the crawler scans on their own. Switchers hidden
 * in a menu, and `<select>` pickers, are tried by the state explorer: the runner hands it
 * `loadLanguageSwitchPicker()` to name the languages, and engine-at judges the `language` state it
 * records (`checkSwitchedState`).
 */

/** Controls read per page, at most. */
const MAX_CANDIDATES = 200;
/** Longer names aren't a language's name. */
const MAX_LABEL_CHARS = 40;

/** A visible control that stays on this document: a button, or a link to a fragment or script. */
export interface SwitcherCandidate {
  selector: string;
  html: string;
  /** Accessible name, roughly: `aria-label`, else the text. */
  name: string;
  /** The control's own `lang`, or ''. */
  lang: string;
  /** The control's `hreflang`, or ''. */
  hreflang: string;
}

/** A control picked as the page's language switcher, and the language it switches to. */
export interface LanguageSwitcher extends SwitcherCandidate {
  target: string;
}

/**
 * Pure: a control's name reduced for comparing with language names: accents dropped, lower case,
 * anything that isn't a letter (flags, arrows, punctuation) turned into single spaces. Input is cut
 * to 60 characters first.
 */
export function normalizeLabel(name: string): string {
  return name
    .slice(0, 60)
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}]+/gu, ' ')
    .trim();
}

const displayNames = new Map<string, Intl.DisplayNames | null>();

/** `code`'s name in `locale` ("français" for fr in fr, "French" for fr in en), normalized. */
function nameIn(locale: string, code: string): string | null {
  let names = displayNames.get(locale);
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames([locale], { type: 'language', fallback: 'none' });
    } catch {
      names = null;
    }
    displayNames.set(locale, names);
  }
  let name: string | undefined;
  try {
    name = names?.of(code);
  } catch {
    name = undefined;
  }
  return name ? normalizeLabel(name) : null;
}

/** Names of each language (normalized) mapped to its code, per page language and language set. */
const labelIndexes = new Map<string, Map<string, string>>();

/**
 * The names a switcher may show for each language in `known`: the language's own name for itself
 * ("deutsch", "francais", "日本語") and its name in the page's language ("german" on an English page).
 */
function labelIndex(page: string | null, known: ReadonlySet<string>): Map<string, string> {
  const key = `${page ?? ''}|${[...known].join(',')}`;
  let index = labelIndexes.get(key);
  if (!index) {
    index = new Map();
    for (const code of known)
      for (const name of [nameIn(code, code), page ? nameIn(page, code) : null])
        if (name && !index.has(name)) index.set(name, code);
    labelIndexes.set(key, index);
  }
  return index;
}

/**
 * Pure: true when `label` (normalized) names `code`: its own name for itself ("deutsch"), or its
 * name in the page's language ("german" on an English page), optionally with the code beside it
 * ("fr francais"). The bare code ("fr") counts only when the control is tagged with that language
 * (`tagged`), because short words such as "no", "it" or "is" are codes too.
 */
export function labelNames(
  label: string,
  code: string,
  page: string | null,
  tagged: boolean,
): boolean {
  if (!label) return false;
  if (tagged && label === code) return true;
  const names = [nameIn(code, code), page ? nameIn(page, code) : null];
  return withoutCode(label, code).some((l) => names.includes(l));
}

/** `label`, and `label` without a first or last word equal to `code` ("fr francais"). */
function withoutCode(label: string, code: string): string[] {
  const words = label.split(' ');
  const out = [label];
  if (words.length > 1 && words[0] === code) out.push(words.slice(1).join(' '));
  if (words.length > 1 && words.at(-1) === code) out.push(words.slice(0, -1).join(' '));
  return out;
}

/**
 * Pure: the language a control switches the page to, or null when it isn't a language switcher.
 * Its name must name a language other than the page's (and not a close neighbour the detector
 * can't tell apart): the language its `hreflang` or `lang` gives, or else any language in `known`.
 */
export function switcherTarget(
  c: Pick<SwitcherCandidate, 'name' | 'lang' | 'hreflang'>,
  pageLang: string | null,
  known: ReadonlySet<string>,
): string | null {
  if (c.name.length > MAX_LABEL_CHARS) return null;
  const label = normalizeLabel(c.name);
  if (!label) return null;
  const page = primaryLanguage(pageLang);
  const tag = primaryLanguage(c.hreflang) ?? primaryLanguage(c.lang);
  let target: string | null = tag && labelNames(label, tag, page, true) ? tag : null;
  if (!target) {
    const index = labelIndex(page, known);
    target = index.get(label) ?? null;
    const words = label.split(' ');
    if (!target && words.length > 1) {
      // "FR Français" or "Français FR": the code beside the name.
      const afterCode = index.get(words.slice(1).join(' '));
      const beforeCode = index.get(words.slice(0, -1).join(' '));
      if (afterCode && afterCode === words[0]) target = afterCode;
      else if (beforeCode && beforeCode === words.at(-1)) target = beforeCode;
    }
  }
  if (!target || (page && closeLanguages(page, target))) return null;
  return target;
}

/**
 * What the switcher probe reports on: the script check or the detector, never the page's metadata
 * or the fallback detector (a switch is judged against the language the switcher names).
 */
export type SwitchResult = Exclude<PageLanguageResult, { basis: 'claims' | 'fallback' }>;

/** Pure: the first control that is a language switcher, with its target language. */
export function pickLanguageSwitcher(
  candidates: readonly SwitcherCandidate[],
  pageLang: string | null,
  known: ReadonlySet<string>,
): LanguageSwitcher | null {
  for (const c of candidates) {
    const target = switcherTarget(c, pageLang, known);
    if (target) return { ...c, target };
  }
  return null;
}

/**
 * Pure: after pressing a switcher to `target`, the page's text reads as `target` (or is written in
 * its script) while `lang` still names another language. Null when the page's `lang` now names
 * `target` (the app updated it), or when the text doesn't read as `target` (the control did
 * something else, or the detector can't tell).
 */
export function judgeLanguageSwitch(
  input: { target: string; lang: string | null; texts: string[] },
  detector: LanguageDetector,
): SwitchResult | null {
  const declared = primaryLanguage(input.lang);
  if (!declared || closeLanguages(declared, input.target)) return null;
  const result = detectPageLanguage({ lang: input.lang, texts: input.texts }, detector);
  if (result?.basis === 'detector' && result.verdict.detected === input.target) return result;
  if (
    result?.basis === 'script' &&
    (result.detected === input.target || writtenIn(input.target, result.verdict.foundScript))
  )
    return result;
  return null;
}

/** Names the language a control switches the page to, or null (`switcherTarget`). */
export type LanguageSwitchPicker = (
  control: Pick<SwitcherCandidate, 'name' | 'lang' | 'hreflang'>,
  pageLang: string | null,
) => string | null;

/**
 * `switcherTarget` over the detector's languages, for the state explorer (#209): the runner passes
 * it to engine-states, which tries switchers in menus and `<select>` pickers. Null when the
 * detector can't be loaded (no language would be judged anyway).
 */
export async function loadLanguageSwitchPicker(): Promise<LanguageSwitchPicker | null> {
  let detector: LanguageDetector;
  try {
    detector = await loadLanguageDetector();
  } catch {
    return null;
  }
  return (control, pageLang) => switcherTarget(control, pageLang, detector.languages);
}

/** Runs in the page (needs the page helpers): visible controls that may switch the language. */
function readSwitcherCandidates(max: number): {
  pageLang: string;
  candidates: SwitcherCandidate[];
} {
  const h = window.__clearA11y!;
  const root = document.documentElement;
  const pageLang = root.getAttribute('lang') ?? document.body?.getAttribute('lang') ?? '';
  const candidates: SwitcherCandidate[] = [];
  const controls = document.querySelectorAll<HTMLElement>(
    'button, [role=button], input[type=button], a',
  );
  for (const el of controls) {
    if (candidates.length >= max) break;
    // Menus and disabled controls don't switch anything by themselves; submit buttons submit.
    if ((el.getAttribute('aria-haspopup') ?? 'false') !== 'false') continue;
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') continue;
    if (el instanceof HTMLButtonElement && el.type !== 'button' && el.form) continue;
    if (el instanceof HTMLAnchorElement && el.hasAttribute('href')) {
      // Only links that stay on this document: another address is a page of its own.
      const href = (el.getAttribute('href') ?? '').trim().toLowerCase();
      // A javascript: link runs the page's own switcher; data: and vbscript: links open something else.
      const scheme = ['javascript:', 'data:', 'vbscript:'].find((s) => href.startsWith(s));
      if (!href.startsWith('#') && scheme !== 'javascript:') continue;
    }
    if (!h.isVisible(el)) continue;
    const name = (
      el.getAttribute('aria-label') ||
      (el instanceof HTMLInputElement ? el.value : el.innerText) ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();
    if (!name || name.length > 40) continue;
    candidates.push({
      selector: h.selector(el),
      html: h.snippet(el),
      name,
      lang: el.getAttribute('lang') ?? '',
      hreflang: el.getAttribute('hreflang') ?? '',
    });
  }
  return { pageLang, candidates };
}

/**
 * The page's language switcher, read from the page as it is (the default state, before any
 * probe), or null: none, button probes off (`at.probeButtons: 0`), or no detector.
 */
export async function findLanguageSwitcher(
  ctx: Pick<PageContext, 'page' | 'log'>,
  config: Pick<AtConfig, 'probeButtons'>,
): Promise<LanguageSwitcher | null> {
  if (config.probeButtons === 0) return null;
  let detector: LanguageDetector;
  try {
    detector = await loadLanguageDetector();
  } catch {
    // runLanguageChecks already warned.
    return null;
  }
  try {
    await ensureHelpers(ctx.page);
    const { pageLang, candidates } = await ctx.page.evaluate(
      readSwitcherCandidates,
      MAX_CANDIDATES,
    );
    return pickLanguageSwitcher(candidates, pageLang, detector.languages);
  } catch (err) {
    ctx.log.warn(`engine-at: language switchers not read: ${String(err)}`);
    return null;
  }
}

/** What the switcher probe needs from the Prober. */
export interface LanguageSwitchDriver extends ProbeDriver {
  /** Marks the recorders with the control, performs the action, settles and reports. */
  act(
    selector: string,
    action: 'press',
    focusFirst: boolean,
    listenLate: boolean,
    perform: () => Promise<void>,
  ): Promise<StatusObservation | undefined>;
}

/**
 * Presses the page's language switcher (from a fresh load) and judges the page's language again
 * (at/page-language-mismatch). Skipped when the page's language was already reported in this
 * state: one finding says `lang` is wrong.
 */
export async function probeLanguageSwitcher(
  d: LanguageSwitchDriver,
  switcher: LanguageSwitcher,
  found: readonly Finding[],
): Promise<Finding[]> {
  if (found.some((f) => f.ruleId === pageLanguageMismatchRule.id) || d.outOfTime()) return [];
  let detector: LanguageDetector;
  try {
    detector = await loadLanguageDetector();
  } catch {
    return [];
  }
  try {
    await d.fresh();
    // #232: a switcher in a CAPTCHA, or in a form that holds one, is never pressed.
    if (!(await keepAwayFromCaptcha(d.page, [switcher.selector], (s) => s)).length) return [];
    const obs = await d.act(switcher.selector, 'press', false, false, async () => {
      try {
        await d.page
          .locator(switcher.selector)
          .first()
          .click({ force: true, timeout: 2_000, noWaitAfter: true });
      } catch {
        await d.page
          .evaluate(
            (sel) => (document.querySelector(sel) as HTMLElement | null)?.click(),
            switcher.selector,
          )
          .catch(() => undefined);
      }
    });
    // Gone, or it loaded another page: nothing to judge here.
    if (!obs || d.navigatedSinceFresh()) return [];
    const page = pageTextOf(await readPageLanguage(d.page));
    if (!page) return [];
    const result = judgeLanguageSwitch(
      { target: switcher.target, lang: page.el.lang, texts: page.texts },
      detector,
    );
    return result
      ? [switchFinding(d.ctx, switcher, page.el.lang, page.texts, result, detector, 'button')]
      : [];
  } catch (err) {
    // The other checks' findings stand; only this probe is lost, and said so (ADR 0026).
    d.ctx.reportIncomplete?.('incomplete', { ruleId: pageLanguageMismatchRule.id });
    d.ctx.log.warn(`engine-at: language switcher probe failed on ${d.ctx.url}: ${String(err)}`);
    return [];
  }
}

/**
 * In a `language` state (#209): the state explorer reached it by choosing another language in a
 * menu or a `<select>` (`ctx.stateMeta.language`). Judges the page's language against that
 * language (`judgeLanguageSwitch`), and when the text now reads as it while `lang` still names
 * another, reports on the control that switched it, in place of the page-level finding the
 * language checks made in this state (one finding says `lang` is wrong). Otherwise returns
 * `found` unchanged.
 */
export async function checkSwitchedState(
  ctx: Pick<PageContext, 'page' | 'log' | 'url' | 'state' | 'viewport' | 'stateMeta'>,
  found: Finding[],
): Promise<Finding[]> {
  const meta = ctx.stateMeta;
  const selector = meta?.triggerSelector;
  if (meta?.kind !== 'language' || !meta.language || !selector) return found;
  let detector: LanguageDetector;
  try {
    detector = await loadLanguageDetector();
  } catch {
    return found;
  }
  try {
    const page = pageTextOf(await readPageLanguage(ctx.page));
    if (!page) return found;
    const { target, name, control } = meta.language;
    const result = judgeLanguageSwitch({ target, lang: page.el.lang, texts: page.texts }, detector);
    if (!result) return found;
    const html = await ctx.page
      .evaluate((sel) => {
        const el = document.querySelector(sel);
        return el ? window.__clearA11y!.snippet(el) : '';
      }, selector)
      .catch(() => '');
    const switcher: LanguageSwitcher = { selector, html, name, lang: '', hreflang: '', target };
    return replacePageFinding(
      found,
      switchFinding(ctx, switcher, page.el.lang, page.texts, result, detector, control),
    );
  } catch (err) {
    ctx.log.warn(`engine-at: switched language not judged on ${ctx.url}: ${String(err)}`);
    return found;
  }
}

/** Pure: `found` without its at/page-language-mismatch findings, plus `finding`. */
export function replacePageFinding(found: readonly Finding[], finding: Finding): Finding[] {
  return [...found.filter((f) => f.ruleId !== pageLanguageMismatchRule.id), finding];
}

/** How the language was switched: a button on the page, an item in a menu, or a select option. */
export type SwitchControlKind = 'button' | 'menu' | 'select';

/** Pure: what the person did, for the message ("After …") and the question. */
export function switchedBy(
  kind: SwitchControlKind,
  name: string,
): {
  message: string;
  question: string;
} {
  switch (kind) {
    case 'menu':
      return {
        message: `choosing ${quote(name)} in the language menu`,
        question: `choosing ${quote(name)} in the language menu`,
      };
    case 'select':
      return {
        message: `choosing ${quote(name)} in the language picker`,
        question: `choosing ${quote(name)} in the language picker`,
      };
    default:
      return {
        message: `pressing the language switcher ${quote(name)}`,
        question: `pressing ${quote(name)}`,
      };
  }
}

const clip = (text: string) => (text.length > 300 ? `${text.slice(0, 299)}…` : text);

/** The finding: on the switcher, which is where the fix goes. */
function switchFinding(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  switcher: LanguageSwitcher,
  lang: string,
  texts: string[],
  result: SwitchResult,
  detector: LanguageDetector,
  control: SwitchControlKind,
): Finding {
  const target = switcher.target;
  const by = switchedBy(control, switcher.name);
  const declared = primaryLanguage(lang) ?? lang;
  const sample = texts.join(' ');
  const reads =
    result.basis === 'script'
      ? `is written in the ${scriptName(result.verdict.foundScript)} script`
      : `reads as ${languageName(target)}`;
  const tier = result.verdict.tier;
  return atFinding(ctx, pageLanguageMismatchRule, {
    selector: switcher.selector,
    name: switcher.name,
    tier,
    confidence: tier === 'likely' ? 0.75 : 0.5,
    message: `After ${by.message}, the page's text ${reads}, for example ${quote(sample)}, but the page still says its language is ${languageName(declared)} (lang="${lang}"). Screen readers keep reading the page with ${languageName(declared)} pronunciation.`,
    question: `After ${by.question}, is most of this page in ${languageName(target)}? If yes, the switcher should also set the page's lang to "${target}".`,
    fix: `When the language changes, update the page's language in the same step: set \`document.documentElement.lang\` to "${target}" (or let your framework set \`<html lang>\` from the active locale), and set it back when switching back.`,
    evidence: {
      ...(switcher.html ? { html: switcher.html } : {}),
      data: {
        basis: result.basis,
        trigger: 'language-switcher',
        control,
        switcher: switcher.selector,
        switcherName: switcher.name,
        target,
        declared,
        ...(result.basis === 'detector'
          ? {
              detected: result.verdict.detected,
              scoreRatio: result.verdict.ratio,
              detector: detector.name,
            }
          : {}),
        ...(result.basis === 'script'
          ? {
              foundScript: result.verdict.foundScript,
              foundShare: result.verdict.foundShare,
              ...(result.detected ? { detected: result.detected, detector: detector.name } : {}),
            }
          : {}),
        letters: result.verdict.letters,
        text: clip(sample),
      },
    },
  });
}
