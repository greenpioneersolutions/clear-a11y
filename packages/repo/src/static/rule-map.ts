import type { Tier } from '@clear-a11y/core';
import { IMAGE_OF_TEXT_QUESTION } from '@clear-a11y/engine-at/images-of-text';
import { routeTitleFix, routeTitleParts } from './page-title/message.js';
import { defaultTitleParts } from './page-title/template.js';
import type { ElementInfo } from './element.js';
import { authPasteParts } from './auth-paste/plugin.js';
import { contextChangeParts } from './context-change/plugin.js';
import { imageOfTextParts } from './images-of-text/plugin.js';
import { expectedToken } from './input-purpose/plugin.js';
import { ambiguousTextParts } from './link-text/ambiguous.js';
import { suggestedLang, writtenLang } from './page-language/html-lang.js';
import { hardCodedFramework, hardCodedParts } from './page-language/message.js';
import { tagInMessage } from './svelte/codes.js';

/** Lint plugins we run. The key is the plugin prefix used in lint rule ids. */
export const LINT_PLUGINS = [
  'jsx-a11y',
  'vuejs-accessibility',
  'angular-template',
  'react-native',
  'input-purpose',
  'page-language',
  'context-change',
  'images-of-text',
  'auth-paste',
  'svelte',
] as const;
export type LintPlugin = (typeof LINT_PLUGINS)[number];

/** What the tier policy can see about one lint message. */
export interface TierContext {
  element?: ElementInfo;
  /** The raw lint message text (some rules report several different problems). */
  lintMessage: string;
}

export interface RepoRuleEntry {
  /** WCAG success criteria. The first one is the primary SC. */
  wcag: string[];
  /** Short title for reports. */
  title: string;
  /** Plain-language message: what is wrong and who it affects. */
  message: string;
  /** Suggested fix. */
  fix: string;
  /**
   * Default tier. Static lint can't see runtime props, CSS or rendered output, so most rules are
   * `likely`. `needs-review` rules must carry a `question`.
   */
  tier: Exclude<Tier, 'violation'>;
  /**
   * Upgrade to `violation` when this returns true: only for checks that are unambiguous in source
   * (a literal DOM element, no spread props that could supply the missing attribute).
   */
  violationWhen?: (ctx: TierContext) => boolean;
  /** Yes/no question for `needs-review` findings. */
  question?: string;
  /** A fix written for this hit (for example with the exact attribute to add), else `fix`. */
  fixFor?: (ctx: TierContext) => string | undefined;
  /** Extra `evidence.data` for this hit (for example the expected autocomplete token). */
  dataFor?: (ctx: TierContext) => Record<string, string | number>;
  /**
   * The criteria for this hit when they depend on the element, else `wcag` (one Svelte warning
   * covers several elements: a missing `alt` is 1.1.1, a missing `lang` 3.1.1). `wcag` lists them
   * all, for the rule reference.
   */
  wcagFor?: (ctx: TierContext) => string[] | undefined;
  /** A message written for this hit's element, else `message`. */
  messageFor?: (ctx: TierContext) => string | undefined;
}

/** A literal DOM element (not a component) with no spread props. */
const plainDomElement = (ctx: TierContext): boolean =>
  !!ctx.element && ctx.element.isDomElement && !ctx.element.hasSpread;

const hasLiteral = (ctx: TierContext, attr: string): boolean => {
  const v = ctx.element?.attributes[attr];
  return typeof v === 'string' && v !== '{…}';
};

/** alt-text: `<img>`, `<area>` or `<input type="image">` with no alt at all (not the "prefer alt" advice). */
const missingAltOnImage = (ctx: TierContext): boolean =>
  plainDomElement(ctx) &&
  ['img', 'area', 'input'].includes(ctx.element?.tag ?? '') &&
  /must have (an )?alt/i.test(ctx.lintMessage);

const altText: RepoRuleEntry = {
  wcag: ['1.1.1'],
  title: 'Image has no text alternative',
  message:
    'This image has no alt text, so screen reader users get no description of what it shows (or hear the file name).',
  fix: 'Add alt text that describes the image\'s content or purpose. Use alt="" for purely decorative images.',
  tier: 'likely',
  violationWhen: missingAltOnImage,
};

const anchorHasContent: RepoRuleEntry = {
  wcag: ['2.4.4', '4.1.2'],
  title: 'Link has no content',
  message:
    'This link has no text content, so screen reader users hear "link" with no idea where it goes.',
  fix: 'Put visible text inside the link, or give it an accessible name with aria-label or aria-labelledby.',
  tier: 'likely',
};

/** Link text such as "Read more" or "Click here" (jsx-a11y, wrapped in ./link-text/ambiguous.ts). */
const anchorAmbiguousText: RepoRuleEntry = {
  wcag: ['2.4.4'],
  title: 'Link text that may not say where the link goes',
  message:
    'This link\'s text, such as "Read more" or "Click here", doesn\'t say where the link goes, and source shows no sentence, list item or table cell around it that does. Screen reader users who list the links on a page, or tab from link to link, may hear the same words for several links and not know which one to follow.',
  fix: 'Make the link text say where it goes ("Read more about returns"), or put it in the sentence, list item or table cell that does. Text hidden only visually (a visually hidden span, not display: none) can complete the name without changing the design.',
  tier: 'needs-review',
  question:
    'Source shows nothing around this link that says where it goes. On the rendered page, does the text around it (its sentence, paragraph, list item, table cell, or the heading before it) say where it goes?',
  fixFor: (ctx) => {
    const { text } = ambiguousTextParts(ctx.lintMessage);
    return text
      ? `Change the link text "${text}" to words that say where the link goes ("Read more about returns", "Download the 2026 price list"), or put the link in the sentence, list item or table cell that does. A visually hidden span inside the link can complete the name without changing the design.`
      : undefined;
  },
  dataFor: (ctx): Record<string, string> => {
    const { text } = ambiguousTextParts(ctx.lintMessage);
    return text ? { linkText: text } : {};
  },
};

const anchorIsValid: RepoRuleEntry = {
  wcag: ['2.1.1', '2.4.4'],
  title: 'Link without a valid destination',
  message:
    'This link has no real destination (no href, or href="#" / "javascript:"). It may not be reachable by keyboard and is announced as a link although it acts like a button.',
  fix: 'Use a <button type="button"> for actions. Use <a href="..."> only for navigation to a real URL.',
  tier: 'likely',
};

const ariaActivedescendant: RepoRuleEntry = {
  wcag: ['2.1.1'],
  title: 'aria-activedescendant on an element that cannot take focus',
  message:
    'This element uses aria-activedescendant but cannot receive keyboard focus, so keyboard users cannot reach the widget.',
  fix: 'Make the element focusable (tabIndex={0}) or move aria-activedescendant to the focusable element.',
  tier: 'likely',
};

const ariaProps: RepoRuleEntry = {
  wcag: ['4.1.2'],
  title: 'Invalid ARIA attribute',
  message:
    'This element uses an aria-* attribute that does not exist (often a misspelling), so assistive technology ignores it.',
  fix: 'Fix the attribute name (for example aria-labelledby, not aria-labeledby).',
  tier: 'likely',
  violationWhen: (ctx) => !!ctx.element?.isDomElement,
};

const ariaProptypes: RepoRuleEntry = {
  wcag: ['4.1.2'],
  title: 'Invalid ARIA attribute value',
  message:
    'An ARIA attribute on this element has a value that is not allowed, so assistive technology may ignore it or announce the wrong state.',
  fix: 'Use one of the values the ARIA specification allows for this attribute (for example "true"/"false").',
  tier: 'likely',
};

const ariaRole: RepoRuleEntry = {
  wcag: ['4.1.2'],
  title: 'Invalid ARIA role',
  message:
    'This element has a role that is not a valid ARIA role, so assistive technology cannot tell users what it is.',
  fix: 'Use a valid, non-abstract ARIA role, or better, the native HTML element with that meaning.',
  tier: 'likely',
  violationWhen: (ctx) => !!ctx.element?.isDomElement && hasLiteral(ctx, 'role'),
};

const ariaUnsupported: RepoRuleEntry = {
  wcag: ['4.1.2'],
  title: 'ARIA on an element that does not support it',
  message:
    'This element (for example <meta>, <script> or <style>) does not support ARIA roles or attributes; they have no effect.',
  fix: 'Remove the role and aria-* attributes from this element.',
  tier: 'likely',
};

const autocompleteValid: RepoRuleEntry = {
  wcag: ['1.3.5'],
  title: 'Invalid autocomplete value',
  message:
    'This field has an autocomplete value that browsers do not recognize, so autofill and assistive tools cannot identify its purpose.',
  fix: 'Use a valid autocomplete token such as "email", "given-name" or "postal-code".',
  tier: 'likely',
};

const clickEventsHaveKeyEvents: RepoRuleEntry = {
  wcag: ['2.1.1'],
  title: 'Click handler without a keyboard handler',
  message:
    'This non-interactive element reacts to clicks but not to the keyboard, so keyboard-only users cannot activate it.',
  fix: 'Use a <button> (or <a href>) instead. If you must keep the element, add role, tabIndex={0} and Enter/Space key handling.',
  tier: 'likely',
};

const headingHasContent: RepoRuleEntry = {
  wcag: ['1.3.1', '2.4.6'],
  title: 'Empty heading',
  message:
    'This heading has no content, so screen reader users navigating by headings land on an empty heading.',
  fix: 'Put text inside the heading, or remove the heading element if it is only used for styling.',
  tier: 'likely',
};

const htmlHasLang: RepoRuleEntry = {
  wcag: ['3.1.1'],
  title: 'Page has no language',
  message:
    'The <html> element has no lang attribute, so screen readers may read the page with the wrong language and pronunciation.',
  fix: 'Add lang to the <html> element, for example <html lang="en">.',
  tier: 'likely',
  violationWhen: (ctx) => plainDomElement(ctx) && ctx.element?.tag === 'html',
  // jsx-a11y reports lang="" as missing too: name the attribute that is there.
  fixFor: (ctx) =>
    ctx.element?.attributes['lang'] === '' || ctx.element?.attributes['lang'] === true
      ? 'Replace lang="" on <html> with the code of the language the page is written in, for example lang="en".'
      : undefined,
};

/** A literal `<html>` element with every attribute visible (no spread, no template code). */
const plainHtmlElement = (ctx: TierContext): boolean =>
  plainDomElement(ctx) && ctx.element?.tag === 'html';

/**
 * Where `lang` is written, for a fix: "on <html>" or "on <Html>", as the source writes the element,
 * or "in htmlAttrs" for a head config (`nuxt.config`, `useHead`).
 */
const langPlace = (ctx: TierContext) =>
  ctx.lintMessage.startsWith('htmlAttrs ') ? 'in htmlAttrs' : `on <${ctx.element?.tag ?? 'html'}>`;

const htmlLangMissing: RepoRuleEntry = {
  wcag: ['3.1.1'],
  title: 'Page template has no language',
  message:
    "The page's root element has no lang attribute, so screen readers may read the page with the wrong language and pronunciation, and translation and spell checking go wrong too.",
  fix: 'Add lang to the <html> start tag with the code of the language the page is written in, for example <html lang="en">.',
  tier: 'likely',
  fixFor: (ctx) =>
    ctx.element?.tag === 'Html'
      ? 'Add lang to <Html> in pages/_document, for example <Html lang="en">, or set i18n in next.config.js so Next.js sets lang from the active locale.'
      : ctx.lintMessage.startsWith('The page has no <html> start tag')
        ? 'Add an <html> start tag with lang after the doctype, for example <html lang="en">, with the code of the language the page is written in.'
        : ctx.lintMessage.includes('app.head.htmlAttrs')
          ? "Add app: { head: { htmlAttrs: { lang: 'en' } } } to nuxt.config with the code of the language the app is written in, or call useHead({ htmlAttrs: { lang: 'en' } }) in app.vue. For a translated app, use useLocaleHead() from @nuxtjs/i18n to set lang from the active locale."
          : undefined,
};

/**
 * A multi-locale app whose `<html lang>` is written in as one language (./page-language/sources.ts,
 * a repo-wide pass: the i18n config and the document shell are in different files).
 */
const htmlLangHardCoded: RepoRuleEntry = {
  wcag: ['3.1.1'],
  title: 'Translated app has a fixed page language',
  message:
    'The app is set up for several languages, but the page language is written in as one of them. Pages shown in the other languages may keep it, so screen readers read them with the wrong voice and pronunciation, and translation tools and spell checkers guess wrong.',
  fix: 'Set lang from the active locale wherever the app switches language, for example <html lang={locale}>, and keep it in step when the user changes language.',
  tier: 'needs-review',
  question:
    'The app is set up for several languages, but this file writes one fixed lang for the page, and the scan found no code that changes it. When you switch the app to another of its languages, does the lang attribute on <html> change to match?',
  fixFor: (ctx) => {
    const { where, lang } = hardCodedParts(ctx.lintMessage);
    const framework = hardCodedFramework(ctx.lintMessage);
    if (framework === 'sveltekit')
      return `Write lang="%lang%" in src/app.html instead of lang="${lang ?? 'en'}", and fill it in from the request's locale in src/hooks.server.ts: resolve(event, { transformPageChunk: ({ html }) => html.replace('%lang%', locale) }).`;
    if (framework === 'astro')
      return `Replace lang="${lang ?? 'en'}" with the page's locale, for example <html lang={Astro.currentLocale}> with Astro's i18n routing, or pass the locale to the layout as a prop.`;
    if (where === '<Html>')
      return `Remove lang="${lang ?? 'en'}" from <Html> in pages/_document: with i18n in next.config, Next.js sets lang from the active locale, but a lang you pass yourself wins.`;
    if (where === 'htmlAttrs')
      return 'Set htmlAttrs.lang from the active locale: with @nuxtjs/i18n, call useLocaleHead() in app.vue or a layout and pass its htmlAttrs to useHead, or use computed(() => locale.value) for lang.';
    if (ctx.element?.syntax === 'jsx')
      return `Replace lang="${lang ?? 'en'}" with the active locale, for example <html lang={locale}> in app/[locale]/layout, where the locale comes from the route.`;
    return `Keep lang="${lang ?? 'en'}" as the default, and set document.documentElement.lang to the new locale whenever the app changes language (for example in your i18n library's language-changed handler), so each page names the language it shows.`;
  },
  dataFor: (ctx): Record<string, string> => {
    const { lang, locales, source } = hardCodedParts(ctx.lintMessage);
    return {
      ...(lang !== undefined ? { lang } : {}),
      ...(locales !== undefined ? { locales } : {}),
      ...(source !== undefined ? { localeSource: source } : {}),
    };
  },
};

const htmlLangEmpty: RepoRuleEntry = {
  wcag: ['3.1.1'],
  title: 'Page language is empty',
  message:
    'The page\'s root element has lang="", which says its language is unknown, so screen readers fall back to the user\'s default voice and may read the page with the wrong pronunciation.',
  fix: 'Replace lang="" on <html> with the code of the language the page is written in, for example lang="en".',
  tier: 'likely',
  violationWhen: plainHtmlElement,
  fixFor: (ctx) =>
    `Replace lang="" ${langPlace(ctx)} with the code of the language the page is written in, for example lang="en".`,
};

const htmlLangInvalid: RepoRuleEntry = {
  wcag: ['3.1.1'],
  title: 'Page language is not a valid language tag',
  message:
    "The page's root element has a lang value that isn't a valid language tag, so screen readers and browsers can't tell which language the page is in.",
  fix: 'Set lang on <html> to a valid language tag (BCP 47) for the page\'s language, for example lang="en" or lang="pt-BR".',
  tier: 'likely',
  violationWhen: plainHtmlElement,
  fixFor: (ctx) => {
    const written = writtenLang(ctx.lintMessage);
    const suggested = suggestedLang(ctx.lintMessage);
    if (written === undefined) return undefined;
    return suggested
      ? `Replace lang="${written}" ${langPlace(ctx)} with lang="${suggested}".`
      : `Replace lang="${written}" ${langPlace(ctx)} with a valid language tag (BCP 47) for the page's language, for example lang="en" or lang="pt-BR".`;
  },
  dataFor: (ctx): Record<string, string> => {
    const written = writtenLang(ctx.lintMessage);
    const suggested = suggestedLang(ctx.lintMessage);
    return {
      ...(written !== undefined ? { lang: written } : {}),
      ...(suggested ? { suggested } : {}),
    };
  },
};

const iframeHasTitle: RepoRuleEntry = {
  wcag: ['4.1.2'],
  title: 'Frame has no title',
  message:
    'This iframe has no title, so screen reader users cannot tell what the embedded content is before entering it.',
  fix: 'Add a short, unique title to the iframe, for example title="Store locator map".',
  tier: 'likely',
};

const imgRedundantAlt: RepoRuleEntry = {
  wcag: ['1.1.1'],
  title: 'Alt text says "image" or "picture"',
  message:
    'This image\'s alt text contains words like "image", "photo" or "picture". Screen readers already announce it as an image, so the words add noise and may replace a real description.',
  fix: 'Describe what the image shows or does, without "image of" or "picture of".',
  tier: 'needs-review',
  question:
    'Does this alt text describe what the image shows or does (rather than only saying it is an image)?',
};

const interactiveSupportsFocus: RepoRuleEntry = {
  wcag: ['2.1.1'],
  title: 'Interactive role that cannot take focus',
  message:
    'This element has an interactive role and handlers but is not focusable, so keyboard users cannot reach it.',
  fix: 'Use the native element (for example <button>), or add tabIndex={0} and keyboard handling.',
  tier: 'likely',
};

const labelHasAssociatedControl: RepoRuleEntry = {
  wcag: ['1.3.1', '4.1.2'],
  title: 'Label not associated with a control',
  message:
    'This label is not connected to a form control, so screen readers do not announce it with the field and clicking it does not focus the field.',
  fix: 'Point the label at the control with htmlFor/for and a matching id, or wrap the control inside the label.',
  tier: 'likely',
};

const mediaHasCaption: RepoRuleEntry = {
  wcag: ['1.2.2'],
  title: 'Media without captions',
  message:
    'This video or audio element has no captions track, so deaf and hard-of-hearing users miss the spoken content.',
  fix: 'Add <track kind="captions" src="..."> (or provide captions another way and mark muted video as such).',
  tier: 'likely',
};

const mouseEventsHaveKeyEvents: RepoRuleEntry = {
  wcag: ['2.1.1'],
  title: 'Hover handler without a focus handler',
  message:
    'This element reacts to mouse hover (mouseover/mouseout) but not to keyboard focus, so keyboard users never see what hover reveals.',
  fix: 'Pair onMouseOver/onMouseOut with onFocus/onBlur that do the same thing.',
  tier: 'likely',
};

const noAutofocus: RepoRuleEntry = {
  wcag: ['2.4.3'],
  title: 'Autofocus on page load',
  message:
    'This element grabs focus automatically. Screen reader and keyboard users can be dropped into the middle of the page and miss the content before it.',
  fix: 'Remove autoFocus unless the element is the only purpose of the view (for example a search page or a just-opened dialog).',
  tier: 'needs-review',
  question:
    'Does moving focus to this element on load skip content that keyboard or screen reader users need to read first?',
};

const noDistractingElements: RepoRuleEntry = {
  wcag: ['2.2.2'],
  title: 'Moving <marquee> or <blink> content',
  message:
    'This element moves or blinks with no way to pause it, which distracts users with attention or vestibular disorders and is hard to read.',
  fix: 'Remove <marquee>/<blink>. If movement is needed, use CSS with a visible pause control and respect prefers-reduced-motion.',
  tier: 'likely',
};

const noInteractiveToNoninteractive: RepoRuleEntry = {
  wcag: ['4.1.2'],
  title: 'Interactive element given a non-interactive role',
  message:
    'This interactive element (for example a button or link) has a non-interactive role, so assistive technology announces it as something users cannot operate.',
  fix: 'Remove the role, or use a non-interactive element if it really is not interactive.',
  tier: 'likely',
};

const noNoninteractiveInteractions: RepoRuleEntry = {
  wcag: ['2.1.1', '4.1.2'],
  title: 'Event handlers on a non-interactive element',
  message:
    'This non-interactive element (for example <li> or <p>) has click or key handlers, but keyboard and screen reader users are not told it is interactive and may not be able to operate it.',
  fix: 'Move the handler to a <button> or link inside the element, or give it an interactive role, tabIndex and keyboard support.',
  tier: 'likely',
};

const noNoninteractiveToInteractive: RepoRuleEntry = {
  wcag: ['4.1.2'],
  title: 'Non-interactive element given an interactive role',
  message:
    'This non-interactive element has an interactive role. Users are told it can be operated, but the element brings none of the keyboard behavior that role needs.',
  fix: 'Use the native interactive element (for example <button>) instead of adding a role.',
  tier: 'likely',
};

const noStaticElementInteractions: RepoRuleEntry = {
  wcag: ['2.1.1', '4.1.2'],
  title: 'Clickable element with no role',
  message:
    'This element (for example a <div> or <span>) has click or key handlers but no role, so screen reader users are not told it is interactive and keyboard users usually cannot reach it.',
  fix: 'Use a <button> or <a href>. If you must keep the element, add a role, tabIndex={0} and keyboard handling.',
  tier: 'likely',
};

const roleHasRequiredAriaProps: RepoRuleEntry = {
  wcag: ['4.1.2'],
  title: 'Role missing required ARIA attributes',
  message:
    'This element\'s role requires ARIA attributes that are missing (for example aria-checked on role="checkbox"), so its state is not announced.',
  fix: 'Add the required attributes for the role, or use the native element that provides them.',
  tier: 'likely',
};

const roleSupportsAriaProps: RepoRuleEntry = {
  wcag: ['4.1.2'],
  title: 'ARIA attribute not supported by the role',
  message:
    'This element uses an ARIA attribute that its role does not support, so assistive technology ignores it.',
  fix: 'Remove the attribute, or change the role to one that supports it.',
  tier: 'likely',
};

const scopeOnTh: RepoRuleEntry = {
  wcag: ['1.3.1'],
  title: 'scope attribute on a non-header cell',
  message:
    'The scope attribute is used on an element other than <th>, so table header relationships are not exposed correctly.',
  fix: 'Use scope only on <th> elements.',
  tier: 'likely',
};

const tabindexNoPositive: RepoRuleEntry = {
  wcag: ['2.4.3'],
  title: 'Positive tabindex',
  message:
    'This element has a positive tabindex, which pulls it ahead of everything else in the Tab order, so keyboard users move through the page in a confusing order.',
  fix: 'Use tabIndex={0} (or no tabindex) and put elements in the DOM in the order they should be reached.',
  tier: 'likely',
};

const formControlHasLabel: RepoRuleEntry = {
  wcag: ['1.3.1', '4.1.2'],
  title: 'Form control without a label',
  message:
    'This form control has no label, so screen reader users hear "edit text" with no idea what to enter.',
  fix: 'Add a <label> connected with for/id, or wrap the control in a label; aria-label works when no visible label is possible.',
  tier: 'likely',
};

const elementsContent: RepoRuleEntry = {
  wcag: ['4.1.2', '2.4.4'],
  title: 'Interactive element has no content',
  message:
    'This button, link or heading has no text content, so screen reader users get no name for it.',
  fix: 'Put text inside the element or give it an accessible name with aria-label.',
  tier: 'likely',
};

const rnPressableRole: RepoRuleEntry = {
  wcag: ['4.1.2'],
  title: 'Pressable without an accessibility role',
  message:
    'This pressable element (Pressable or a Touchable component) has an onPress handler but no accessibilityRole, so VoiceOver and TalkBack do not announce it as a button and screen reader users may not know they can activate it.',
  fix: 'Add accessibilityRole="button" (or role="button"); use "link" when it opens a web page or another app.',
  tier: 'likely',
};

const rnPressableLabel: RepoRuleEntry = {
  wcag: ['4.1.2'],
  title: 'Icon-only pressable without a label',
  message:
    'This pressable element has an onPress handler and only an icon or image inside, with no accessibilityLabel, so screen reader users hear "button" (or nothing) with no idea what it does.',
  fix: 'Add accessibilityLabel (or aria-label) that says what the control does, for example accessibilityLabel="Open cart".',
  tier: 'likely',
};

const rnImageLabel: RepoRuleEntry = {
  wcag: ['1.1.1'],
  title: 'Accessible image without a label',
  message:
    'This image is marked accessible, so screen readers stop on it, but it has no accessibilityLabel: users hear "image" and get no description of what it shows.',
  fix: 'If the image conveys information, add accessibilityLabel describing it. If it is decorative, remove accessible so screen readers skip it.',
  tier: 'needs-review',
  // The plan's wording ("Does this image convey information? Then it needs a label."), kept as one
  // yes/no question that ends with a question mark like every other needs-review rule.
  question: 'Does this image convey information (if so, it needs a label)?',
};

/** The attribute with the token the lint message expects, written the way the source writes it. */
const tokenFix = (ctx: TierContext): string | undefined => {
  const token = expectedToken(ctx.lintMessage);
  if (!token) return undefined;
  const attr = ctx.element?.syntax === 'jsx' ? 'autoComplete' : 'autocomplete';
  return `Add ${attr}="${token}" to this field.`;
};
const tokenData = (ctx: TierContext): Record<string, string> => {
  const token = expectedToken(ctx.lintMessage);
  return token ? { expected: token } : {};
};

const inputPurposeMissing: RepoRuleEntry = {
  wcag: ['1.3.5'],
  title: 'Personal data field without an autocomplete token',
  message:
    "This field asks for the user's own name, email, phone, address, birthday, password or card details but has no autocomplete token, so browsers and assistive tools cannot fill it in or identify its purpose. People with memory, motor or cognitive disabilities must type everything by hand.",
  fix: 'Add the matching HTML autofill token, for example autocomplete="email", "given-name", "tel" or "postal-code".',
  tier: 'likely',
  fixFor: tokenFix,
  dataFor: tokenData,
};

const inputPurposeOff: RepoRuleEntry = {
  wcag: ['1.3.5'],
  title: 'Personal data field with autocomplete="off"',
  message:
    'This field seems to ask for the user\'s own personal data but turns autofill off with autocomplete="off", so its purpose is not identified in code. Some fields turn autofill off for a good reason, so a person decides.',
  fix: 'If the field collects the user\'s own data, replace "off" with the matching autofill token.',
  tier: 'needs-review',
  question:
    "Does this field collect the user's own data, with no good reason to turn autofill off (as there is for one-time codes or fields about someone else)?",
  fixFor: (ctx) => {
    const token = expectedToken(ctx.lintMessage);
    const attr = ctx.element?.syntax === 'jsx' ? 'autoComplete' : 'autocomplete';
    return token
      ? `If the field collects the user's own data, use ${attr}="${token}" instead of "off".`
      : undefined;
  },
  dataFor: tokenData,
};

const inputPurposeWrong: RepoRuleEntry = {
  wcag: ['1.3.5'],
  title: 'Autocomplete token names the wrong purpose',
  message:
    "This field has a valid autocomplete token, but it names a different purpose from the one the field's label asks for (failure F107), so browsers fill in the wrong data and people who rely on autofill must notice and correct it.",
  fix: 'Change the token to the one that matches what the field asks for, keeping any "shipping", "billing", "home" or "work" prefix that applies.',
  tier: 'likely',
  fixFor: (ctx) => {
    const token = expectedToken(ctx.lintMessage);
    const attr = ctx.element?.syntax === 'jsx' ? 'autoComplete' : 'autocomplete';
    return token
      ? `Use ${attr}="${token}" (keep any section, "shipping", "billing", "home" or "work" token that applies).`
      : undefined;
  },
  dataFor: tokenData,
};

/** Route files that never set a page title (./page-title/, a repo-wide pass, not a lint plugin). */
const routeTitleMissing: RepoRuleEntry = {
  wcag: ['2.4.2'],
  title: 'Route sets no page title',
  message:
    "Nothing in source gives this route its own page title, so the browser tab, history and the page name screen readers announce may show another page's title, or none.",
  fix: 'Give the route a title that names the page, for example "Orders | Shop", set by the route, its component or a shared layout.',
  tier: 'needs-review',
  question:
    'Source sets no title for this route: not in the route, its component, its layouts or a title hook this scan could follow. When you open the route in a browser, does the tab show a title that names this page?',
  fixFor: (ctx) => routeTitleFix(ctx.lintMessage),
  dataFor: (ctx): Record<string, string> => {
    const { route, framework, reason } = routeTitleParts(ctx.lintMessage);
    return {
      ...(route !== undefined ? { route } : {}),
      ...(framework ? { framework } : {}),
      ...(reason ? { reason } : {}),
    };
  },
};

/** An HTML template that keeps a default <title> (./page-title/template.ts), in an app that sets none. */
const defaultTitle: RepoRuleEntry = {
  wcag: ['2.4.2'],
  title: "Page keeps a template's default title",
  message:
    "The page's title is still the default its template or editor wrote, and no code in the app replaces it, so every page shows a title that doesn't name the app or the page. People who use screen readers hear it first, and people with many tabs open can't tell which tab is which.",
  fix: 'Replace the default <title> with one that names the page and the app, for example <title>Orders | Shop</title>, and give each route its own title as it changes.',
  tier: 'likely',
  fixFor: (ctx) => {
    const { title } = defaultTitleParts(ctx.lintMessage);
    return title
      ? `Replace <title>${title}</title> with a title that names the page and the app, for example <title>Orders | Shop</title>, and give each route its own title as it changes.`
      : undefined;
  },
  dataFor: (ctx): Record<string, string> => {
    const { title, source } = defaultTitleParts(ctx.lintMessage);
    return { ...(title !== undefined ? { title } : {}), ...(source ? { template: source } : {}) };
  },
};

/**
 * The change, the code and where the handler code is (`handlerLine`, and `handlerFile` when it is
 * not the finding's file), so a runtime finding on the same element can point at it (#397).
 */
const changeData = (ctx: TierContext): Record<string, string | number> => {
  const { kind, code, handlerFile, handlerLine } = contextChangeParts(ctx.lintMessage);
  return {
    ...(kind ? { change: kind } : {}),
    ...(code ? { code } : {}),
    ...(handlerFile ? { handlerFile } : {}),
    ...(handlerLine ? { handlerLine } : {}),
  };
};

/** A select, checkbox or radio button whose change handler changes the context (./context-change/). */
const contextChangeOnInput: RepoRuleEntry = {
  wcag: ['3.2.2'],
  title: 'Changing a control loads a page, opens a window or submits a form',
  message:
    "This control's change handler loads another page, opens a window or submits the form as soon as the value changes. Keyboard and screen reader users explore a select or a group of options by moving through the values, so they are taken away before they have chosen, and lose their place.",
  fix: 'Let people choose first and act on a button: keep the change handler to updating state, and load the page, open the window or submit the form from a "Go" or submit button next to the control. If the change must act at once, say so in text before the control (for example in its label).',
  tier: 'needs-review',
  question:
    'Changing this control runs code that loads another page, opens a window or submits the form. Does text before the control (or its label) tell people that changing it does this?',
  fixFor: (ctx) => {
    const { kind, code } = contextChangeParts(ctx.lintMessage);
    if (!kind || !code) return undefined;
    const what =
      kind === 'navigation'
        ? 'loading the page'
        : kind === 'new-window'
          ? 'opening the window'
          : 'submitting the form';
    return `Move ${code} out of the change handler: keep the handler to updating state, and start ${what} from a "Go" or submit button next to the control. If it must happen on change, say so in text before the control.`;
  },
  dataFor: changeData,
};

/** An element whose focus handler changes the context (./context-change/). */
const contextChangeOnFocus: RepoRuleEntry = {
  wcag: ['3.2.1'],
  title: 'Focusing an element loads a page, opens a window or submits a form',
  message:
    "This element's focus handler loads another page, opens a window or submits a form when the element receives focus. Keyboard and screen reader users move focus to explore the page, so they are taken somewhere they didn't ask to go and often can't get past the element.",
  fix: 'Never change the context on focus. Start the action from a click or Enter on a link or button instead, and keep focus handlers to showing help or highlighting.',
  tier: 'likely',
  fixFor: (ctx) => {
    const { code } = contextChangeParts(ctx.lintMessage);
    return code
      ? `Move ${code} out of the focus handler into a click handler on a link or button, so it runs only when people activate the element.`
      : undefined;
  },
  dataFor: changeData,
};

/** An image whose source suggests it shows words (./images-of-text/). */
const imageOfTextInSource: RepoRuleEntry = {
  wcag: ['1.4.5'],
  title: 'Image that may show text',
  message:
    "The source suggests this image shows words: its SVG file draws text, it is all a link, button or heading shows, its alt text is a printed sentence, or its file name says it is text. Text in a picture can't be resized without blurring, recoloured, respaced or reflowed, so people with low vision who change how text looks get none of it. Logos and text whose look is essential are allowed.",
  fix: 'Use real text styled with CSS (web fonts, colours, backgrounds, shadows) instead of a picture of the words. For a link, button or heading, put the words in the element and style them. Keep an image only for a logo or brand name, or when the particular look of the text is essential.',
  tier: 'needs-review',
  question: `The source suggests this image shows words. ${IMAGE_OF_TEXT_QUESTION}`,
  fixFor: (ctx) => {
    const { container, words } = imageOfTextParts(ctx.lintMessage);
    if (!container) return undefined;
    const text = words ? `"${words}"` : 'the words';
    return `Put ${text} in the ${container} as text and style it with CSS, instead of an image of the words. Keep an image only if it is a logo or the look of the text is essential.`;
  },
  dataFor: (ctx): Record<string, string> => {
    const { signal, words } = imageOfTextParts(ctx.lintMessage);
    return { ...(signal ? { signal } : {}), ...(words ? { words } : {}) };
  },
};

/** A password or one-time code field whose paste handler cancels the paste (./auth-paste/). */
const authPasteBlocked: RepoRuleEntry = {
  wcag: ['3.3.8'],
  title: 'Password or code field blocks paste',
  message:
    "This password or one-time code field cancels paste. People who use a password manager, or who copy a code from a text message, an email or an authenticator app, can't paste it in and must remember and retype it. That is hard or impossible for many people with memory, dyslexia, dyscalculia or motor disabilities, and it makes signing in a memory test.",
  fix: 'Remove the code that cancels paste on this field: the preventDefault() call in its paste handler, or Vue\'s .prevent modifier on @paste. If the handler spreads a pasted code over split boxes, read the pasted text with event.clipboardData.getData("text") and fill the boxes with it instead of dropping it. Give the field the right autocomplete token: current-password, new-password or one-time-code.',
  tier: 'likely',
  fixFor: (ctx) => {
    const { field, handler } = authPasteParts(ctx.lintMessage);
    if (!field || !handler) return undefined;
    const token = field === 'password' ? 'current-password (or new-password)' : 'one-time-code';
    const remove = handler.startsWith('@')
      ? `the .prevent modifier from ${handler}`
      : `${handler} from the paste handler`;
    return `Remove ${remove}, so pasted text reaches the field. If the handler fills split code boxes, read the text with event.clipboardData.getData("text") and put it in the boxes. Give the field autocomplete="${token}".`;
  },
  dataFor: (ctx): Record<string, string | number> => {
    const { field, handler, handlerLine } = authPasteParts(ctx.lintMessage);
    return {
      ...(field ? { field } : {}),
      ...(handler ? { handler } : {}),
      ...(handlerLine ? { handlerLine } : {}),
    };
  },
};

// ---------------------------------------------------------------------------------------------
// Svelte compiler accessibility warnings (./svelte/), Svelte 4 codes normalized to Svelte 5's.
// Each mapping follows the jsx-a11y rule the Svelte check was ported from (most share its name);
// the reasons are in docs/repo-scanning.md (Svelte). Warnings whose failure depends on what source
// can't show (how long media plays, whether a hidden heading is shown elsewhere) are needs-review.

/** The tag a Svelte warning is about: the located element's, else the first tag its message names. */
const svelteTag = (ctx: TierContext): string =>
  (ctx.element?.tag ?? tagInMessage(ctx.lintMessage) ?? '').toLowerCase();

const objectHasName: RepoRuleEntry = {
  wcag: ['1.1.1'],
  title: 'Embedded object has no text alternative',
  message:
    'This <object> has no title, aria-label or aria-labelledby, so screen reader users get no description of what it embeds.',
  fix: 'Add a title or aria-label that says what the object shows, for example title="Sales by month, 2026".',
  tier: 'likely',
};

/** `a11y_missing_attribute` covers several elements; each gets the entry of the rule it ports. */
const MISSING_ATTRIBUTE: Readonly<Record<string, RepoRuleEntry>> = {
  img: altText,
  area: altText,
  input: altText,
  object: objectHasName,
  html: htmlHasLang,
  iframe: iframeHasTitle,
  a: anchorIsValid,
};
const missingAttributeOf = (ctx: TierContext) => MISSING_ATTRIBUTE[svelteTag(ctx)];

const svelteMissingAttribute: RepoRuleEntry = {
  wcag: ['1.1.1', '2.1.1', '2.4.4', '3.1.1', '4.1.2'],
  title: 'Element is missing an attribute it needs',
  message:
    'This element is missing an attribute that browsers and assistive technology need: alt on an image, lang on <html>, title on a frame, or href on a link. Screen reader users get no description, hear the wrong pronunciation, or meet a link they cannot follow.',
  fix: 'Add the attribute the warning names: alt on images (alt="" for decorative ones), lang on <html>, title on <iframe>, and href on links (use a <button type="button"> for actions).',
  tier: 'likely',
  // Svelte only warns when the attribute is absent and the element has no spread props; actions
  // (use:) count as spread too, since they can set attributes when the element mounts.
  violationWhen: (ctx) =>
    plainDomElement(ctx) && ['img', 'area', 'input', 'html'].includes(svelteTag(ctx)),
  wcagFor: (ctx) => missingAttributeOf(ctx)?.wcag,
  messageFor: (ctx) => missingAttributeOf(ctx)?.message,
  fixFor: (ctx) => {
    const tag = svelteTag(ctx);
    if (tag === 'html')
      return 'Add lang to the <html> element in src/app.html (or the document shell), for example <html lang="en">.';
    if (tag === 'iframe')
      return 'Add a short, unique title to the iframe, for example title="Store locator map".';
    return missingAttributeOf(ctx)?.fix;
  },
};

const svelteMissingContent: RepoRuleEntry = {
  wcag: ['1.3.1', '2.4.4', '2.4.6', '4.1.2'],
  title: 'Heading or link has no content',
  message:
    'This heading or link has no content, so screen reader users land on an empty heading or hear "link" with no idea where it goes.',
  fix: 'Put text inside the element, or remove a heading that is only used for styling.',
  tier: 'likely',
  wcagFor: (ctx) => (svelteTag(ctx) === 'a' ? anchorHasContent : headingHasContent).wcag,
  messageFor: (ctx) => (svelteTag(ctx) === 'a' ? anchorHasContent : headingHasContent).message,
  fixFor: (ctx) => (svelteTag(ctx) === 'a' ? anchorHasContent : headingHasContent).fix,
};

const svelteExplicitLabel: RepoRuleEntry = {
  wcag: ['2.4.4', '4.1.2'],
  title: 'Button or link has no text or label',
  message:
    'This button or link has no text inside it and no aria-label, aria-labelledby or title, so screen reader users hear "button" or "link" with no name and voice control users have no words to say.',
  fix: 'Put visible text inside it, or give an icon-only control an aria-label that says what it does, for example aria-label="Add to cart".',
  tier: 'likely',
  wcagFor: (ctx) => (svelteTag(ctx) === 'button' ? ['4.1.2'] : ['2.4.4', '4.1.2']),
};

const svelteAutoplay: RepoRuleEntry = {
  wcag: ['1.4.2'],
  title: 'Media plays on its own without muted',
  message:
    'This <video> or <audio> starts playing when the page loads and is not muted. If it has sound and plays for more than 3 seconds, it talks over screen readers, and people who cannot find a way to stop it cannot hear their screen reader.',
  fix: 'Remove autoplay, or add muted, and let people start the media themselves. If it must play on its own, keep it under 3 seconds, or put a control to pause or stop it, or to turn its volume down, near the start of the page.',
  tier: 'needs-review',
  question:
    'This media element starts playing on its own and is not muted. Does it play sound for more than 3 seconds with no control near the start of the page to pause or stop it, or to turn its volume down?',
};

const svelteHiddenHeading: RepoRuleEntry = {
  wcag: ['1.3.1'],
  title: 'Heading hidden from screen readers',
  message:
    "This heading has aria-hidden, so screen reader users don't hear it and can't find it when they move by headings, though sighted users see it as part of the page's structure.",
  fix: 'Remove aria-hidden from the heading. If it repeats another heading, keep one heading that everyone gets and make the visual copy a plain element.',
  tier: 'needs-review',
  question:
    'This heading is hidden from screen readers with aria-hidden. Does it start a section of the page that screen reader users have no other heading for?',
};

const svelteFigcaption: RepoRuleEntry = {
  wcag: ['1.3.1'],
  title: 'Figure caption is not tied to its figure',
  message:
    "This <figcaption> isn't the first or last child directly inside a <figure>, so browsers don't tie it to the figure and screen reader users don't hear it as the figure's caption.",
  fix: 'Make the <figcaption> the first or last child of its <figure>.',
  tier: 'likely',
};

/**
 * The maintained lint-rule -> WCAG map. Keys are lint rule ids exactly as the plugin reports them
 * (`<plugin>/<rule>`). Only rules listed here are enabled: a recommended rule without a defensible
 * WCAG mapping (for example jsx-a11y/no-redundant-roles) is not run at all.
 * See docs/repo-scanning.md for the reasoning behind each tier.
 */
export const RULE_MAP: Readonly<Record<string, RepoRuleEntry>> = {
  // eslint-plugin-jsx-a11y (recommended set)
  'jsx-a11y/alt-text': altText,
  'jsx-a11y/anchor-has-content': anchorHasContent,
  // Not in the recommended set; enabled for 2.4.4 (#195), with our phrase list
  'jsx-a11y/anchor-ambiguous-text': anchorAmbiguousText,
  'jsx-a11y/anchor-is-valid': anchorIsValid,
  'jsx-a11y/aria-activedescendant-has-tabindex': ariaActivedescendant,
  'jsx-a11y/aria-props': ariaProps,
  'jsx-a11y/aria-proptypes': ariaProptypes,
  'jsx-a11y/aria-role': ariaRole,
  'jsx-a11y/aria-unsupported-elements': ariaUnsupported,
  'jsx-a11y/autocomplete-valid': autocompleteValid,
  'jsx-a11y/click-events-have-key-events': clickEventsHaveKeyEvents,
  'jsx-a11y/heading-has-content': headingHasContent,
  'jsx-a11y/html-has-lang': htmlHasLang,
  'jsx-a11y/iframe-has-title': iframeHasTitle,
  'jsx-a11y/img-redundant-alt': imgRedundantAlt,
  'jsx-a11y/interactive-supports-focus': interactiveSupportsFocus,
  'jsx-a11y/label-has-associated-control': labelHasAssociatedControl,
  'jsx-a11y/media-has-caption': mediaHasCaption,
  'jsx-a11y/mouse-events-have-key-events': mouseEventsHaveKeyEvents,
  'jsx-a11y/no-autofocus': noAutofocus,
  'jsx-a11y/no-distracting-elements': noDistractingElements,
  'jsx-a11y/no-interactive-element-to-noninteractive-role': noInteractiveToNoninteractive,
  'jsx-a11y/no-noninteractive-element-interactions': noNoninteractiveInteractions,
  'jsx-a11y/no-noninteractive-element-to-interactive-role': noNoninteractiveToInteractive,
  'jsx-a11y/no-static-element-interactions': noStaticElementInteractions,
  'jsx-a11y/role-has-required-aria-props': roleHasRequiredAriaProps,
  'jsx-a11y/role-supports-aria-props': roleSupportsAriaProps,
  'jsx-a11y/scope': scopeOnTh,
  'jsx-a11y/tabindex-no-positive': tabindexNoPositive,

  // eslint-plugin-vuejs-accessibility (flat/recommended set)
  'vuejs-accessibility/alt-text': altText,
  'vuejs-accessibility/anchor-has-content': anchorHasContent,
  'vuejs-accessibility/aria-props': ariaProps,
  'vuejs-accessibility/aria-role': ariaRole,
  'vuejs-accessibility/aria-unsupported-elements': ariaUnsupported,
  'vuejs-accessibility/click-events-have-key-events': clickEventsHaveKeyEvents,
  'vuejs-accessibility/form-control-has-label': formControlHasLabel,
  'vuejs-accessibility/heading-has-content': headingHasContent,
  'vuejs-accessibility/iframe-has-title': iframeHasTitle,
  'vuejs-accessibility/interactive-supports-focus': interactiveSupportsFocus,
  'vuejs-accessibility/label-has-for': labelHasAssociatedControl,
  'vuejs-accessibility/media-has-caption': mediaHasCaption,
  'vuejs-accessibility/mouse-events-have-key-events': mouseEventsHaveKeyEvents,
  'vuejs-accessibility/no-autofocus': noAutofocus,
  'vuejs-accessibility/no-distracting-elements': noDistractingElements,
  'vuejs-accessibility/no-static-element-interactions': noStaticElementInteractions,
  'vuejs-accessibility/role-has-required-aria-props': roleHasRequiredAriaProps,
  'vuejs-accessibility/tabindex-no-positive': tabindexNoPositive,

  // @angular-eslint/eslint-plugin-template accessibility rules (only when loaded from the repo)
  'angular-template/alt-text': altText,
  'angular-template/elements-content': elementsContent,
  'angular-template/label-has-associated-control': labelHasAssociatedControl,
  'angular-template/table-scope': scopeOnTh,
  'angular-template/valid-aria': ariaProptypes,
  'angular-template/click-events-have-key-events': clickEventsHaveKeyEvents,
  'angular-template/mouse-events-have-key-events': mouseEventsHaveKeyEvents,
  'angular-template/no-autofocus': noAutofocus,
  'angular-template/no-distracting-elements': noDistractingElements,
  'angular-template/interactive-supports-focus': interactiveSupportsFocus,
  'angular-template/role-has-required-aria': roleHasRequiredAriaProps,
  'angular-template/no-positive-tabindex': tabindexNoPositive,

  // Our route-title check (./page-title/check.ts): route files that never set a page title
  'page-title/route-title-missing': routeTitleMissing,
  // HTML templates that keep a default <title> (./page-title/template.ts, same pass)
  'page-title/default-title': defaultTitle,

  // Our React Native plugin (./react-native/plugin.ts), run when a repo depends on react-native
  'react-native/pressable-role': rnPressableRole,
  'react-native/pressable-label': rnPressableLabel,
  'react-native/image-label': rnImageLabel,

  // Our input-purpose plugin (./input-purpose/plugin.ts): engine-at's 1.3.5 decisions on source
  'input-purpose/autocomplete-missing': inputPurposeMissing,
  'input-purpose/autocomplete-off': inputPurposeOff,
  'input-purpose/autocomplete-wrong-purpose': inputPurposeWrong,

  // Our page-language rules (./page-language/): JSX <html> and Next.js <Html>, plus HTML templates
  // read as text (templates.ts), which report under the same ids
  'page-language/html-lang-missing': htmlLangMissing,
  'page-language/html-lang-empty': htmlLangEmpty,
  'page-language/html-lang-invalid': htmlLangInvalid,
  // A multi-locale app with one lang written in (./page-language/sources.ts, a repo-wide pass)
  'page-language/html-lang-hard-coded': htmlLangHardCoded,

  // Our context-change plugin (./context-change/plugin.ts): handlers that change the context
  'context-change/on-input': contextChangeOnInput,
  'context-change/on-focus': contextChangeOnFocus,

  // Our images-of-text plugin (./images-of-text/plugin.ts): engine-at's 1.4.5 markup signals
  'images-of-text/image-of-text': imageOfTextInSource,

  // Our auth-paste plugin (./auth-paste/plugin.ts): paste blocked on password and code fields
  'auth-paste/paste-blocked': authPasteBlocked,

  // The Svelte compiler's accessibility warnings (./svelte/), when svelte is installed next to
  // Clear A11Y. Keys are Svelte 5 codes; Svelte 4's hyphenated codes are normalized to them.
  'svelte/a11y_aria_activedescendant_has_tabindex': ariaActivedescendant,
  'svelte/a11y_aria_attributes': ariaUnsupported,
  'svelte/a11y_autocomplete_valid': autocompleteValid,
  'svelte/a11y_autofocus': noAutofocus,
  'svelte/a11y_autoplay': svelteAutoplay,
  'svelte/a11y_click_events_have_key_events': clickEventsHaveKeyEvents,
  'svelte/a11y_consider_explicit_label': svelteExplicitLabel,
  'svelte/a11y_distracting_elements': noDistractingElements,
  'svelte/a11y_figcaption_index': svelteFigcaption,
  'svelte/a11y_figcaption_parent': svelteFigcaption,
  'svelte/a11y_hidden': svelteHiddenHeading,
  'svelte/a11y_img_redundant_alt': imgRedundantAlt,
  'svelte/a11y_incorrect_aria_attribute_type': ariaProptypes,
  'svelte/a11y_incorrect_aria_attribute_type_boolean': ariaProptypes,
  'svelte/a11y_incorrect_aria_attribute_type_id': ariaProptypes,
  'svelte/a11y_incorrect_aria_attribute_type_idlist': ariaProptypes,
  'svelte/a11y_incorrect_aria_attribute_type_integer': ariaProptypes,
  'svelte/a11y_incorrect_aria_attribute_type_token': ariaProptypes,
  'svelte/a11y_incorrect_aria_attribute_type_tokenlist': ariaProptypes,
  'svelte/a11y_incorrect_aria_attribute_type_tristate': ariaProptypes,
  'svelte/a11y_interactive_supports_focus': interactiveSupportsFocus,
  'svelte/a11y_invalid_attribute': anchorIsValid,
  'svelte/a11y_label_has_associated_control': labelHasAssociatedControl,
  'svelte/a11y_media_has_caption': mediaHasCaption,
  'svelte/a11y_misplaced_role': ariaUnsupported,
  'svelte/a11y_misplaced_scope': scopeOnTh,
  'svelte/a11y_missing_attribute': svelteMissingAttribute,
  'svelte/a11y_missing_content': svelteMissingContent,
  'svelte/a11y_mouse_events_have_key_events': mouseEventsHaveKeyEvents,
  'svelte/a11y_no_abstract_role': ariaRole,
  'svelte/a11y_no_interactive_element_to_noninteractive_role': noInteractiveToNoninteractive,
  'svelte/a11y_no_noninteractive_element_interactions': noNoninteractiveInteractions,
  'svelte/a11y_no_noninteractive_element_to_interactive_role': noNoninteractiveToInteractive,
  'svelte/a11y_no_static_element_interactions': noStaticElementInteractions,
  'svelte/a11y_positive_tabindex': tabindexNoPositive,
  'svelte/a11y_role_has_required_aria_props': roleHasRequiredAriaProps,
  'svelte/a11y_role_supports_aria_props': roleSupportsAriaProps,
  'svelte/a11y_role_supports_aria_props_implicit': roleSupportsAriaProps,
  'svelte/a11y_unknown_aria_attribute': ariaProps,
  'svelte/a11y_unknown_role': ariaRole,
};

/**
 * Recommended rules we deliberately do not run, with the reason (documented in
 * docs/repo-scanning.md). Kept here so the completeness test can tell "skipped on purpose" from
 * "forgot to map".
 */
export const SKIPPED_RULES: Readonly<Record<string, string>> = {
  'jsx-a11y/no-access-key':
    'accesskey conflicts are a usability concern; no WCAG SC fails because of accesskey alone.',
  'jsx-a11y/no-noninteractive-tabindex':
    'tabIndex={0} on non-interactive content is often required (scrollable regions need it for 2.1.1).',
  'jsx-a11y/no-redundant-roles': 'Redundant roles (button role="button") are harmless.',
  'vuejs-accessibility/no-access-key':
    'accesskey conflicts are a usability concern; no WCAG SC fails because of accesskey alone.',
  'vuejs-accessibility/no-redundant-roles': 'Redundant roles (button role="button") are harmless.',
  'svelte/a11y_accesskey':
    'accesskey conflicts are a usability concern; no WCAG SC fails because of accesskey alone.',
  'svelte/a11y_no_noninteractive_tabindex':
    'tabindex="0" on non-interactive content is often required (scrollable regions need it for 2.1.1).',
  'svelte/a11y_no_redundant_roles': 'Redundant roles (button role="button") are harmless.',
};

/** Lint rule ids we enable for a plugin, e.g. ["jsx-a11y/alt-text", ...]. */
export function enabledRules(plugin: LintPlugin): string[] {
  return Object.keys(RULE_MAP).filter((id) => id.startsWith(`${plugin}/`));
}

/** Tier for one lint message under the policy above. */
export function tierFor(entry: RepoRuleEntry, ctx: TierContext): Tier {
  if (entry.violationWhen?.(ctx)) return 'violation';
  return entry.tier;
}

/** Confidence that goes with a tier for static lint findings. */
export const CONFIDENCE: Record<Tier, number> = {
  violation: 0.95,
  likely: 0.7,
  'needs-review': 0.5,
};
